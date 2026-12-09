import { canonicalJson } from '../../sim/canonical'
import { Ledger, hashHex, type LedgerBlock } from '../../sim/ledger'
import type { Rng } from '../../sim/rng'

/**
 * A small model of the path that is built in phyOS today: a camera segment is
 * sealed and admitted, a lab is granted an export by two people, Pauli decides,
 * records the decision with its pins, and only then mints links; the lab
 * re-hashes what it received offline.
 *
 * Hashes and signatures are real (SHA-256, Ed25519 with a fixed demo key).
 * Everything else is simulated.
 */

export type Purpose = 'evaluation' | 'training' | 'inference'
export type Outcome = 'permit' | 'unauthorized'

export interface Segment {
  artifact_id: string
  origin_id: string
  scope: string
  /** Synthetic stand-in for the segment bytes. Its digest is real. */
  bytes: string
  digest: string
  opened_at: string
  closed_at: string
  seal_reason: 'rolled'
  log_position: number | null
  material_position: number | null
}

export interface Grant {
  grant_id: string
  verb: 'export' | 'read_artifact'
  purpose: Purpose
  scope: string
  grantee: string
  maker: string
  approver: string | null
  expires_at: string
  status: 'proposed' | 'live' | 'rejected' | 'refused'
  reason: string | null
}

export interface Pins {
  watermark: number
  config_version: string
  scope_graph_version: string
  policy_version: number
  material_position: number
}

export interface AuthorizationRecord {
  type: 'authorization'
  decision_id: string
  outcome: Outcome
  http: 200 | 403
  principal: string
  verb: 'export' | 'read_artifact'
  target: string
  scope: string
  purpose: Purpose
  grant_id: string | null
  reason: string
  pins: Pins
  lease_until: string | null
  result_digest: string | null
  decided_at: string
}

export interface GrantRecord {
  type: 'grant'
  grant: Grant
  recorded_at: string
}

export type PauliPayload = AuthorizationRecord | GrantRecord

export interface PauliEntry {
  block: LedgerBlock
  payload: PauliPayload
}

export interface ManifestEntry {
  file: string
  sha256: string
  link_expires_at: string
}

export interface Manifest {
  decision_id: string
  entries: ManifestEntry[]
  entries_digest: string
}

export const CONFIG_VERSION = 'cfg_v12'
export const SCOPE_GRAPH_VERSION = 'sg_v7'
export const LEASE_MS = 15 * 60_000

export const LAB = 'lab · evaluation partner'
export const GLUON = 'gluon · processing origin'
export const SCOPE = 'road/district-04/corridor-12'

/** Digest of a file's bytes, as the lab computes it offline. */
export const fileDigest = (bytes: string) => hashHex(bytes)

/** Digest over the manifest entries; Pauli writes the same value on the record. */
export const entriesDigest = (entries: ManifestEntry[]) => hashHex(canonicalJson(entries))

export function makeSegment(rng: Rng, at: Date): Segment {
  const artifact_id = rng.id('seg', 10)
  const bytes = `fmp4 segment ${artifact_id} camera-07 ${rng.id('frames', 16)}`
  return {
    artifact_id,
    origin_id: 'origin_cam07',
    scope: SCOPE,
    bytes,
    digest: fileDigest(bytes),
    opened_at: new Date(at.getTime() - 5 * 60_000).toISOString(),
    closed_at: at.toISOString(),
    seal_reason: 'rolled',
    log_position: null,
    material_position: null,
  }
}

/**
 * Pauli's decision for an export. Deny by default: only a live grant that covers
 * verb x purpose x scope for this grantee permits.
 */
export function decideExport(
  grants: Grant[],
  req: { principal: string; purpose: Purpose; scope: string },
): { outcome: Outcome; grant: Grant | null; reason: string } {
  const grant = grants.find((g) => g.status === 'live' && g.grantee === req.principal && g.purpose === req.purpose && g.scope === req.scope) ?? null
  if (grant) return { outcome: 'permit', grant, reason: `grant ${grant.grant_id} covers export x ${req.purpose} x scope` }
  return { outcome: 'unauthorized', grant: null, reason: `no grant covers export x ${req.purpose} x scope` }
}

/**
 * Holdout rule: a lab may never hold export for training over a scope it was
 * ever approved to take for evaluation, or the reverse.
 */
export function holdoutConflict(grants: Grant[], proposal: Pick<Grant, 'grantee' | 'purpose' | 'scope'>): Grant | null {
  const opposite: Record<Purpose, Purpose | null> = { evaluation: 'training', training: 'evaluation', inference: null }
  const other = opposite[proposal.purpose]
  if (!other) return null
  return grants.find((g) => g.grantee === proposal.grantee && g.scope === proposal.scope && g.purpose === other && g.status === 'live') ?? null
}

/** Pauli's own hash-chained ledger: grants and every decision. */
export class PauliLedger {
  readonly ledger = new Ledger('pauli.ledger')
  readonly entries: PauliEntry[] = []

  get policyVersion() {
    return this.ledger.head?.seq ?? 0
  }

  record(payload: PauliPayload, at: Date): PauliEntry {
    const block = this.ledger.append(payload, at)
    const entry = { block, payload }
    this.entries.push(entry)
    return entry
  }

  verify(entry: PauliEntry) {
    return this.ledger.verify(entry.block, entry.payload)
  }
}

export interface ExtractResult {
  record: AuthorizationRecord
  manifest: Manifest | null
}

/**
 * The extract call: authenticate, decide, record the decision with its pins,
 * and only then mint links (which end at or before the lease).
 */
export function extract(
  pauli: PauliLedger,
  grants: Grant[],
  rng: Rng,
  segment: Segment,
  observationsFile: string,
  req: { principal: string; purpose: Purpose },
  at: Date,
): ExtractResult {
  const d = decideExport(grants, { principal: req.principal, purpose: req.purpose, scope: segment.scope })
  const decision_id = rng.id('dec', 10)
  const pins: Pins = {
    watermark: segment.log_position ?? 0,
    config_version: CONFIG_VERSION,
    scope_graph_version: SCOPE_GRAPH_VERSION,
    policy_version: pauli.policyVersion,
    material_position: segment.material_position ?? 0,
  }
  let manifest: Manifest | null = null
  let lease_until: string | null = null
  if (d.outcome === 'permit') {
    lease_until = new Date(at.getTime() + LEASE_MS).toISOString()
    const entries: ManifestEntry[] = [
      { file: `${segment.artifact_id}.mp4`, sha256: fileDigest(segment.bytes), link_expires_at: lease_until },
      { file: 'observations.jsonl', sha256: fileDigest(observationsFile), link_expires_at: lease_until },
    ]
    manifest = { decision_id, entries, entries_digest: entriesDigest(entries) }
  }
  const record: AuthorizationRecord = {
    type: 'authorization',
    decision_id,
    outcome: d.outcome,
    http: d.outcome === 'permit' ? 200 : 403,
    principal: req.principal,
    verb: 'export',
    target: segment.artifact_id,
    scope: segment.scope,
    purpose: req.purpose,
    grant_id: d.grant?.grant_id ?? null,
    reason: d.reason,
    pins,
    lease_until,
    result_digest: manifest?.entries_digest ?? null,
    decided_at: at.toISOString(),
  }
  // The record is committed before any link exists.
  pauli.record(record, at)
  return { record, manifest }
}

/**
 * Gluon reads new material through Pauli like any other principal.
 * With `revoked`, its grant is gone: the read is refused and recorded.
 */
export function readForScheduler(pauli: PauliLedger, rng: Rng, segment: Segment, at: Date, revoked = false): AuthorizationRecord {
  const record: AuthorizationRecord = {
    type: 'authorization',
    decision_id: rng.id('dec', 10),
    outcome: revoked ? 'unauthorized' : 'permit',
    http: revoked ? 403 : 200,
    principal: GLUON,
    verb: 'read_artifact',
    target: segment.artifact_id,
    scope: segment.scope,
    purpose: 'inference',
    grant_id: revoked ? null : 'grant_gluon_inference',
    reason: revoked ? 'grant grant_gluon_inference revoked; no grant covers read_artifact x inference x scope' : 'grant grant_gluon_inference covers read_artifact x inference x scope',
    pins: {
      watermark: segment.log_position ?? 0,
      config_version: CONFIG_VERSION,
      scope_graph_version: SCOPE_GRAPH_VERSION,
      policy_version: pauli.policyVersion,
      material_position: segment.material_position ?? 0,
    },
    lease_until: revoked ? null : new Date(at.getTime() + LEASE_MS).toISOString(),
    result_digest: null,
    decided_at: at.toISOString(),
  }
  pauli.record(record, at)
  return record
}

/** Two-person rule: the approver must be a different person from the maker. */
export function approveGrant(grant: Grant, approver: string): { ok: boolean; grant: Grant; reason: string | null } {
  if (approver === grant.maker) return { ok: false, grant, reason: 'self-approval refused: maker and approver are the same person' }
  return { ok: true, grant: { ...grant, approver, status: 'live' }, reason: null }
}

/**
 * The extract call when Pauli's database is unreachable: no decision can be
 * recorded, so none is made. No record, no link.
 */
export function extractWhenMonitorDown(): { http: 503; record: null; manifest: null; reason: string } {
  return { http: 503, record: null, manifest: null, reason: 'ledger unreachable, so no decision' }
}

/** Coverage: what an origin reported against what its expectation contract says it owed. */
export function coverage(owedMin: number, reportedMin: number) {
  const share = owedMin > 0 ? reportedMin / owedMin : 0
  return { owedMin, reportedMin, darkMin: owedMin - reportedMin, share }
}

/** A figure never travels without its coverage. */
export const boundedStatement = (count: number, unit: string, share: number) => `at least ${count} ${unit}, over ${Math.round(share * 100)}% of operating time`

export interface VerifyReport {
  files: { file: string; ok: boolean }[]
  digestOk: boolean
  recordOk: boolean
  /** The same check run on a copy with one byte flipped. Must fail. */
  flippedByteCaught: boolean
}

/** What verify-extract.py does on the lab's side, offline. */
export function verifyExtract(manifest: Manifest, files: Record<string, string>, record: AuthorizationRecord): VerifyReport {
  const fileChecks = manifest.entries.map((e) => ({ file: e.file, ok: files[e.file] !== undefined && fileDigest(files[e.file]) === e.sha256 }))
  const first = manifest.entries[0]
  const original = files[first.file] ?? ''
  const flipped = original.length ? String.fromCharCode(original.charCodeAt(0) ^ 1) + original.slice(1) : 'x'
  return {
    files: fileChecks,
    digestOk: entriesDigest(manifest.entries) === manifest.entries_digest,
    recordOk: record.result_digest === manifest.entries_digest && record.decision_id === manifest.decision_id,
    flippedByteCaught: fileDigest(flipped) !== first.sha256,
  }
}
