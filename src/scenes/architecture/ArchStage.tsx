import { Trail } from '@react-three/drei'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { archApps, archDevices, archDomains, archLayers, archScenario, archSteps, archSyscalls, type ArchBeat, type ArchLayerId } from '../../config/architecture'
import { theme } from '../../config/theme'
import { useApp, type SceneId } from '../../core/store'
import { HoloGrid } from '../../holo/HoloGrid'
import { HoloRing } from '../../holo/HoloRing'
import { HoloText } from '../../holo/HoloText'
import { useHoloLine, useHoloMesh } from '../../holo/hooks'
import { holoPointsMaterial, setHoloColor } from '../../holo/materials'
import { announceArch, archPhaseSeconds, stepIndex, useArch } from './archStore'
import {
  BOSON,
  LAB_INDEX,
  LAYER_R,
  LAYER_Y,
  PHOTON,
  ROGUE,
  STORE,
  WALL,
  along,
  appPos,
  captionX,
  devicePos,
  drillPose,
  flowState,
  flows,
  packetPose,
  syscallPos,
  waypoint,
  type Flow,
} from './layout'

function setCursor(on: boolean) {
  document.body.style.cursor = on ? 'pointer' : ''
}

/** Current beat of a running "What if" drill, if any. */
export function currentBeat(): ArchBeat | null {
  const d = useArch.getState().drill
  if (!d) return null
  const sc = archScenario(d.id)
  return sc.beats[d.done ? sc.beats.length - 1 : d.beat]
}

/** Layer in focus: the drill's, then a pinned one, then the walkthrough's. */
export function focusLayer(): ArchLayerId {
  const s = useArch.getState()
  return currentBeat()?.layer ?? s.pinned ?? archSteps[stepIndex(s.phase)].layer
}

/** Alarm colour for a layer while a drill beat on it is amber or red. */
function alarmFor(id: ArchLayerId): string | null {
  const b = currentBeat()
  if (!b || b.layer !== id) return null
  return b.tone === 'red' ? theme.alert.red : b.tone === 'amber' ? theme.alert.amber : null
}

const drillIs = (id: string, fromBeat = 0) => {
  const d = useArch.getState().drill
  return !!d && d.id === id && (d.done || d.beat >= fromBeat)
}

const refusedNow = () => {
  const s = useArch.getState()
  if (s.drill) return false
  return s.grant?.status === 'refused' || s.grant?.status === 'rejected' || s.record?.outcome === 'unauthorized'
}

/** Brightness multiplier for a layer: focused layers glow, the rest sit back. */
const toneFor = (id: ArchLayerId) => (focusLayer() === id ? 1.9 : 1)

const pinHandlers = (id: ArchLayerId) => ({
  onClick: (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    const s = useArch.getState()
    s.pin(s.pinned === id ? null : id)
  },
  onPointerOver: (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    setCursor(true)
  },
  onPointerOut: () => setCursor(false),
})

export function ArchStage() {
  useFrame((_, dt) => {
    if (useApp.getState().pendingScene) return
    useArch.getState().tick(Math.min(dt, 0.1))
  })

  useEffect(() => {
    announceArch()
    return () => setCursor(false)
  }, [])

  return (
    <>
      <HoloGrid y={-0.02} />
      <Spine />
      <Labels />
      <World />
      <Adapters />
      <BaseLayer />
      <ObjectStore />
      <Gluon />
      <Pauli />
      <Syscalls />
      <Hadron />
      <Apps />
      <Flows />
      <Rogue />
      <Barrier />
      <Packet />
    </>
  )
}

/** Hexagonal plate with an outline, used for the layers inside phyOS. */
function Plate({ id, radius, thickness = 0.16, sides = 6 }: { id: ArchLayerId; radius: number; thickness?: number; sides?: number }) {
  const plate = useHoloMesh({ color: theme.brand.primaryFrom, intensity: 0.8, opacity: 0.22, rim: 0.5, scan: 0.5 })
  const edge = useHoloLine({ color: theme.holo.cyan, intensity: 1.4, opacity: 0.9 })
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.CylinderGeometry(radius, radius, thickness, sides)), [radius, thickness, sides])
  useFrame(({ clock }) => {
    const k = toneFor(id)
    const alarm = alarmFor(id)
    if (alarm) {
      setHoloColor(edge, alarm, 2.4 + Math.sin(clock.elapsedTime * 8) * 0.6)
      setHoloColor(plate, alarm, 0.7)
      return
    }
    setHoloColor(edge, theme.holo.cyan, 1.1 * k)
    setHoloColor(plate, theme.brand.primaryFrom, 0.6 * k)
  })
  return (
    <group position-y={LAYER_Y[id]} {...pinHandlers(id)}>
      <mesh material={plate} rotation-y={Math.PI / sides}>
        <cylinderGeometry args={[radius, radius, thickness, sides]} />
      </mesh>
      <lineSegments geometry={edges} material={edge} rotation-y={Math.PI / sides} />
    </group>
  )
}

/** Central light column: the one path through the stack. */
function Spine() {
  const geometry = useMemo(() => {
    const pts: number[] = []
    const top = LAYER_Y.apps - 0.4
    const n = 60
    for (let i = 0; i < n; i += 2) pts.push(0, (i / n) * top, 0, 0, ((i + 1) / n) * top, 0)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return g
  }, [])
  const mat = useHoloLine({ color: theme.holo.blue, intensity: 1.4, opacity: 0.6 })
  return <lineSegments geometry={geometry} material={mat} />
}

/** Captions for every layer except the ones that name themselves on the floor or on cards. */
function Labels() {
  const ids: ArchLayerId[] = ['hadron', 'syscalls', 'pauli', 'gluon', 'base']
  return (
    <group>
      {ids.map((id) => (
        <LayerCaption key={id} id={id} />
      ))}
      <InsideBracket />
    </group>
  )
}

function LayerCaption({ id }: { id: ArchLayerId }) {
  const layer = archLayers.find((l) => l.id === id)!
  const ref = useRef<THREE.Group>(null)
  useFrame(() => {
    const on = focusLayer() === id
    if (ref.current) ref.current.scale.setScalar(THREE.MathUtils.lerp(ref.current.scale.x, on ? 1.15 : 1, 0.15))
  })
  return (
    <group ref={ref} position={[captionX(id), LAYER_Y[id], 0]} {...pinHandlers(id)}>
      <HoloText position={[0, 0.16, 0]} anchorX="left" fontSize={0.34} variant="hudBold" glow={1.7}>
        {layer.inside ? `${layer.tag} · ${layer.name.toUpperCase()}` : layer.name.toUpperCase()}
      </HoloText>
      <HoloText position={[0, -0.18, 0]} anchorX="left" fontSize={0.16} variant="mono" color={theme.holo.cyan} glow={1.6}>
        {layer.question}
      </HoloText>
    </group>
  )
}

/** Bracket on the left marking the four layers that are phyOS. */
function InsideBracket() {
  const x = -5.0
  const y0 = LAYER_Y.base - 0.4
  const y1 = LAYER_Y.syscalls + 0.4
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([x + 0.3, y0, 0, x, y0, 0, x, y0, 0, x, y1, 0, x, y1, 0, x + 0.3, y1, 0], 3))
    return g
  }, [y0, y1])
  const mat = useHoloLine({ color: theme.holo.cyan, intensity: 1.6, opacity: 0.9 })
  return (
    <group>
      <lineSegments geometry={geometry} material={mat} />
      <group position={[x - 0.42, (y0 + y1) / 2, 0]} rotation-z={Math.PI / 2}>
        <HoloText fontSize={0.5} variant="hudBold" glow={2}>
          phyOS
        </HoloText>
        <HoloText position={[0, -0.4, 0]} fontSize={0.15} variant="mono" color={theme.holo.dim} glow={2.2}>
          four layers · one surface · one door
        </HoloText>
      </group>
    </group>
  )
}

function World() {
  const id: ArchLayerId = 'world'
  const body = useHoloMesh({ color: theme.holo.blue, intensity: 1.2, opacity: 0.5, rim: 0.8 })
  const camBody = useHoloMesh({ color: theme.holo.cyan, intensity: 1.4, opacity: 0.6, rim: 0.8 })
  useFrame(({ clock }) => {
    const k = toneFor(id)
    setHoloColor(body, theme.holo.blue, 1.1 * k)
    if (drillIs('camera-dark')) {
      setHoloColor(camBody, theme.alert.amber, 0.35 + (Math.sin(clock.elapsedTime * 3) > 0.6 ? 0.5 : 0))
      return
    }
    const capturing = !useArch.getState().drill && ['enrol', 'capture'].includes(useArch.getState().phase)
    setHoloColor(camBody, theme.holo.cyan, capturing ? 2.6 + Math.sin(clock.elapsedTime * 8) * 0.5 : 1.2 * k)
  })
  return (
    <group {...pinHandlers(id)}>
      <HoloRing radius={LAYER_R.world} color={theme.holo.dim} intensity={1.2} opacity={0.5} />
      <HoloText position={[0, 0.03, LAYER_R.world + 0.6]} rotation-x={-Math.PI / 2} fontSize={0.34} variant="hudBold" glow={1.6}>
        THE WORLD
      </HoloText>
      {archDevices.map((name, k) => {
        const p = devicePos(k)
        return (
          <group key={name} position={p}>
            <Device kind={name} material={k === 0 ? camBody : body} />
            {/* Devices at the back sit behind the base plate; their names would collide with it. */}
            {p.z > -3 && (
              <HoloText position={[0, 1.15, 0]} fontSize={0.2} variant="mono" color={theme.holo.ice} glow={1.4} billboard>
                {name}
              </HoloText>
            )}
          </group>
        )
      })}
    </group>
  )
}

function Device({ kind, material }: { kind: (typeof archDevices)[number]; material: THREE.Material }) {
  switch (kind) {
    case 'Camera':
      return (
        <group>
          <mesh position-y={0.4} material={material}>
            <cylinderGeometry args={[0.04, 0.06, 0.8, 8]} />
          </mesh>
          <mesh position={[0, 0.85, 0.08]} material={material}>
            <boxGeometry args={[0.34, 0.2, 0.3]} />
          </mesh>
        </group>
      )
    case 'Meter':
      return (
        <mesh position-y={0.3} material={material}>
          <cylinderGeometry args={[0.26, 0.26, 0.6, 16]} />
        </mesh>
      )
    case 'GNSS':
      return (
        <group>
          <mesh position-y={0.3} material={material}>
            <cylinderGeometry args={[0.03, 0.03, 0.6, 6]} />
          </mesh>
          <mesh position-y={0.68} rotation-x={Math.PI} material={material}>
            <coneGeometry args={[0.24, 0.16, 16, 1, true]} />
          </mesh>
        </group>
      )
    case 'Phone':
      return (
        <mesh position-y={0.35} material={material}>
          <boxGeometry args={[0.24, 0.46, 0.04]} />
        </mesh>
      )
    case 'Machine':
      return (
        <group>
          <mesh position-y={0.2} material={material}>
            <boxGeometry args={[0.7, 0.3, 0.4]} />
          </mesh>
          <mesh position={[0.1, 0.48, 0]} material={material}>
            <boxGeometry args={[0.3, 0.26, 0.34]} />
          </mesh>
        </group>
      )
    case 'Inspector':
      return (
        <group>
          <mesh position-y={0.32} material={material}>
            <capsuleGeometry args={[0.1, 0.36, 4, 8]} />
          </mesh>
          <mesh position-y={0.72} material={material}>
            <sphereGeometry args={[0.1, 12, 12]} />
          </mesh>
        </group>
      )
  }
}

/** Custody boundary ring with the two adapters on it. */
function Adapters() {
  const id: ArchLayerId = 'adapters'
  const photon = useHoloMesh({ color: theme.holo.cyan, intensity: 1.6, opacity: 0.6, rim: 1 })
  const boson = useHoloMesh({ color: theme.holo.dim, intensity: 1, opacity: 0.5, rim: 1 })
  const edge = useHoloLine({ color: theme.holo.cyan, intensity: 1.6 })
  const box = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(0.7, 0.42, 0.7)), [])
  const drop = useHoloLine({ color: theme.holo.dim, intensity: 1, opacity: 0.5 })
  const drops = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const a = devicePos(0)
    const b = devicePos(1)
    g.setAttribute('position', new THREE.Float32BufferAttribute([a.x, 1.1, a.z, PHOTON.x, PHOTON.y - 0.2, PHOTON.z, b.x, 0.7, b.z, BOSON.x, BOSON.y - 0.2, BOSON.z], 3))
    return g
  }, [])
  useFrame(({ clock }) => {
    const phase = useArch.getState().phase
    const busy = phase === 'capture' || phase === 'seal'
    const k = toneFor(id)
    setHoloColor(photon, theme.holo.cyan, busy ? 3 + Math.sin(clock.elapsedTime * 10) * 0.6 : 1.4 * k)
    setHoloColor(edge, theme.holo.cyan, 1.4 * k)
  })
  return (
    <group {...pinHandlers(id)}>
      <group position-y={LAYER_Y.adapters}>
        <HoloRing radius={LAYER_R.adapters} color={theme.holo.cyan} intensity={1.3} opacity={0.7} dash={0.45} dashCount={140} />
      </group>
      <lineSegments geometry={drops} material={drop} />
      <group position={PHOTON}>
        <mesh material={photon}>
          <boxGeometry args={[0.7, 0.42, 0.7]} />
        </mesh>
        <lineSegments geometry={box} material={edge} />
        <HoloText position={[0, 0.62, 0]} fontSize={0.24} variant="hudBold" glow={1.8} billboard>
          PHOTON · sees
        </HoloText>
      </group>
      <group position={BOSON}>
        <mesh material={boson}>
          <boxGeometry args={[0.7, 0.42, 0.7]} />
        </mesh>
        <lineSegments geometry={box} material={edge} />
        <HoloText position={[0, 0.62, 0]} fontSize={0.24} variant="hudBold" glow={1.4} billboard>
          BOSON · hears
        </HoloText>
      </group>
      <HoloText position={[0, LAYER_Y.adapters + 0.3, LAYER_R.adapters]} fontSize={0.26} variant="hudBold" glow={1.7}>
        ADAPTERS · CUSTODY BOUNDARY
      </HoloText>
    </group>
  )
}

const LOG_SLOTS = 18

/** Base layer: the hash-chained log circles the ingest door. */
function BaseLayer() {
  const id: ArchLayerId = 'base'
  const logPosition = useArch((s) => s.logPosition)
  const door = useHoloMesh({ color: theme.holo.cyan, intensity: 2, opacity: 0.8, rim: 1.2 })
  const doorRef = useRef<THREE.Mesh>(null)
  const ring = useRef<THREE.Group>(null)
  useFrame(({ clock }, dt) => {
    const phase = useArch.getState().phase
    const busy = phase === 'admit' || phase === 'process'
    setHoloColor(door, theme.holo.cyan, busy ? 3.2 + Math.sin(clock.elapsedTime * 9) * 0.6 : 1.6)
    if (doorRef.current) doorRef.current.rotation.y += dt * (busy ? 2.4 : 0.6)
    if (ring.current) ring.current.rotation.y += dt * 0.05
  })
  return (
    <group>
      <Plate id={id} radius={LAYER_R.base} thickness={0.22} />
      <group position-y={LAYER_Y.base + 0.11}>
        <mesh ref={doorRef} position-y={0.3} material={door}>
          <octahedronGeometry args={[0.32, 0]} />
        </mesh>
        <HoloText position={[0, 0.95, 0]} fontSize={0.17} variant="mono" color={theme.holo.ice} glow={1.6} billboard>
          INGEST · the one door
        </HoloText>
        <group ref={ring}>
          {Array.from({ length: LOG_SLOTS }, (_, k) => (
            <LogBlock key={k} k={k} seq={logPosition - (LOG_SLOTS - 1 - k)} newest={k === LOG_SLOTS - 1} />
          ))}
        </group>
        <HoloRing radius={LAYER_R.base - 0.75} color={theme.holo.cyan} intensity={1.2} opacity={0.5} dash={0.3} dashCount={90} />
      </group>
    </group>
  )
}

function LogBlock({ k, seq, newest }: { k: number; seq: number; newest: boolean }) {
  const a = (k / LOG_SLOTS) * Math.PI * 2
  const r = LAYER_R.base - 1.25
  const mat = useHoloMesh({ color: theme.holo.blue, intensity: 1.4, opacity: 0.55, rim: 1 })
  const ref = useRef<THREE.Mesh>(null)
  // The newest block grows in each time the log head moves.
  useEffect(() => {
    if (newest && ref.current) ref.current.scale.setScalar(0.01)
  }, [seq, newest])
  useFrame(() => {
    setHoloColor(mat, newest ? theme.holo.white : theme.holo.blue, newest ? 2.6 : 1.3)
    if (ref.current) ref.current.scale.setScalar(THREE.MathUtils.lerp(ref.current.scale.x, 1, 0.08))
  })
  return (
    <mesh ref={ref} position={[Math.cos(a) * r, 0.14, Math.sin(a) * r]} rotation-y={-a} material={mat}>
      <boxGeometry args={[0.32, 0.24, 0.32]} />
    </mesh>
  )
}

/** Content-addressed object store beside the base layer. */
function ObjectStore() {
  const id: ArchLayerId = 'base'
  const body = useHoloMesh({ color: theme.holo.blue, intensity: 1.2, opacity: 0.45, rim: 1 })
  const ring = useHoloLine({ color: theme.holo.cyan, intensity: 1.6 })
  const discs = useMemo(() => new THREE.EdgesGeometry(new THREE.CylinderGeometry(0.8, 0.8, 1.4, 24, 3)), [])
  useFrame(({ clock }) => {
    const phase = useArch.getState().phase
    const hot = phase === 'seal' || (phase === 'extract' && !refusedNow())
    setHoloColor(body, theme.holo.blue, hot ? 2.4 + Math.sin(clock.elapsedTime * 8) * 0.4 : 1.1)
  })
  return (
    <group position={STORE} {...pinHandlers(id)}>
      <mesh material={body}>
        <cylinderGeometry args={[0.8, 0.8, 1.4, 24]} />
      </mesh>
      <lineSegments geometry={discs} material={ring} />
      <HoloText position={[0, 1.45, 0]} fontSize={0.22} variant="hudBold" glow={1.6} billboard>
        OBJECT STORE
      </HoloText>
      <HoloText position={[0, 1.15, 0]} fontSize={0.14} variant="mono" color={theme.holo.dim} glow={2.2} billboard>
        key = sha256 of the bytes
      </HoloText>
    </group>
  )
}

/** Gluon: the scheduler, with method slots that light as work runs. */
function Gluon() {
  const id: ArchLayerId = 'gluon'
  const rotor = useRef<THREE.Group>(null)
  const slots = [
    useHoloMesh({ color: theme.holo.dim, intensity: 1, opacity: 0.8, scan: 0 }),
    useHoloMesh({ color: theme.holo.dim, intensity: 1, opacity: 0.8, scan: 0 }),
    useHoloMesh({ color: theme.holo.dim, intensity: 1, opacity: 0.8, scan: 0 }),
    useHoloMesh({ color: theme.holo.dim, intensity: 1, opacity: 0.8, scan: 0 }),
  ]
  useFrame(({ clock }, dt) => {
    const { phase, t } = useArch.getState()
    const running = phase === 'process' && t / archPhaseSeconds.process > 0.35
    if (rotor.current) rotor.current.rotation.y += dt * (running ? 1.4 : 0.25)
    slots.forEach((m, k) => {
      const on = running ? k === 1 : Math.sin(clock.elapsedTime * (1.3 + k * 0.4) + k * 2) > 0.6
      setHoloColor(m, on ? theme.holo.cyan : theme.holo.dim, on ? (running ? 4 : 1.8) : 0.8)
    })
  })
  const names = ['detector', 'pass_count@1', 'segmenter', 'tracker']
  return (
    <group>
      <Plate id={id} radius={LAYER_R.gluon} />
      <group position-y={LAYER_Y.gluon + 0.1} ref={rotor}>
        {slots.map((m, k) => {
          const a = (k / slots.length) * Math.PI * 2 + Math.PI / 4
          const r = LAYER_R.gluon - 1.1
          return (
            <group key={k} position={[Math.cos(a) * r, 0.14, Math.sin(a) * r]} rotation-y={-a}>
              <mesh material={m}>
                <boxGeometry args={[0.85, 0.12, 0.42]} />
              </mesh>
              <HoloText position={[0, 0.42, 0]} fontSize={0.15} variant="mono" color={theme.holo.ice} glow={1.2} billboard>
                {names[k]}
              </HoloText>
            </group>
          )
        })}
      </group>
    </group>
  )
}

/** Pauli: the reference monitor, a gate ring every request passes through. */
function Pauli() {
  const id: ArchLayerId = 'pauli'
  const gate = useHoloMesh({ color: theme.holo.white, intensity: 2, opacity: 0.7, rim: 1.4 })
  const gateRef = useRef<THREE.Mesh>(null)
  const ringMat = useHoloMesh({ color: theme.holo.cyan, intensity: 2, opacity: 0.9, rim: 0.3, scan: 0 })
  const disc = useHoloMesh({ color: theme.brand.primaryTo, intensity: 0.8, opacity: 0.18, rim: 0, scan: 0.4 })
  const records = useArch((s) => s.entries.length)
  useFrame(({ clock }, dt) => {
    const { phase, t, record, drill } = useArch.getState()
    const u = t / archPhaseSeconds[phase]
    const k = toneFor(id)
    let color: string = theme.holo.cyan
    let i = 1.6 * k
    const alarm = alarmFor(id)
    if (drillIs('pauli-down', 1)) {
      color = theme.holo.dim
      i = 0.5 + (Math.sin(clock.elapsedTime * 2.5) > 0.7 ? 0.6 : 0)
    } else if (alarm) {
      color = alarm
      i = 2.6 + Math.sin(clock.elapsedTime * 8) * 0.6
    } else if (drill) {
      // Walkthrough colours wait while a drill runs.
    } else if (phase === 'approve') {
      color = theme.alert.amber
      i = 2.6 + Math.sin(clock.elapsedTime * 6)
    } else if (phase === 'grant' && refusedNow()) {
      color = theme.alert.red
      i = 2.8
    } else if (phase === 'extract' && u > 0.42 && record) {
      color = record.outcome === 'permit' ? theme.ok : theme.alert.red
      i = 3
    } else if (phase === 'process' && u < 0.4) {
      color = theme.ok
      i = 2.6
    }
    setHoloColor(ringMat, color, i)
    setHoloColor(gate, color === theme.holo.cyan ? theme.holo.white : color, i * 0.9)
    if (gateRef.current) gateRef.current.rotation.y += dt * 0.8
  })
  return (
    <group position-y={LAYER_Y.pauli} {...pinHandlers(id)}>
      <mesh rotation-x={-Math.PI / 2} material={disc}>
        <circleGeometry args={[LAYER_R.pauli, 64]} />
      </mesh>
      <mesh rotation-x={Math.PI / 2} material={ringMat}>
        <torusGeometry args={[LAYER_R.pauli, 0.05, 8, 160]} />
      </mesh>
      <mesh rotation-x={Math.PI / 2} position-y={0.22} material={ringMat}>
        <torusGeometry args={[LAYER_R.pauli - 0.25, 0.02, 6, 160]} />
      </mesh>
      <mesh ref={gateRef} position-y={0.3} material={gate}>
        <octahedronGeometry args={[0.42, 0]} />
      </mesh>
      <HoloText position={[0, 1.0, 0]} fontSize={0.17} variant="mono" color={theme.holo.ice} glow={1.6} billboard>
        {`DECIDE · RECORD · ${records} ${records === 1 ? 'record' : 'records'}`}
      </HoloText>
    </group>
  )
}

/** System calls: seven ports on the front arc. Built ones are lit. */
function Syscalls() {
  const id: ArchLayerId = 'syscalls'
  return (
    <group>
      <Plate id={id} radius={LAYER_R.syscalls} thickness={0.12} />
      {archSyscalls.map((c, k) => (
        <Port key={c.name} k={k} name={c.name} built={c.built} />
      ))}
    </group>
  )
}

function Port({ k, name, built }: { k: number; name: string; built: boolean }) {
  const p = syscallPos(k)
  const mat = useHoloMesh({ color: built ? theme.holo.cyan : theme.holo.dim, intensity: built ? 1.8 : 0.9, opacity: built ? 0.8 : 0.45, rim: 1 })
  useFrame(({ clock }) => {
    if (!built) return
    const { phase } = useArch.getState()
    const hot = (name === 'extract' && phase === 'extract') || (name === 'read' && phase === 'process')
    setHoloColor(mat, theme.holo.cyan, hot ? 3.4 + Math.sin(clock.elapsedTime * 10) * 0.5 : 1.8)
  })
  return (
    <group position={p}>
      <mesh position-y={0.32} material={mat}>
        <cylinderGeometry args={[0.13, 0.13, 0.5, 12]} />
      </mesh>
      <HoloText position={[0, 0.85, 0]} fontSize={0.17} variant="mono" color={built ? theme.holo.ice : theme.holo.dim} glow={built ? 1.6 : 2} billboard>
        {name}
      </HoloText>
    </group>
  )
}

/** Hadron: the domain vocabularies. Each word opens its vertical. */
function Hadron() {
  const id: ArchLayerId = 'hadron'
  return (
    <group position-y={LAYER_Y.hadron}>
      <group {...pinHandlers(id)}>
        <HoloRing radius={LAYER_R.hadron} color={theme.holo.blue} intensity={1.5} opacity={0.8} />
        <HoloRing radius={LAYER_R.hadron + 0.25} color={theme.holo.dim} intensity={1.2} opacity={0.6} dash={0.35} dashCount={100} />
      </group>
      <group>
        {archDomains.map((d, k) => {
          // Front arc only, so no word sits behind another.
          const a = THREE.MathUtils.degToRad(160 - (k * 140) / (archDomains.length - 1))
          return <DomainWord key={d.id} id={d.id} label={d.label} position={[Math.cos(a) * LAYER_R.hadron, 0.25, Math.sin(a) * LAYER_R.hadron]} />
        })}
      </group>
    </group>
  )
}

function DomainWord({ id, label, position }: { id: SceneId; label: string; position: [number, number, number] }) {
  const dot = useHoloMesh({ color: theme.holo.cyan, intensity: 2.4, opacity: 1, rim: 0, scan: 0 })
  return (
    <group
      position={position}
      onClick={(e) => {
        e.stopPropagation()
        const app = useApp.getState()
        app.setAutoplay(false)
        app.goTo(id)
      }}
      onPointerOver={(e) => {
        e.stopPropagation()
        setCursor(true)
      }}
      onPointerOut={() => setCursor(false)}
    >
      <mesh position-y={-0.25} material={dot}>
        <sphereGeometry args={[0.07, 10, 10]} />
      </mesh>
      <HoloText position={[0, 0.1, 0]} fontSize={0.26} variant="hudBold" color={theme.holo.ice} glow={1.6} billboard>
        {label}
      </HoloText>
    </group>
  )
}

/** Applications: everything that asks. The lab is the one in the walkthrough. */
function Apps() {
  const id: ArchLayerId = 'apps'
  return (
    <group {...pinHandlers(id)}>
      {archApps.map((name, k) => (
        <AppCard key={name} k={k} name={name} lab={k === LAB_INDEX} />
      ))}
    </group>
  )
}

function AppCard({ k, name, lab }: { k: number; name: string; lab: boolean }) {
  const p = appPos(k, archApps.length)
  const card = useHoloMesh({ color: theme.holo.blue, intensity: 0.9, opacity: 0.35, rim: 0.2 })
  const frame = useHoloLine({ color: theme.holo.cyan, intensity: 1.4 })
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.PlaneGeometry(2, 0.8)), [])
  useFrame(({ clock }) => {
    const { phase, record, report } = useArch.getState()
    const k = toneFor('apps')
    let color: string = theme.holo.cyan
    let i = 1.2 * k
    if (useArch.getState().drill) {
      const b = currentBeat()
      if (lab && b?.path.includes('lab') && b.tone !== 'cyan') {
        color = b.tone === 'red' ? theme.alert.red : b.tone === 'amber' ? theme.alert.amber : theme.ok
        i = 2.6 + Math.sin(clock.elapsedTime * 6) * 0.3
      }
    } else if (lab && (phase === 'extract' || phase === 'verify')) {
      const bad = record?.outcome === 'unauthorized'
      color = bad ? theme.alert.red : phase === 'verify' && report ? theme.ok : theme.holo.cyan
      i = 2.6 + Math.sin(clock.elapsedTime * 6) * 0.3
    }
    setHoloColor(frame, color, i)
  })
  return (
    <group position={p} rotation-x={-0.25}>
      <mesh material={card}>
        <planeGeometry args={[2, 0.8]} />
      </mesh>
      <lineSegments geometry={edges} material={frame} />
      <HoloText position={[0, 0.08, 0.01]} fontSize={0.24} variant="hudBold" glow={1.6}>
        {name.toUpperCase()}
      </HoloText>
      <HoloText position={[0, -0.2, 0.01]} fontSize={0.13} variant="mono" color={theme.holo.dim} glow={2.2}>
        {lab ? 'licence key · purpose' : 'system calls only'}
      </HoloText>
    </group>
  )
}

function Packet() {
  const ref = useRef<THREE.Mesh>(null)
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(theme.holo.white).multiplyScalar(4), toneMapped: false }), [])
  const tones = useMemo(
    () => ({
      cyan: new THREE.Color(theme.holo.cyan).multiplyScalar(4),
      white: new THREE.Color(theme.holo.white).multiplyScalar(5),
      amber: new THREE.Color(theme.alert.amber).multiplyScalar(4),
      red: new THREE.Color(theme.alert.red).multiplyScalar(4),
      ok: new THREE.Color(theme.ok).multiplyScalar(4),
    }),
    [],
  )
  useFrame(({ clock }) => {
    const { phase, t, drill } = useArch.getState()
    const dur = archPhaseSeconds[phase]
    const u = Number.isFinite(dur) ? t / dur : 0
    const pose = drill ? drillPose(drill, clock.elapsedTime) : packetPose(phase, u, refusedNow(), clock.elapsedTime)
    const m = ref.current
    if (!m) return
    m.position.copy(pose.pos)
    m.visible = pose.visible
    mat.color.copy(tones[pose.tone])
  })
  return (
    <Trail width={1} length={6} decay={1.2} color={new THREE.Color(theme.holo.cyan).multiplyScalar(2.5)} attenuation={(w) => w * w}>
      <mesh ref={ref} material={mat}>
        <sphereGeometry args={[0.15, 20, 20]} />
      </mesh>
    </Trail>
  )
}

const FLOW_COLOR: Record<Flow['kind'], string> = {
  fact: theme.holo.cyan,
  work: theme.holo.blue,
  request: theme.holo.white,
  answer: theme.ok,
}
const PARTICLES = 12

/** Standing data flows: particles moving along every path through the stack. */
function Flows() {
  return (
    <group>
      {flows.map((f) => (
        <FlowStream key={f.id} flow={f} />
      ))}
    </group>
  )
}

function FlowStream({ flow }: { flow: Flow }) {
  const pts = useMemo(() => flow.points.map(waypoint), [flow])
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(PARTICLES * 3), 3))
    return g
  }, [])
  const dim = flow.id === 'iot'
  const mat = useMemo(() => holoPointsMaterial({ color: FLOW_COLOR[flow.kind], intensity: dim ? 1.2 : 2.2, size: 20, opacity: dim ? 0.45 : 0.9 }), [flow.kind, dim])
  const ref = useRef<THREE.Points>(null)
  useEffect(() => () => mat.dispose(), [mat])
  useFrame(({ clock }) => {
    const { stopAt, off } = flowState(flow, useArch.getState().drill)
    if (ref.current) ref.current.visible = !off
    if (off) return
    const attr = geometry.getAttribute('position') as THREE.BufferAttribute
    const speed = 0.11
    for (let i = 0; i < PARTICLES; i++) {
      let u = (i / PARTICLES + clock.elapsedTime * speed) % 1
      // Blocked: everything piles up at the barrier.
      if (stopAt !== null) u = Math.min(u, stopAt - 0.01)
      const p = along(pts, u, 0.5)
      attr.setXYZ(i, p.x, p.y, p.z)
    }
    attr.needsUpdate = true
    setHoloColor(mat, stopAt !== null ? theme.alert.red : FLOW_COLOR[flow.kind], stopAt !== null ? 3 : dim ? 1.2 : 2.2)
  })
  return <points ref={ref} geometry={geometry} material={mat} frustumCulled={false} />
}

/** An unenrolled device, only during the fake-device drill. */
function Rogue() {
  const group = useRef<THREE.Group>(null)
  const body = useHoloMesh({ color: theme.alert.red, intensity: 2, opacity: 0.6, rim: 1 })
  useFrame(() => {
    const on = drillIs('forged-device')
    if (group.current) {
      const s = THREE.MathUtils.lerp(group.current.scale.x, on ? 1 : 0.001, 0.15)
      group.current.scale.setScalar(s)
      group.current.visible = s > 0.01
    }
  })
  return (
    <group ref={group} position={ROGUE} scale={0.001}>
      <mesh position-y={0.4} material={body}>
        <cylinderGeometry args={[0.04, 0.06, 0.8, 8]} />
      </mesh>
      <mesh position={[0, 0.85, 0.08]} material={body}>
        <boxGeometry args={[0.34, 0.2, 0.3]} />
      </mesh>
      <HoloText position={[0, 1.35, 0]} fontSize={0.2} variant="mono" color={theme.alert.red} glow={1.8} billboard>
        UNENROLLED DEVICE
      </HoloText>
    </group>
  )
}

/** The wall a side-door attempt hits. */
function Barrier() {
  const ref = useRef<THREE.Group>(null)
  const mat = useHoloMesh({ color: theme.alert.red, intensity: 2.4, opacity: 0.5, rim: 1.2, scan: 0.2 })
  useFrame(({ clock }) => {
    const d = useArch.getState().drill
    const on = !!d && d.id === 'side-door' && !d.done && d.beat <= 1
    if (ref.current) {
      const s = THREE.MathUtils.lerp(ref.current.scale.x, on ? 1 : 0.001, 0.15)
      ref.current.scale.setScalar(s)
      ref.current.visible = s > 0.01
    }
    setHoloColor(mat, theme.alert.red, 2 + Math.sin(clock.elapsedTime * 9) * 0.8)
  })
  return (
    <group ref={ref} position={WALL} scale={0.001}>
      <mesh rotation-x={-Math.PI / 2} material={mat}>
        <circleGeometry args={[0.7, 6]} />
      </mesh>
      <HoloText position={[0, 0.55, 0]} fontSize={0.2} variant="mono" color={theme.alert.red} glow={1.8} billboard>
        NO SIDE DOOR
      </HoloText>
    </group>
  )
}
