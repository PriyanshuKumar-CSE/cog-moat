import { useCallback } from 'react'
import { archLayers, archScenario, archScenarios, archSteps, pauliPurposes, pauliVerbs, type ArchLayerId } from '../../config/architecture'
import { useApp, useFact, type JsonInspect } from '../../core/store'
import { ApprovalCard } from '../../hud/ApprovalCard'
import { Panel } from '../../hud/Panel'
import { CheckRow, Chip, Divider, KV } from '../../hud/widgets'
import { demoKey } from '../../sim/ledger'
import { APPROVER, MAKER, pauliLedger, phaseStepId, stepIndex, useArch } from './archStore'
import type { PauliEntry } from './pauli'

export function ArchHud() {
  const phase = useArch((s) => s.phase)
  const drill = useArch((s) => s.drill)
  return (
    <>
      {/* Each side is one column, so panels can grow without ever overlapping. */}
      <div className="arch__col arch__col--left">
        <LayersPanel />
        <PathPanel />
      </div>
      <div className="arch__col arch__col--right">
        <DetailPanel />
        <RecordsPanel />
      </div>
      {drill?.result && <Verdict />}
      {phase === 'approve' && !drill && <Approval />}
    </>
  )
}

/** The layer shown in the detail panel: pinned by the user, or the walkthrough's. */
function useFocus(): { focus: ArchLayerId; pinned: boolean } {
  const pinned = useArch((s) => s.pinned)
  const phase = useArch((s) => s.phase)
  const drill = useArch((s) => s.drill)
  const sc = drill ? archScenario(drill.id) : null
  const drillLayer = drill && sc ? sc.beats[drill.done ? sc.beats.length - 1 : drill.beat].layer : null
  return { focus: drillLayer ?? pinned ?? archSteps[stepIndex(phase)].layer, pinned: !drillLayer && pinned !== null }
}

function LayersPanel() {
  const { focus } = useFocus()
  const pin = useArch((s) => s.pin)
  const pinned = useArch((s) => s.pinned)
  const showStatus = useFact('archBuildStatus')
  const repo = useFact('archRepo')
  return (
    <Panel title="The phyOS stack" tag="click a layer" anchor={{}} width={392} testId="arch-layers">
      <div className="arch__layers">
        {archLayers.map((l) => (
          <button
            key={l.id}
            className={`arch__layer ${l.id === focus ? 'is-focus' : ''} ${l.inside ? 'is-inside' : ''}`}
            aria-pressed={pinned === l.id}
            onClick={() => pin(pinned === l.id ? null : l.id)}
          >
            <span className="mono arch__layer-tag">{l.tag}</span>
            <span className="arch__layer-main">
              <span className="arch__layer-name">{l.name}</span>
              <span className="arch__layer-q">{l.question}</span>
            </span>
            {showStatus && l.status && <Chip tone={l.status.tone}>{l.status.label}</Chip>}
          </button>
        ))}
      </div>
      {(showStatus || repo) && <div className="arch__foot mono">{[repo, showStatus].filter(Boolean).join(' · ')}</div>}
    </Panel>
  )
}

/** Left panel: the walkthrough, or the "What if" drills. */
function PathPanel() {
  const tab = useArch((s) => s.tab)
  const setTab = useArch((s) => s.setTab)
  const purpose = useArch((s) => s.purpose)
  const drill = useArch((s) => s.drill)
  return (
    <Panel
      title={tab === 'walk' ? 'One byte, camera to lab' : 'What if'}
      tag={tab === 'walk' && !drill ? <Chip tone={purpose === 'evaluation' ? undefined : 'warn'}>{purpose.toUpperCase()}</Chip> : drill ? <Chip tone="warn">DRILL</Chip> : 'pick one'}
      anchor={{}}
      width={392}
      className="arch__path-panel"
      testId="arch-path"
    >
      <div className="arch__tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'walk'} className={`arch__tab ${tab === 'walk' ? 'is-on' : ''}`} onClick={() => setTab('walk')}>
          Data flow
        </button>
        <button role="tab" aria-selected={tab === 'whatif'} className={`arch__tab ${tab === 'whatif' ? 'is-on' : ''}`} onClick={() => setTab('whatif')}>
          What if it breaks?
        </button>
      </div>
      {tab === 'walk' ? <WalkView /> : <WhatIfView />}
    </Panel>
  )
}

function WhatIfView() {
  const drill = useArch((s) => s.drill)
  const start = useArch((s) => s.startDrill)
  const sc = drill ? archScenario(drill.id) : null
  const beat = drill && sc ? (drill.done ? sc.beats.length - 1 : drill.beat) : -1
  return (
    <div data-testid="arch-whatif">
      <div className="arch__drills">
        {archScenarios.map((x) => (
          <button key={x.id} className={`arch__drill ${drill?.id === x.id ? 'is-on' : ''}`} onClick={() => start(x.id)}>
            {x.label}
          </button>
        ))}
      </div>
      {!sc && <div className="arch__detail arch__hint">Pick a failure to see what phyOS does. Each one runs live checks on the stack.</div>}
      {sc && drill && (
        <>
          <div className="arch__question">{sc.question}</div>
          <div className="arch__beats">
            {sc.beats.map((b, i) => (
              <div key={i} className={`arch__beat ${i === beat ? 'is-active' : i < beat ? 'is-done' : ''} ${i === beat ? '' : 'is-short'} arch__beat--${b.tone}`}>
                <span className="mono steps__n">{i + 1}</span>
                <span>{b.text}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** The drill's verdict, front and centre: what phyOS did, with the live checks. */
function Verdict() {
  const drill = useArch((s) => s.drill)
  const stop = useArch((s) => s.stopDrill)
  if (!drill?.result) return null
  const sc = archScenario(drill.id)
  const result = drill.result
  return (
    <div className={`arch__verdict is-${result.tone}`} data-testid="arch-verdict">
      <div className="arch__verdict-head">
        <span className="arch__verdict-kicker">{sc.kind === 'blocked' ? 'WHAT PHYOS DID' : 'HOW PHYOS COPES'}</span>
        <span className="mono arch__verdict-status">{result.status}</span>
        <span className="arch__verdict-btns">
          {result.inspect && (
            <button className="btn btn--small" onClick={() => useApp.getState().setInspect(withLedgerChecks(result.inspect!))}>
              inspect
            </button>
          )}
          {drill.done && (
            <button className="btn btn--small" onClick={stop}>
              back to data flow
            </button>
          )}
        </span>
      </div>
      <div className="arch__verdict-body">
        <div>
          {result.checks.map((c) => (
            <CheckRow key={c.label} state={c.state}>
              {c.label}
            </CheckRow>
          ))}
        </div>
        <div>
          {result.facts.map((f) => (
            <KV key={f.k} k={f.k} v={f.v} mono={false} />
          ))}
          <div className="arch__outcome">{sc.outcome}</div>
        </div>
      </div>
    </div>
  )
}

/** Records drawn from Pauli's ledger get their chain re-checked in the inspector. */
function withLedgerChecks(inspect: JsonInspect): JsonInspect {
  if (inspect.checks) return inspect
  const data = inspect.data as { block?: { seq: number } }
  const entry = data.block ? pauliLedger.entries.find((e) => e.block.seq === data.block!.seq) : undefined
  if (!entry) return inspect
  const v = pauliLedger.verify(entry)
  return {
    ...inspect,
    checks: [
      { label: 'Record hash matches', ok: v.payloadHashOk },
      { label: 'Block hash recomputed', ok: v.blockHashOk },
      { label: 'Linked to previous record', ok: v.linkOk },
      { label: 'Ed25519 signature valid', ok: v.signatureOk },
    ],
  }
}

function WalkView() {
  const phase = useArch((s) => s.phase)
  const t = useArch((s) => s.t)
  const purpose = useArch((s) => s.purpose)
  const grant = useArch((s) => s.grant)
  const record = useArch((s) => s.record)
  const segment = useArch((s) => s.segment)
  const report = useArch((s) => s.report)
  const manifest = useArch((s) => s.manifest)
  const readRecord = useArch((s) => s.readRecord)
  const active = stepIndex(phase)
  const step = archSteps[active]
  const refused = grant?.status === 'refused' || grant?.status === 'rejected'
  const useRefusedCopy = refused && step.refused && (step.id !== 'grant' || grant?.status === 'refused')
  const detail = (useRefusedCopy ? step.refused! : step.detail).replace('{purpose}', purpose)

  return (
    <>
      <div className="arch__legend mono" data-testid="arch-legend">
        <span className="arch__dot arch__dot--fact" /> facts up
        <span className="arch__dot arch__dot--work" /> AI work
        <span className="arch__dot arch__dot--request" /> requests
        <span className="arch__dot arch__dot--answer" /> answers
      </div>
      <div className="arch__steps">
        {archSteps.map((s, i) => (
          <div key={s.id} className={`arch__step ${i === active ? 'is-active' : i < active ? 'is-done' : ''}`}>
            <span className="mono steps__n">{String(i + 1).padStart(2, '0')}</span>
            <span className="arch__step-title">{s.title}</span>
            <span className="mono arch__step-cmd">{s.cmd}</span>
          </div>
        ))}
      </div>
      <Divider label={phase === 'approve' ? 'human gate · two people' : step.title} />
      <div className="arch__detail">{detail}</div>
      <div className="arch__facts">
        {phaseStepId(phase) === 'seal' && <KV k="sha256" v={`${segment.digest.slice(0, 28)}…`} />}
        {(phase === 'admit' || phase === 'process') && segment.log_position !== null && (
          <KV k="log · material position" v={`${segment.log_position} · ${segment.material_position}`} />
        )}
        {phase === 'process' && readRecord && <KV k="read decision" v={`${readRecord.decision_id} · 200 permit`} />}
        {(phase === 'grant' || phase === 'approve') && grant && (
          <KV
            k="grant"
            v={<span className={grant.status === 'refused' ? 'text-alert' : ''}>{`${grant.grant_id} · ${grant.status === 'proposed' ? 'awaiting second person' : grant.status}`}</span>}
          />
        )}
        {phase === 'extract' && record && t > 1.6 && (
          <KV
            k="decision"
            v={
              <span className={record.outcome === 'permit' ? 'text-ok' : 'text-alert'}>
                {`${record.decision_id} · ${record.outcome === 'permit' ? `200 permit · ${manifest?.entries.length} links` : '403 · no links'}`}
              </span>
            }
          />
        )}
        {phase === 'verify' && report && (
          <div className="arch__verify" data-testid="arch-verify">
            {report.files.map((f) => (
              <CheckRow key={f.file} state={f.ok ? 'pass' : 'fail'}>
                <span title={f.file}>{f.file.endsWith('.mp4') ? 'Segment' : 'Observations'} re-hashed</span>
              </CheckRow>
            ))}
            <CheckRow state={report.digestOk && report.recordOk ? 'pass' : 'fail'}>Digest = Pauli’s record</CheckRow>
            <CheckRow state={report.flippedByteCaught ? 'pass' : 'fail'}>Flipped byte caught</CheckRow>
          </div>
        )}
        {phase === 'verify' && !report && record && <KV k="cited decision" v={`${record.decision_id} · 403`} />}
      </div>
    </>
  )
}

function DetailPanel() {
  const { focus, pinned } = useFocus()
  const pin = useArch((s) => s.pin)
  const showStatus = useFact('archBuildStatus')
  const layer = archLayers.find((l) => l.id === focus)!
  return (
    <Panel
      title={layer.name}
      tag={pinned ? <button className="btn btn--small" onClick={() => pin(null)}>follow walkthrough</button> : layer.tag}
      anchor={{}}
      className="arch__detail-panel"
      width={400}
      testId="arch-detail"
    >
      <div className="arch__role">{layer.role}</div>
      <div className="arch__line">{layer.line}</div>
      <ul className="arch__points">
        {layer.points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      {layer.id === 'pauli' && (
        <>
          <Divider label={`${pauliVerbs.length} verbs · no delete, there is no deletion`} />
          <div className="arch__chips">
            {pauliVerbs.map((v) => (
              <Chip key={v} tone="dim">
                {v}
              </Chip>
            ))}
          </div>
          <Divider label={`${pauliPurposes.length} purposes · declared, then enforced`} />
          <div className="arch__chips">
            {pauliPurposes.map((v) => (
              <Chip key={v} tone="dim">
                {v}
              </Chip>
            ))}
          </div>
        </>
      )}
      {layer.rule && (
        <>
          <Divider label="enforced by the build" />
          <div className="arch__rule">
            <span className="arch__rule-name">{layer.rule.rule}.</span> {layer.rule.why}
          </div>
        </>
      )}
      {showStatus && layer.status && (
        <>
          <Divider label="built · designed" />
          <div className="arch__chips">
            {layer.status.built.map((b) => (
              <Chip key={b} tone="ok">
                {b}
              </Chip>
            ))}
            {layer.status.designed.map((d) => (
              <Chip key={d} tone="dim">
                {d}
              </Chip>
            ))}
          </div>
        </>
      )}
      {layer.pkg && <div className="arch__pkg mono">{layer.pkg}</div>}
    </Panel>
  )
}

function entryLabel(e: PauliEntry): { kind: string; text: string; chip: string; tone: 'ok' | 'alert' | 'warn' | 'dim' | undefined } {
  const p = e.payload
  if (p.type === 'grant') {
    const g = p.grant
    const tone = g.status === 'live' ? 'ok' : g.status === 'proposed' ? undefined : 'alert'
    return { kind: 'GRANT', text: `${g.verb} · ${g.purpose}`, chip: g.status.toUpperCase(), tone }
  }
  return {
    kind: p.verb === 'export' ? 'EXPORT' : 'READ',
    text: `${p.principal.split(' · ')[0]} · ${p.purpose}`,
    chip: p.outcome === 'permit' ? '200 PERMIT' : '403 UNAUTHORIZED',
    tone: p.outcome === 'permit' ? 'ok' : 'alert',
  }
}

export function inspectEntry(e: PauliEntry) {
  const v = pauliLedger.verify(e)
  const p = e.payload
  useApp.getState().setInspect({
    title: `Pauli ledger #${e.block.seq}`,
    subtitle: p.type === 'grant' ? 'Grant record. Maker and approver are different people.' : 'Authorization record. Written before any link exists.',
    data: { block: e.block, record: p },
    checks: [
      { label: 'Record hash matches', ok: v.payloadHashOk },
      { label: 'Block hash recomputed', ok: v.blockHashOk },
      { label: 'Linked to previous record', ok: v.linkOk },
      { label: 'Ed25519 signature valid', ok: v.signatureOk },
    ],
  })
}

function RecordsPanel() {
  const entries = useArch((s) => s.entries)
  return (
    <Panel title="Pauli records" tag={`${entries.length} ${entries.length === 1 ? 'record' : 'records'}`} anchor={{}} width={400} className="arch__records-panel" testId="arch-records">
      <div className="arch__records-note">Every decision is recorded, permitted or not. Click one.</div>
      {entries
        .slice(-6)
        .reverse()
        .map((e) => {
          const l = entryLabel(e)
          return (
            <button key={e.block.seq} className="ledger-row arch__record" onClick={() => inspectEntry(e)}>
              <span className="mono ledger-row__seq">#{e.block.seq}</span>
              <span className="arch__record-kind">{l.kind}</span>
              <span className="mono ledger-row__hash">{l.text}</span>
              <Chip tone={l.tone}>{l.chip}</Chip>
            </button>
          )
        })}
      <Divider label="pins on every decision" />
      <div className="arch__chips">
        {['watermark', 'config', 'scope graph', 'policy', 'material'].map((p) => (
          <Chip key={p} tone="dim">
            {p}
          </Chip>
        ))}
      </div>
      <KV k="signing key" v={`${demoKey.keyId} (demo)`} />
    </Panel>
  )
}

function Approval() {
  const grant = useArch((s) => s.grant)
  const decide = useArch((s) => s.decide)
  const onDecide = useCallback(
    (a: Parameters<typeof decide>[0], r: Parameters<typeof decide>[1], _m: string | null, sim: boolean) => decide(a, r, sim),
    [decide],
  )
  if (!grant) return null
  return (
    <ApprovalCard decisionKey={grant.grant_id} title="Approve export grant" approverRole={APPROVER} onDecide={onDecide}>
      {MAKER} proposed {grant.grant_id}: export for {grant.purpose} on one road corridor, to one lab, expiring in 30 days. The maker cannot approve their own
      grant.
    </ApprovalCard>
  )
}
