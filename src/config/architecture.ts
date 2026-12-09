/**
 * Copy for the Architecture scene: the phyOS stack, layer by layer.
 *
 * Source: the phyOS field guide, built from the phyOS repository
 * (docs/dynamic-scheduler branch, 5 December 2026).
 * Build status is "as of December 2026" and can be hidden from the presenter
 * panel (fact `archBuildStatus`).
 *
 * Rule from the brand guardrails: phyOS is a name only. Never describe it as an
 * operating system in the UI.
 */

export type ArchLayerId = 'apps' | 'hadron' | 'syscalls' | 'pauli' | 'gluon' | 'base' | 'adapters' | 'world'

export interface ArchStatus {
  /** Short chip text. */
  label: string
  tone: 'ok' | 'warn' | 'dim'
  built: string[]
  designed: string[]
}

export interface ArchLayer {
  id: ArchLayerId
  /** Layer number from the field guide (1-4), or a short tag for what sits around phyOS. */
  tag: string
  name: string
  role: string
  /** The question this layer answers in the room where a number is argued about. */
  question: string
  line: string
  points: string[]
  /** Package path in the repository, when there is one. */
  pkg: string | null
  /** True for the four layers inside phyOS. */
  inside: boolean
  status: ArchStatus | null
  /** Import rule the build enforces for this layer, if any. */
  rule?: { rule: string; why: string }
}

/** Top to bottom, as the stack is drawn. */
export const archLayers: ArchLayer[] = [
  {
    id: 'apps',
    tag: 'ABOVE',
    name: 'Applications',
    role: 'Dashboards · Cognecto apps · partners · ERP · labs',
    question: 'Who is asking?',
    line: 'Customer dashboards, Cognecto apps, partner integrations, ERP and labs. They reach phyOS only through system calls.',
    points: ['No private path, including for Cognecto’s own software.', 'A lab can check what it received offline, with no phyOS code at all.'],
    pkg: null,
    inside: false,
    status: null,
  },
  {
    id: 'hadron',
    tag: 'ABOVE',
    name: 'Hadron',
    role: 'Interpretation · correlator · workflow',
    question: 'What does this number mean?',
    line: 'Decides that a number means something, raises work orders, assigns tasks and judges verdicts. The only place a domain word like pothole may live.',
    points: [
      'Every vertical is vocabulary here, never schema below. A new domain costs configuration, not a migration.',
      'No privileged access: it reads through system calls and writes back through the same door as a camera.',
      'A work order handed to a person is not actuation. It never leaves Hadron.',
    ],
    pkg: 'packages/hadron',
    inside: false,
    status: { label: 'boundary only', tone: 'dim', built: ['Package and import boundary'], designed: ['Correlator', 'Work orders', 'Verdicts'] },
    rule: { rule: 'Layers only import downward', why: 'Hadron interprets, Gluon dispatches, the base layer records.' },
  },
  {
    id: 'syscalls',
    tag: 'L3',
    name: 'System calls',
    role: 'The only surface in or out',
    question: 'How did anything get in or out?',
    line: 'Everything above phyOS uses the same calls. A reference monitor with a side door is not a reference monitor.',
    points: [
      'Seven calls: capture, submit, read as-of, subscribe, assert, attest, explain.',
      'Typed answers: 200 permit, 403 unauthorized, 409 denied. Each one writes a record.',
      'Runs in its own process, never beside ingest, and may not import the base layer.',
    ],
    pkg: 'packages/syscalls',
    inside: true,
    status: {
      label: '2 of 7 calls',
      tone: 'warn',
      built: ['Extract', 'Read', 'Offline verifier'],
      designed: ['capture', 'submit', 'read as-of', 'subscribe', 'assert', 'attest', 'explain'],
    },
    rule: { rule: 'The surface has no side door', why: 'System calls may not import the base layer. Every read goes through Pauli.' },
  },
  {
    id: 'pauli',
    tag: 'L4',
    name: 'Pauli',
    role: 'Reference monitor · deny by default',
    question: 'Who allowed that, on what basis?',
    line: 'Decides every request and writes an authorization record for every decision, permitted or not.',
    points: [
      'Machines and people under one mechanism. The scheduler is a principal, like the night foreman.',
      'Two-person grants. Self-approval is refused. Every grant expires; reads and exports name a purpose.',
      'Uncertainty cuts against whoever benefits from the assertion.',
      'Five pins on every record make a decision re-runnable years later.',
    ],
    pkg: 'packages/pauli',
    inside: true,
    status: {
      label: 'core built',
      tone: 'ok',
      built: ['Principals', 'Two-person grants', 'Restrictions', 'Decide', 'Ledger', 'Records'],
      designed: ['Guard facts and freshness', 'Break-glass', 'Degraded mode', 'Genesis record'],
    },
    rule: { rule: 'Only the monitor mints a link', why: 'No link to bytes exists without a recorded decision.' },
  },
  {
    id: 'gluon',
    tag: 'L2',
    name: 'Gluon',
    role: 'Scheduler · everything that acts',
    question: 'What ran over it, and when?',
    line: 'Which method runs over which material, when, in what order, under whose authority and at what cost. It dispatches methods it cannot interpret.',
    points: [
      'A use case costs configuration: register a method, bind it to a scope. Zero code.',
      'Models run in containers served by Triton. No LLM sits on the dispatch path.',
      'Results return through the ingest door like a camera’s. Re-runs are idempotent.',
    ],
    pkg: 'packages/gluon',
    inside: true,
    status: {
      label: 'partly built',
      tone: 'warn',
      built: ['Methods', 'Bindings', 'Watch loop', 'Triton container methods', 'Reads through Pauli'],
      designed: ['Needs and outputs planner', 'Processing coverage', 'Leases', 'Replanning'],
    },
    rule: { rule: 'The scheduler cannot import Hadron', why: 'It runs methods it cannot interpret.' },
  },
  {
    id: 'base',
    tag: 'L1',
    name: 'Base layer',
    role: 'Append-only · bitemporal · hash-chained · signed',
    question: 'What did your sensors actually see?',
    line: 'Artifacts, observations, subjects, scope and coverage. Never edited: a correction is a new entry that cites the old one.',
    points: [
      'Silence is a fact. Coverage tells a dark camera from a quiet one.',
      'A number never travels alone: “at least seven passes, over 64% of operating time”.',
      'Occurrence time and belief time are kept apart. “What did we believe on 30 June” is a query.',
    ],
    pkg: 'packages/base',
    inside: true,
    status: {
      label: 'built',
      tone: 'ok',
      built: ['Schema', 'Ingest', 'Fold', 'Coverage', 'Enrolment', 'Reads', 'Explain', 'Write links', 'Provisioning'],
      designed: ['Certificates (attest)', 'Standing projection'],
    },
    rule: { rule: 'Nothing inside imports an adapter', why: 'An adapter is a client of phyOS, never a part of it.' },
  },
  {
    id: 'adapters',
    tag: 'EDGE',
    name: 'Adapters',
    role: 'Photon sees · Boson hears · custody boundary',
    question: 'Who signed what came in?',
    line: 'Adapters run inside the device’s custody boundary and sign with its key. They capture; they never conclude.',
    points: [
      'Central ingest verifies signatures and never creates them.',
      'A phone that records is an origin, enrolled from a QR code.',
      'Legacy road-survey packages import as a reviewed, deterministic plan.',
    ],
    pkg: 'packages/adapters',
    inside: false,
    status: {
      label: 'Photon live',
      tone: 'ok',
      built: ['Photon live recording', 'Camera fleet', 'Phones as origins', 'Seal and recovery', 'Legacy import'],
      designed: ['Boson IoT adapter'],
    },
    rule: { rule: 'A device holds no database', why: 'A device authenticates with its key; it needs no connection.' },
  },
  {
    id: 'world',
    tag: 'WORLD',
    name: 'The world',
    role: 'Cameras · meters · GNSS · phones · inspectors · machines',
    question: 'What is out there?',
    line: 'Every device that feeds phyOS is enrolled as an origin with a signing key and a contract for what it owes.',
    points: [
      'Enrolling a device is a grant: installing its key mints a source of truth.',
      'Each origin declares what it owes: continuous, periodic, episodic or on demand.',
    ],
    pkg: null,
    inside: false,
    status: null,
  },
]

export const archLayer = (id: ArchLayerId) => archLayers.find((l) => l.id === id)!

/** Devices drawn on the floor of the stack. */
export const archDevices = ['Camera', 'Meter', 'GNSS', 'Phone', 'Machine', 'Inspector'] as const

/** System calls drawn as ports on the L3 plate. */
export const archSyscalls: { name: string; built: boolean }[] = [
  { name: 'capture', built: false },
  { name: 'submit', built: false },
  { name: 'read', built: true },
  { name: 'subscribe', built: false },
  { name: 'assert', built: false },
  { name: 'attest', built: false },
  { name: 'extract', built: true },
]

/** Domains held as vocabulary in Hadron. Each maps to a vertical scene. */
export const archDomains = [
  { id: 'road', label: 'road' },
  { id: 'mine', label: 'mine' },
  { id: 'water', label: 'water' },
  { id: 'forest', label: 'forest' },
  { id: 'building', label: 'building' },
] as const

export const archApps = ['Dashboards', 'Cognecto apps', 'Partners', 'ERP', 'Lab'] as const

/** Pauli's closed sets, shown in the Pauli detail. */
export const pauliVerbs = ['read_artifact', 'read_observation', 'read_projection', 'resolve', 'dispatch', 'export', 'attest', 'configure', 'grant'] as const
export const pauliPurposes = ['inference', 'delivery', 'training', 'evaluation', 'incident_review', 'dispute', 'maintenance', 'compliance'] as const

export type ArchStepId = 'enrol' | 'capture' | 'seal' | 'admit' | 'process' | 'grant' | 'extract' | 'verify'

export interface ArchStep {
  id: ArchStepId
  title: string
  layer: ArchLayerId
  /** Command or call that does this step in the repository. */
  cmd: string
  detail: string
  /** Copy used instead when the lab is refused (holdout rule or rejected grant). */
  refused?: string
}

/** "One byte, from a camera to a lab": the path that is built today, end to end. */
export const archSteps: ArchStep[] = [
  {
    id: 'enrol',
    title: 'Enrol',
    layer: 'world',
    cmd: 'phyos-enrol',
    detail:
      'An operator creates the customer, the scope (a road), a retention regime with its legal basis, and an origin for the camera. The private key is printed once; phyOS keeps only the public key.',
  },
  {
    id: 'capture',
    title: 'Capture',
    layer: 'adapters',
    cmd: 'phyos-photon',
    detail: 'Photon records the camera stream into a five-minute segment and ships fragments as they close. Every batch is signed and chained to the one before.',
  },
  {
    id: 'seal',
    title: 'Seal',
    layer: 'adapters',
    cmd: 'phyos-photon',
    detail: 'The segment rolls. Photon uploads the bytes to the content-addressed store and appends a seal carrying their SHA-256 digest.',
  },
  {
    id: 'admit',
    title: 'Admit',
    layer: 'base',
    cmd: 'base.ingest',
    detail: 'Ingest verifies the signature and the chain, marks any gap, and assigns a log position and a material position. Coverage now knows the camera reported.',
  },
  {
    id: 'process',
    title: 'Process',
    layer: 'gluon',
    cmd: 'phyos-watch',
    detail:
      'A method bound to this road reads the new material through Pauli, runs a model on Triton, and posts its observations back through ingest. The processing ledger records the run.',
  },
  {
    id: 'grant',
    title: 'Grant',
    layer: 'pauli',
    cmd: 'phyos-policy grant · approve',
    detail: 'A maker proposes an export grant for a lab, purpose {purpose}, with an expiry. A second person must approve it. Approving your own is refused.',
    refused:
      'The lab now asks to take the same road for training. Holdout rule: a scope taken for evaluation can never be exported for training. No grant is issued.',
  },
  {
    id: 'extract',
    title: 'Extract',
    layer: 'syscalls',
    cmd: 'POST /v1/customers/{id}/extracts',
    detail: 'The lab asks with its licence key. Pauli decides, records the decision with its five pins, commits, and only then mints links that expire with the lease.',
    refused: 'No grant covers this request: 403 unauthorized. The refusal is recorded exactly like a permit, with its decision id.',
  },
  {
    id: 'verify',
    title: 'Verify',
    layer: 'apps',
    cmd: 'verify-extract.py',
    detail: 'The lab re-hashes every file offline. One flipped byte fails the check. Months later, any figure walks back to these exact bytes.',
    refused: 'No links were minted, so there is nothing to download. The attempt stays in Pauli’s records for the auditor.',
  },
]

/** The pins written on every authorization record. */
export const pinLabels = ['watermark', 'config_version', 'scope_graph_version', 'policy_version', 'material_position'] as const

/** Named points the packet travels between in the stack. Positions live in the scene layout. */
export type ArchWaypoint = 'cam' | 'meter' | 'rogue' | 'photon' | 'boson' | 'base' | 'store' | 'gluon' | 'pauli' | 'readPort' | 'extractPort' | 'lab' | 'dash' | 'wall'

export type ArchScenarioId =
  | 'no-permission'
  | 'self-approval'
  | 'pauli-down'
  | 'side-door'
  | 'forged-device'
  | 'tampered-file'
  | 'edited-history'
  | 'camera-dark'
  | 'revoked'

export interface ArchBeat {
  layer: ArchLayerId
  /** Packet path for this beat. One point holds the packet still. */
  path: ArchWaypoint[]
  tone: 'cyan' | 'white' | 'ok' | 'amber' | 'red'
  text: string
}

export interface ArchScenario {
  id: ArchScenarioId
  /** Short button label. */
  label: string
  question: string
  beats: ArchBeat[]
  /** What the audience should take away. */
  outcome: string
  /** 'blocked': phyOS refused or caught it. 'handled': it kept working honestly. */
  kind: 'blocked' | 'handled'
}

/**
 * "What if" drills: what phyOS does when something goes wrong.
 * Each one follows a rule in the phyOS field guide. The checks shown with each
 * drill are computed live (real SHA-256 and Ed25519), on simulated data.
 */
export const archScenarios: ArchScenario[] = [
  {
    id: 'no-permission',
    label: 'No permission',
    question: 'What if a lab asks for data it was never granted?',
    kind: 'blocked',
    beats: [
      { layer: 'syscalls', path: ['lab', 'extractPort'], tone: 'cyan', text: 'A lab asks for footage of a road. Its licence key is valid, so phyOS knows who it is. It holds no grant.' },
      { layer: 'pauli', path: ['extractPort', 'pauli'], tone: 'amber', text: 'Pauli looks for a grant that covers export, for this purpose, on this road. There is none. Deny by default.' },
      { layer: 'pauli', path: ['pauli', 'extractPort', 'lab'], tone: 'red', text: '403 unauthorized. The refusal is written to Pauli’s ledger with its decision id, exactly like a permit. No link is minted.' },
    ],
    outcome: 'Nothing leaves phyOS, and the attempt is on the record.',
  },
  {
    id: 'self-approval',
    label: 'Self-approval',
    question: 'What if someone approves their own request?',
    kind: 'blocked',
    beats: [
      { layer: 'pauli', path: ['dash', 'pauli'], tone: 'cyan', text: 'A data steward proposes an export grant for a lab.' },
      { layer: 'pauli', path: ['pauli'], tone: 'amber', text: 'The same person then tries to approve it.' },
      { layer: 'pauli', path: ['pauli', 'dash'], tone: 'red', text: 'Refused, by the code and by the engine. A grant needs two different people, and every grant expires.' },
    ],
    outcome: 'The grant stays proposed. No export is possible.',
  },
  {
    id: 'pauli-down',
    label: 'Permissions down',
    question: 'What if the permission service itself is down?',
    kind: 'blocked',
    beats: [
      { layer: 'syscalls', path: ['lab', 'extractPort', 'pauli'], tone: 'cyan', text: 'A lab with a valid grant asks for its extract. Pauli’s database is unreachable.' },
      { layer: 'pauli', path: ['pauli'], tone: 'amber', text: 'Pauli cannot write a record, so it does not decide. Every path through it stops: reads, exports, the scheduler’s work.' },
      { layer: 'pauli', path: ['pauli', 'extractPort', 'lab'], tone: 'red', text: '503: no record and no link. A stop never passes through the monitor, so halting a machine still works while it is down.' },
    ],
    outcome: 'It fails closed. Nothing leaves without a recorded decision.',
  },
  {
    id: 'side-door',
    label: 'Side door',
    question: 'What if an app tries to go around the front door?',
    kind: 'blocked',
    beats: [
      { layer: 'apps', path: ['dash', 'wall'], tone: 'amber', text: 'A dashboard tries to read the log directly, around the system calls.' },
      { layer: 'syscalls', path: ['wall'], tone: 'red', text: 'There is no such path. The surface holds no credential for the log, and code that reaches past it fails the build.' },
      { layer: 'syscalls', path: ['dash', 'readPort', 'pauli', 'base'], tone: 'cyan', text: 'The only way in is a system call that Pauli decides. That includes Cognecto’s own apps.' },
    ],
    outcome: 'One door in, for everyone. No private path.',
  },
  {
    id: 'forged-device',
    label: 'Fake device',
    question: 'What if a fake device sends data?',
    kind: 'blocked',
    beats: [
      { layer: 'world', path: ['rogue', 'base'], tone: 'amber', text: 'A device that was never enrolled posts a signed batch claiming to be camera 07.' },
      { layer: 'base', path: ['base'], tone: 'red', text: 'Ingest checks the signature against the public key enrolled for camera 07. It does not match.' },
      { layer: 'base', path: ['base', 'rogue'], tone: 'red', text: 'Rejected before the log. The log head does not move, so nothing downstream ever sees it.' },
    ],
    outcome: 'Only enrolled devices can write. Enrolling one is itself a grant.',
  },
  {
    id: 'tampered-file',
    label: 'Tampered file',
    question: 'What if a file is altered after it is released?',
    kind: 'blocked',
    beats: [
      { layer: 'apps', path: ['store', 'lab'], tone: 'ok', text: 'A lab downloads a permitted extract: a video segment and its observations.' },
      { layer: 'apps', path: ['lab'], tone: 'amber', text: 'One byte of the segment changes, by accident or on purpose.' },
      { layer: 'apps', path: ['lab'], tone: 'red', text: 'verify-extract.py re-hashes every file offline and exits 3, naming the file. The manifest digest sits on Pauli’s record, so the manifest cannot be swapped either.' },
    ],
    outcome: 'Caught offline, with no phyOS code and no trust in the sender.',
  },
  {
    id: 'edited-history',
    label: 'Edited history',
    question: 'What if someone edits an old record?',
    kind: 'blocked',
    beats: [
      { layer: 'pauli', path: ['dash', 'pauli'], tone: 'amber', text: 'An insider changes an old authorization record to hide who an export went to.' },
      { layer: 'pauli', path: ['pauli'], tone: 'red', text: 'verify-ledger recomputes every hash in the chain and exits 3, naming the record that disagrees.' },
      { layer: 'base', path: ['pauli', 'base'], tone: 'cyan', text: 'There is no edit and no delete. A correction is a new entry that cites the old one.' },
    ],
    outcome: 'History cannot be rewritten quietly.',
  },
  {
    id: 'camera-dark',
    label: 'Camera goes dark',
    question: 'What if a camera stops sending?',
    kind: 'handled',
    beats: [
      { layer: 'world', path: ['cam'], tone: 'amber', text: 'Camera 07 owes a continuous stream. For 18 minutes of the hour, nothing arrives.' },
      { layer: 'base', path: ['cam', 'photon', 'base'], tone: 'cyan', text: 'Coverage compares what was owed with what was reported. Dark is recorded as dark, not as quiet.' },
      { layer: 'apps', path: ['base', 'pauli', 'readPort', 'dash'], tone: 'ok', text: 'Every figure carries its coverage. Never a bare number for time nobody was watching.' },
    ],
    outcome: 'Silence is a fact. Nobody can claim work was seen when it was not.',
  },
  {
    id: 'revoked',
    label: 'Revoked mid-run',
    question: 'What if permission is revoked while the AI is working?',
    kind: 'handled',
    beats: [
      { layer: 'gluon', path: ['base', 'pauli', 'gluon'], tone: 'cyan', text: 'The scheduler is processing a road under its read grant.' },
      { layer: 'pauli', path: ['gluon'], tone: 'amber', text: 'A person revokes the grant.' },
      { layer: 'gluon', path: ['gluon', 'pauli'], tone: 'red', text: 'Revocation halts starting, not finishing. The current batch completes; the next read is refused and recorded.' },
    ],
    outcome: 'A clean stop: no half-written results, no work after the revocation.',
  },
]

export const archScenario = (id: ArchScenarioId) => archScenarios.find((s) => s.id === id)!
