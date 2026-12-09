import { create } from 'zustand'
import { archScenario, archSteps, type ArchLayerId, type ArchScenarioId, type ArchStepId } from '../../config/architecture'
import { useApp } from '../../core/store'
import type { HumanAction, ReasonCode } from '../../sim/loopCase'
import { createRng } from '../../sim/rng'
import {
  GLUON,
  LAB,
  PauliLedger,
  SCOPE,
  extract,
  holdoutConflict,
  makeSegment,
  readForScheduler,
  verifyExtract,
  type AuthorizationRecord,
  type Grant,
  type Manifest,
  type PauliEntry,
  type Purpose,
  type Segment,
  type VerifyReport,
} from './pauli'
import { runDrill, type DrillResult } from './scenarios'

/**
 * Architecture director. Moves one segment from a camera to a lab, step by
 * step, through the stack. Even cycles: the lab asks for evaluation and a
 * second person approves the grant. Odd cycles: the lab asks for training on
 * the same road and the holdout rule refuses it; the attempt is still recorded.
 */

export type ArchPhase = ArchStepId | 'approve'

export const archPhaseSeconds: Record<ArchPhase, number> = {
  enrol: 3.4,
  capture: 3.2,
  seal: 3.0,
  admit: 3.2,
  process: 4.2,
  grant: 2.0,
  approve: Infinity,
  extract: 4.2,
  verify: 4.4,
}

const order: ArchPhase[] = ['enrol', 'capture', 'seal', 'admit', 'process', 'grant', 'approve', 'extract', 'verify']

/** Which walkthrough step a phase belongs to. */
export const phaseStepId = (p: ArchPhase): ArchStepId => (p === 'approve' ? 'grant' : p)

/** Seconds per beat of a "What if" drill. */
export const BEAT_S = 3.4
/** In autoplay, a finished drill hands back to the walkthrough after this long. */
export const DRILL_HOLD_S = 5

export interface Drill {
  id: ArchScenarioId
  beat: number
  t: number
  done: boolean
  /** Computed when the last beat starts. */
  result: DrillResult | null
}

export const MAKER = 'Data steward (maker)'
export const APPROVER = 'Second approver'

export interface ArchState {
  phase: ArchPhase
  t: number
  cycle: number
  /** The purpose the lab asks for this cycle. */
  purpose: Purpose
  segment: Segment
  logPosition: number
  materialPosition: number
  grant: Grant | null
  grants: Grant[]
  readRecord: AuthorizationRecord | null
  record: AuthorizationRecord | null
  manifest: Manifest | null
  report: VerifyReport | null
  /** Pauli records, newest last. */
  entries: PauliEntry[]
  /** Layer the user clicked; overrides the walkthrough's layer in the detail panel. */
  pinned: ArchLayerId | null
  /** Running "What if" drill. The walkthrough waits while one runs. */
  drill: Drill | null
  /** Which tab the left panel shows. */
  tab: 'walk' | 'whatif'
  tick: (dt: number) => void
  startDrill: (id: ArchScenarioId) => void
  stopDrill: () => void
  setTab: (tab: 'walk' | 'whatif') => void
  decide: (action: HumanAction, reason: ReasonCode | null, simulated: boolean) => void
  pin: (id: ArchLayerId | null) => void
}

const rng = createRng(4211)
export const pauliLedger = new PauliLedger()
const ticker = (level: 'info' | 'ok' | 'alert', text: string) => useApp.getState().pushTicker({ level, text })

/** Files the lab will hold after a permitted extract, keyed by name. */
export const labFiles: Record<string, string> = {}

const observationsFile = (s: Segment) => `{"method":"pass_count@1","artifact":"${s.artifact_id}","passes":8,"coverage":0.92}\n`

function seed() {
  const at = new Date(Date.now() - 6 * 3600_000)
  // The scheduler's own read grant, approved by two people like any other.
  pauliLedger.record(
    {
      type: 'grant',
      grant: {
        grant_id: 'grant_gluon_inference',
        verb: 'read_artifact',
        purpose: 'inference',
        scope: SCOPE,
        grantee: GLUON,
        maker: MAKER,
        approver: APPROVER,
        expires_at: new Date(at.getTime() + 90 * 86400_000).toISOString(),
        status: 'live',
        reason: null,
      },
      recorded_at: at.toISOString(),
    },
    at,
  )
}
seed()

const purposeFor = (cycle: number): Purpose => (cycle % 2 === 0 ? 'evaluation' : 'training')

function freshCycle(cycle: number, logPosition: number, materialPosition: number) {
  return {
    phase: 'enrol' as ArchPhase,
    t: 0,
    cycle,
    purpose: purposeFor(cycle),
    segment: makeSegment(rng, new Date()),
    logPosition,
    materialPosition,
    grant: null,
    readRecord: null,
    record: null,
    manifest: null,
    report: null,
  }
}

export const useArch = create<ArchState>((set, get) => ({
  ...freshCycle(0, 18_204, 6_412),
  grants: [],
  entries: [...pauliLedger.entries],
  pinned: null,
  drill: null,
  tab: 'walk',

  tick: (dt) => {
    const s = get()
    if (s.drill) {
      tickDrill(s.drill, dt)
      return
    }
    const t = s.t + dt
    if (t < archPhaseSeconds[s.phase]) {
      set({ t })
      return
    }
    let next = order[(order.indexOf(s.phase) + 1) % order.length]
    // A refused grant has no approval to wait for.
    if (next === 'approve' && s.grant?.status !== 'proposed') next = 'extract'
    enter(next)
  },

  decide: (action, reason, simulated) => {
    const s = get()
    if (s.phase !== 'approve' || !s.grant) return
    const at = new Date()
    const accepted = action !== 'reject'
    const grant: Grant = {
      ...s.grant,
      approver: APPROVER,
      status: accepted ? 'live' : 'rejected',
      reason: accepted ? null : `rejected by second approver${reason ? ` (${reason})` : ''}`,
    }
    pauliLedger.record({ type: 'grant', grant, recorded_at: at.toISOString() }, at)
    const grants = s.grants.map((g) => (g.grant_id === grant.grant_id ? grant : g))
    set({ grant, grants, entries: [...pauliLedger.entries] })
    const who = simulated ? `${APPROVER} (simulated)` : APPROVER
    ticker(accepted ? 'ok' : 'alert', `${who}: ${accepted ? 'approved' : 'rejected'} export grant ${grant.grant_id}`)
    enter('extract')
  },

  pin: (pinned) => set({ pinned }),

  startDrill: (id) => {
    const sc = archScenario(id)
    set({ drill: { id, beat: 0, t: 0, done: false, result: null }, tab: 'whatif', pinned: null })
    ticker(sc.kind === 'blocked' ? 'alert' : 'info', `Drill: ${sc.question}`)
  },
  stopDrill: () => set({ drill: null }),
  setTab: (tab) => set({ tab }),
}))

function tickDrill(d: Drill, dt: number) {
  const sc = archScenario(d.id)
  const t = d.t + dt
  if (d.done) {
    // Unattended demos move on; a presenter keeps the verdict on screen.
    if (useApp.getState().autoplay && t > DRILL_HOLD_S) useArch.setState({ drill: null, tab: 'walk' })
    else useArch.setState({ drill: { ...d, t } })
    return
  }
  if (t < BEAT_S) {
    useArch.setState({ drill: { ...d, t } })
    return
  }
  const beat = d.beat + 1
  if (beat >= sc.beats.length) {
    useArch.setState({ drill: { ...d, t: 0, done: true } })
    return
  }
  let result = d.result
  if (beat === sc.beats.length - 1) {
    const s = useArch.getState()
    result = runDrill(d.id, { pauli: pauliLedger, rng, segment: s.segment, logPosition: s.logPosition })
    useArch.setState({ entries: [...pauliLedger.entries] })
    ticker(result.tone === 'alert' ? 'alert' : 'ok', `${sc.label}: ${result.status.toLowerCase()}`)
  }
  useArch.setState({ drill: { ...d, beat, t: 0, result } })
}

function enter(phase: ArchPhase) {
  const s = useArch.getState()
  const at = new Date()
  switch (phase) {
    case 'enrol': {
      const cycle = s.cycle + 1
      useArch.setState(freshCycle(cycle, s.logPosition, s.materialPosition))
      ticker('info', `Enrol: origin_cam07 on ${SCOPE}, public key kept, private key printed once`)
      return
    }
    case 'capture':
      ticker('info', `Photon: recording ${useArch.getState().segment.artifact_id}, fragments signed and chained`)
      break
    case 'seal':
      ticker('info', `Seal: sha256 ${s.segment.digest.slice(0, 16)}… appended by origin_cam07`)
      break
    case 'admit': {
      const logPosition = s.logPosition + 1
      const materialPosition = s.materialPosition + 1
      const segment = { ...s.segment, log_position: logPosition, material_position: materialPosition }
      useArch.setState({ phase, t: 0, segment, logPosition, materialPosition })
      ticker('ok', `Ingest: signature and chain verified, log position ${logPosition}, material position ${materialPosition}`)
      return
    }
    case 'process': {
      const readRecord = readForScheduler(pauliLedger, rng, s.segment, at)
      labFiles[`${s.segment.artifact_id}.mp4`] = s.segment.bytes
      labFiles['observations.jsonl'] = observationsFile(s.segment)
      useArch.setState({ phase, t: 0, readRecord, logPosition: s.logPosition + 1, entries: [...pauliLedger.entries] })
      ticker('info', `Gluon: pass_count@1 on Triton over ${s.segment.artifact_id}, read permitted by Pauli`)
      return
    }
    case 'grant': {
      const proposal: Grant = {
        grant_id: rng.id('grant', 8),
        verb: 'export',
        purpose: s.purpose,
        scope: SCOPE,
        grantee: LAB,
        maker: MAKER,
        approver: null,
        expires_at: new Date(at.getTime() + 30 * 86400_000).toISOString(),
        status: 'proposed',
        reason: null,
      }
      const conflict = holdoutConflict(s.grants, proposal)
      const grant: Grant = conflict ? { ...proposal, status: 'refused', reason: `holdout rule: ${conflict.grant_id} took this scope for ${conflict.purpose}` } : proposal
      pauliLedger.record({ type: 'grant', grant, recorded_at: at.toISOString() }, at)
      // Only one live lab grant at a time in this demo; earlier ones expire.
      const grants = [...s.grants.filter((g) => g.grantee !== LAB || g.purpose !== s.purpose), grant]
      useArch.setState({ phase, t: 0, grant, grants, entries: [...pauliLedger.entries] })
      if (conflict) ticker('alert', `Pauli: ${s.purpose} export grant refused, ${grant.reason}`)
      else ticker('info', `${MAKER} proposed export grant ${grant.grant_id} for ${s.purpose}`)
      return
    }
    case 'approve':
      ticker('alert', `Awaiting ${APPROVER}. Self-approval is refused.`)
      break
    case 'extract': {
      const { record, manifest } = extract(pauliLedger, s.grants, rng, s.segment, labFiles['observations.jsonl'] ?? '', { principal: LAB, purpose: s.purpose }, at)
      useArch.setState({ phase, t: 0, record, manifest, entries: [...pauliLedger.entries] })
      if (record.outcome === 'permit') ticker('ok', `Extract: 200 permit, ${record.decision_id} recorded, ${manifest?.entries.length} links minted`)
      else ticker('alert', `Extract: 403 unauthorized, ${record.decision_id} recorded, no links`)
      return
    }
    case 'verify': {
      const report = s.manifest && s.record ? verifyExtract(s.manifest, labFiles, s.record) : null
      useArch.setState({ phase, t: 0, report })
      if (report) {
        const ok = report.files.every((f) => f.ok) && report.digestOk && report.recordOk
        ticker(ok ? 'ok' : 'alert', `Lab: ${report.files.length} files re-hashed offline, ${ok ? 'all match' : 'mismatch'}`)
      } else ticker('info', 'Lab: nothing to verify. The refusal is on the record.')
      return
    }
  }
  useArch.setState({ phase, t: 0 })
}

let announced = false
/** Called when the scene mounts, so the ticker starts with the first step. */
export function announceArch() {
  if (announced) return
  announced = true
  ticker('info', `Enrol: origin_cam07 on ${SCOPE}, public key kept, private key printed once`)
}

export const stepIndex = (p: ArchPhase) => archSteps.findIndex((s) => s.id === phaseStepId(p))
