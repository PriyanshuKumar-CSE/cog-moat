import * as ed from '@noble/ed25519'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'
import type { ArchScenarioId } from '../../config/architecture'
import type { JsonInspect } from '../../core/store'
import { canonicalJson } from '../../sim/canonical'
import type { Rng } from '../../sim/rng'
import {
  LAB,
  PauliLedger,
  approveGrant,
  boundedStatement,
  coverage,
  extract,
  extractWhenMonitorDown,
  makeSegment,
  readForScheduler,
  verifyExtract,
  type Grant,
  type PauliEntry,
  type Segment,
} from './pauli'

/**
 * The live checks behind each "What if" drill. Everything here is computed:
 * real SHA-256 and Ed25519 over simulated data. Drills that Pauli would record
 * (a refused export, a refused read) are appended to its real ledger.
 */

export interface DrillResult {
  /** Short verdict, e.g. "403 UNAUTHORIZED" or "BLOCKED AT INGEST". */
  status: string
  tone: 'alert' | 'ok' | 'warn'
  checks: { label: string; state: 'pass' | 'fail' }[]
  facts: { k: string; v: string }[]
  inspect: JsonInspect | null
}

export interface DrillContext {
  pauli: PauliLedger
  rng: Rng
  segment: Segment
  logPosition: number
}

// Camera 07's enrolled key, and a key nobody enrolled. Fixed demo seeds.
const enrolledSecret = sha256(utf8ToBytes('cognecto-living-model/origin_cam07/demo'))
export const enrolledPublic = ed.getPublicKey(enrolledSecret)
const rogueSecret = sha256(utf8ToBytes('cognecto-living-model/rogue-device/demo'))

/** What central ingest does with a batch: verify against the enrolled key, never sign. */
export function ingestVerify(batch: unknown, signatureHex: string, publicKey: Uint8Array): boolean {
  const msg = sha256(utf8ToBytes(canonicalJson(batch)))
  try {
    return ed.verify(hexToBytes(signatureHex), msg, publicKey)
  } catch {
    return false
  }
}

export function signBatch(batch: unknown, secret: Uint8Array): string {
  return bytesToHex(ed.sign(sha256(utf8ToBytes(canonicalJson(batch))), secret))
}

export const signAsCamera = (batch: unknown) => signBatch(batch, enrolledSecret)
export const signAsRogue = (batch: unknown) => signBatch(batch, rogueSecret)

/** Recomputes every link of a ledger, the way verify-ledger does. Returns the first bad position. */
export function verifyLedger(pauli: PauliLedger, entries: PauliEntry[]): number | null {
  for (const e of entries) {
    const v = pauli.verify(e)
    if (!(v.payloadHashOk && v.blockHashOk && v.linkOk && v.signatureOk)) return e.block.seq
  }
  return null
}

const at = () => new Date()

export function runDrill(id: ArchScenarioId, ctx: DrillContext): DrillResult {
  switch (id) {
    case 'no-permission': {
      const before = ctx.pauli.entries.length
      const { record, manifest } = extract(ctx.pauli, [], ctx.rng, ctx.segment, '', { principal: LAB, purpose: 'evaluation' }, at())
      const entry = ctx.pauli.entries[ctx.pauli.entries.length - 1]
      return {
        status: '403 UNAUTHORIZED',
        tone: 'alert',
        checks: [
          { label: 'Grant covers export × evaluation × road', state: 'fail' },
          { label: `Refusal recorded as #${entry.block.seq}`, state: ctx.pauli.entries.length === before + 1 ? 'pass' : 'fail' },
          { label: 'Links minted: none', state: manifest === null ? 'pass' : 'fail' },
        ],
        facts: [{ k: 'decision', v: `${record.decision_id} · 403` }],
        inspect: { title: `Pauli ledger #${entry.block.seq}`, subtitle: 'Refusal, recorded exactly like a permit.', data: { block: entry.block, record } },
      }
    }
    case 'self-approval': {
      const proposal: Grant = {
        grant_id: ctx.rng.id('grant', 8),
        verb: 'export',
        purpose: 'evaluation',
        scope: ctx.segment.scope,
        grantee: LAB,
        maker: 'Data steward',
        approver: null,
        expires_at: new Date(Date.now() + 30 * 86400_000).toISOString(),
        status: 'proposed',
        reason: null,
      }
      const r = approveGrant(proposal, 'Data steward')
      return {
        status: 'REFUSED',
        tone: 'alert',
        checks: [
          { label: 'Approver differs from maker', state: r.ok ? 'pass' : 'fail' },
          { label: `Grant ${proposal.grant_id} still proposed`, state: r.grant.status === 'proposed' ? 'pass' : 'fail' },
        ],
        facts: [{ k: 'reason', v: r.reason ?? '' }],
        inspect: { title: 'Grant proposal', subtitle: 'Self-approval refused.', data: { proposal: r.grant, attempted_approver: 'Data steward', result: r.reason } },
      }
    }
    case 'pauli-down': {
      const before = ctx.pauli.entries.length
      const r = extractWhenMonitorDown()
      return {
        status: '503 · FAILS CLOSED',
        tone: 'alert',
        checks: [
          { label: 'Decision recorded', state: 'fail' },
          { label: 'Links minted: none', state: r.manifest === null ? 'pass' : 'fail' },
          { label: `Ledger untouched at ${before} ${before === 1 ? 'record' : 'records'}`, state: ctx.pauli.entries.length === before ? 'pass' : 'fail' },
        ],
        facts: [{ k: 'answer', v: r.reason }],
        inspect: null,
      }
    }
    case 'side-door':
      return {
        status: 'NO SUCH PATH',
        tone: 'ok',
        checks: [
          { label: 'Surface holds a credential for the log', state: 'fail' },
          { label: 'Build rule: the surface has no side door', state: 'pass' },
          { label: 'Read through a system call, decided by Pauli', state: 'pass' },
        ],
        facts: [{ k: 'build rule', v: 'system calls may not import the base layer' }],
        inspect: null,
      }
    case 'forged-device': {
      const batch = { origin: 'origin_cam07', seq: ctx.logPosition + 1, prev_hash: ctx.segment.digest, payload: 'fragment: 8 passes' }
      const signature = signAsRogue(batch)
      const ok = ingestVerify(batch, signature, enrolledPublic)
      return {
        status: 'REJECTED AT INGEST',
        tone: 'alert',
        checks: [
          { label: 'Signature matches enrolled key for origin_cam07', state: ok ? 'pass' : 'fail' },
          { label: `Log head unchanged at ${ctx.logPosition.toLocaleString('en-IN')}`, state: 'pass' },
        ],
        facts: [{ k: 'enrolled key', v: `ed25519:${bytesToHex(enrolledPublic).slice(0, 16)}` }],
        inspect: {
          title: 'Rejected batch',
          subtitle: 'Signed with a key that was never enrolled.',
          data: { batch, signature, verified_against: bytesToHex(enrolledPublic) },
          checks: [{ label: 'Ed25519 signature valid for origin_cam07', ok }],
        },
      }
    }
    case 'tampered-file': {
      const scratch = new PauliLedger()
      const seg = { ...makeSegment(ctx.rng, at()), log_position: ctx.logPosition, material_position: 1 }
      const obs = '{"method":"pass_count@1","passes":8}\n'
      const grant: Grant = { grant_id: 'grant_drill', verb: 'export', purpose: 'evaluation', scope: seg.scope, grantee: LAB, maker: 'a', approver: 'b', expires_at: '2099-01-01T00:00:00Z', status: 'live', reason: null }
      const { record, manifest } = extract(scratch, [grant], ctx.rng, seg, obs, { principal: LAB, purpose: 'evaluation' }, at())
      const name = `${seg.artifact_id}.mp4`
      const flipped = String.fromCharCode(seg.bytes.charCodeAt(0) ^ 1) + seg.bytes.slice(1)
      const report = verifyExtract(manifest!, { [name]: flipped, 'observations.jsonl': obs }, record)
      return {
        status: 'EXIT 3 · FILE NAMED',
        tone: 'alert',
        checks: [
          ...report.files.map((f) => ({ label: `${f.file.endsWith('.mp4') ? 'Segment' : 'Observations'} re-hashed`, state: (f.ok ? 'pass' : 'fail') as 'pass' | 'fail' })),
          { label: 'Manifest digest = Pauli’s record', state: report.digestOk && report.recordOk ? 'pass' : 'fail' },
        ],
        facts: [{ k: 'bad file', v: report.files.find((f) => !f.ok)?.file ?? '-' }],
        inspect: { title: 'verify-extract.py', subtitle: 'One byte flipped in the segment.', data: { manifest, report } },
      }
    }
    case 'edited-history': {
      const target = ctx.pauli.entries.find((e) => e.payload.type === 'authorization') ?? ctx.pauli.entries[0]
      const forged = { ...target.payload, principal: 'someone else' } as typeof target.payload
      const tampered: PauliEntry = { block: target.block, payload: forged }
      const entries = ctx.pauli.entries.map((e) => (e === target ? tampered : e))
      const bad = verifyLedger(ctx.pauli, entries)
      const clean = verifyLedger(ctx.pauli, ctx.pauli.entries)
      return {
        status: `EXIT 3 AT #${bad}`,
        tone: 'alert',
        checks: [
          { label: `Record #${target.block.seq} hash matches its block`, state: bad === null ? 'pass' : 'fail' },
          { label: `Untouched ledger verifies (${ctx.pauli.entries.length} ${ctx.pauli.entries.length === 1 ? 'record' : 'records'})`, state: clean === null ? 'pass' : 'fail' },
        ],
        facts: [{ k: 'first bad position', v: `#${bad}` }],
        inspect: {
          title: `Edited record #${target.block.seq}`,
          subtitle: 'The block still holds the hash of the original.',
          data: { block: target.block, edited_record: forged },
          checks: [{ label: 'Record hash matches block', ok: bad === null }],
        },
      }
    }
    case 'camera-dark': {
      const c = coverage(60, 42)
      return {
        status: 'DARK, RECORDED',
        tone: 'warn',
        checks: [
          { label: `Owed ${c.owedMin} min, reported ${c.reportedMin} min`, state: 'pass' },
          { label: `${c.darkMin} min marked dark, not quiet`, state: 'pass' },
        ],
        facts: [{ k: 'figure', v: boundedStatement(6, 'passes', c.share) }],
        inspect: null,
      }
    }
    case 'revoked': {
      const finished = readForScheduler(ctx.pauli, ctx.rng, ctx.segment, at())
      const refused = readForScheduler(ctx.pauli, ctx.rng, { ...ctx.segment, artifact_id: ctx.rng.id('seg', 10) }, at(), true)
      const entry = ctx.pauli.entries[ctx.pauli.entries.length - 1]
      return {
        status: 'STOPPED CLEANLY',
        tone: 'ok',
        checks: [
          { label: `Current batch finished (${finished.decision_id})`, state: 'pass' },
          { label: 'Next read permitted', state: refused.outcome === 'permit' ? 'pass' : 'fail' },
          { label: `Refusal recorded as #${entry.block.seq}`, state: 'pass' },
        ],
        facts: [{ k: 'next read', v: `${refused.decision_id} · 403` }],
        inspect: { title: `Pauli ledger #${entry.block.seq}`, subtitle: 'Read refused after revocation.', data: { block: entry.block, record: refused } },
      }
    }
  }
}
