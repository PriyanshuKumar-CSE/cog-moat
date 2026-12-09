import { describe, expect, it } from 'vitest'
import { createRng } from '../../src/sim/rng'
import {
  LAB,
  PauliLedger,
  SCOPE,
  decideExport,
  extract,
  holdoutConflict,
  makeSegment,
  verifyExtract,
  type Grant,
} from '../../src/scenes/architecture/pauli'

const at = new Date('2026-12-09T10:00:00Z')
const obs = '{"method":"pass_count@1","passes":8}\n'

function setup() {
  const rng = createRng(7)
  const pauli = new PauliLedger()
  const segment = { ...makeSegment(rng, at), log_position: 120, material_position: 40 }
  const files = { [`${segment.artifact_id}.mp4`]: segment.bytes, 'observations.jsonl': obs }
  return { rng, pauli, segment, files }
}

const grant = (purpose: Grant['purpose'], status: Grant['status'] = 'live'): Grant => ({
  grant_id: `grant_${purpose}`,
  verb: 'export',
  purpose,
  scope: SCOPE,
  grantee: LAB,
  maker: 'maker',
  approver: 'approver',
  expires_at: '2027-01-01T00:00:00Z',
  status,
  reason: null,
})

describe('Pauli, extract path', () => {
  it('denies by default: no grant means 403 unauthorized, recorded, no links', () => {
    const { rng, pauli, segment } = setup()
    const r = extract(pauli, [], rng, segment, obs, { principal: LAB, purpose: 'evaluation' }, at)
    expect(r.record.outcome).toBe('unauthorized')
    expect(r.record.http).toBe(403)
    expect(r.manifest).toBeNull()
    expect(r.record.result_digest).toBeNull()
    expect(pauli.entries).toHaveLength(1)
    expect(pauli.entries[0].payload).toEqual(r.record)
  })

  it('a proposed or rejected grant does not permit', () => {
    expect(decideExport([grant('evaluation', 'proposed')], { principal: LAB, purpose: 'evaluation', scope: SCOPE }).outcome).toBe('unauthorized')
    expect(decideExport([grant('evaluation', 'rejected')], { principal: LAB, purpose: 'evaluation', scope: SCOPE }).outcome).toBe('unauthorized')
  })

  it('a live grant permits; the record pins the decision and carries the manifest digest', () => {
    const { rng, pauli, segment, files } = setup()
    const r = extract(pauli, [grant('evaluation')], rng, segment, obs, { principal: LAB, purpose: 'evaluation' }, at)
    expect(r.record.outcome).toBe('permit')
    expect(r.record.grant_id).toBe('grant_evaluation')
    expect(r.record.pins).toMatchObject({ watermark: 120, material_position: 40 })
    expect(r.manifest!.entries).toHaveLength(2)
    expect(r.record.result_digest).toBe(r.manifest!.entries_digest)
    // Links never outlive the lease.
    for (const e of r.manifest!.entries) expect(e.link_expires_at <= r.record.lease_until!).toBe(true)
    expect(pauli.verify(pauli.entries[0])).toEqual({ payloadHashOk: true, blockHashOk: true, linkOk: true, signatureOk: true })

    const report = verifyExtract(r.manifest!, files, r.record)
    expect(report.files.every((f) => f.ok)).toBe(true)
    expect(report.digestOk).toBe(true)
    expect(report.recordOk).toBe(true)
    expect(report.flippedByteCaught).toBe(true)
  })

  it('the lab catches a tampered file', () => {
    const { rng, pauli, segment, files } = setup()
    const r = extract(pauli, [grant('evaluation')], rng, segment, obs, { principal: LAB, purpose: 'evaluation' }, at)
    const name = `${segment.artifact_id}.mp4`
    const tampered = { ...files, [name]: files[name].replace('fmp4', 'fmp5') }
    expect(verifyExtract(r.manifest!, tampered, r.record).files.find((f) => f.file === name)!.ok).toBe(false)
  })

  it('holdout rule: evaluation and training never coexist on one scope for one lab', () => {
    expect(holdoutConflict([grant('evaluation')], { grantee: LAB, purpose: 'training', scope: SCOPE })?.grant_id).toBe('grant_evaluation')
    expect(holdoutConflict([grant('training')], { grantee: LAB, purpose: 'evaluation', scope: SCOPE })?.grant_id).toBe('grant_training')
    expect(holdoutConflict([grant('evaluation')], { grantee: LAB, purpose: 'evaluation', scope: SCOPE })).toBeNull()
    expect(holdoutConflict([grant('evaluation')], { grantee: 'other lab', purpose: 'training', scope: SCOPE })).toBeNull()
  })

  it('the ledger chains grants and decisions in order', () => {
    const { rng, pauli, segment } = setup()
    pauli.record({ type: 'grant', grant: grant('evaluation'), recorded_at: at.toISOString() }, at)
    extract(pauli, [grant('evaluation')], rng, segment, obs, { principal: LAB, purpose: 'evaluation' }, at)
    const [a, b] = pauli.entries
    expect(b.block.prev_hash).toBe(a.block.hash)
    expect(pauli.verify(b).linkOk).toBe(true)
    // Policy version on the decision is the ledger head when it was decided.
    expect((b.payload as { pins: { policy_version: number } }).pins.policy_version).toBe(a.block.seq)
  })
})

describe('What if drills', async () => {
  const { runDrill, ingestVerify, signAsCamera, signAsRogue, enrolledPublic } = await import('../../src/scenes/architecture/scenarios')
  const ctx = () => {
    const { rng, pauli, segment } = setup()
    return { rng, pauli, segment, logPosition: 120 }
  }

  it('ingest accepts the enrolled camera and rejects a key nobody enrolled', () => {
    const batch = { origin: 'origin_cam07', seq: 1 }
    expect(ingestVerify(batch, signAsCamera(batch), enrolledPublic)).toBe(true)
    expect(ingestVerify(batch, signAsRogue(batch), enrolledPublic)).toBe(false)
    expect(ingestVerify({ ...batch, seq: 2 }, signAsCamera(batch), enrolledPublic)).toBe(false)
  })

  it('no permission writes one refusal; permission service down writes nothing', () => {
    const c = ctx()
    expect(runDrill('no-permission', c).status).toBe('403 UNAUTHORIZED')
    expect(c.pauli.entries).toHaveLength(1)
    expect(runDrill('pauli-down', c).status).toContain('503')
    expect(c.pauli.entries).toHaveLength(1)
  })

  it('self-approval is refused', () => {
    const r = runDrill('self-approval', ctx())
    expect(r.checks[0].state).toBe('fail')
    expect(r.checks[1].state).toBe('pass')
  })

  it('a tampered file and an edited record are both caught', () => {
    const c = ctx()
    const t = runDrill('tampered-file', c)
    expect(t.checks.find((x) => x.label.startsWith('Segment'))!.state).toBe('fail')
    expect(t.checks.find((x) => x.label.startsWith('Observations'))!.state).toBe('pass')
    runDrill('no-permission', c)
    const e = runDrill('edited-history', c)
    expect(e.status).toBe('EXIT 3 AT #0')
    expect(e.checks[1].state).toBe('pass')
  })

  it('revocation finishes the current read and refuses the next, both recorded', () => {
    const c = ctx()
    runDrill('revoked', c)
    const outcomes = c.pauli.entries.map((x) => (x.payload as { outcome: string }).outcome)
    expect(outcomes).toEqual(['permit', 'unauthorized'])
  })

  it('a dark camera bounds the figure by its coverage', () => {
    expect(runDrill('camera-dark', ctx()).facts[0].v).toBe('at least 6 passes, over 70% of operating time')
  })
})
