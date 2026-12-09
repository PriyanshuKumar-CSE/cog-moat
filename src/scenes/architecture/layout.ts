import * as THREE from 'three'
import { archScenario, archSyscalls, type ArchLayerId, type ArchWaypoint } from '../../config/architecture'
import type { ArchPhase, Drill } from './archStore'
import { BEAT_S } from './archStore'

/** Spatial layout of the Architecture scene: an exploded stack, bottom to top. */

export const LAYER_Y: Record<ArchLayerId, number> = {
  world: 0,
  adapters: 1.5,
  base: 3.2,
  gluon: 5.0,
  pauli: 6.7,
  syscalls: 8.3,
  hadron: 9.9,
  apps: 11.5,
}

/** Radius of each plate. */
export const LAYER_R: Record<ArchLayerId, number> = {
  world: 6.2,
  adapters: 5.4,
  base: 4.3,
  gluon: 3.3,
  pauli: 3.7,
  syscalls: 3.4,
  hadron: 3.6,
  apps: 4.6,
}

/** Captions sit just right of each plate. */
export const captionX = (id: ArchLayerId) => LAYER_R[id] + 0.45

/** Device angles on the floor ring. The front centre stays clear for the floor captions. */
const DEVICE_DEG = [35, 145, 195, 245, 295, 345]
export const deviceAngle = (k: number) => THREE.MathUtils.degToRad(DEVICE_DEG[k])
export const devicePos = (k: number) => new THREE.Vector3(Math.cos(deviceAngle(k)) * LAYER_R.world, 0, Math.sin(deviceAngle(k)) * LAYER_R.world)

/** Camera (device 0) and meter (device 1) feed Photon and Boson. */
export const PHOTON = new THREE.Vector3(Math.cos(deviceAngle(0)) * LAYER_R.adapters, LAYER_Y.adapters, Math.sin(deviceAngle(0)) * LAYER_R.adapters)
export const BOSON = new THREE.Vector3(Math.cos(deviceAngle(1)) * LAYER_R.adapters, LAYER_Y.adapters, Math.sin(deviceAngle(1)) * LAYER_R.adapters)

/** Object store on the floor, right, outside the device ring. */
export const STORE = new THREE.Vector3(8.0, 0.7, 0.6)
export const center = (id: ArchLayerId, lift = 0) => new THREE.Vector3(0, LAYER_Y[id] + lift, 0)

/** Ports stand in one row along the front of the L3 plate, so no label hides another. */
export const PORT_SPACING = 0.95
export const syscallPos = (k: number) => new THREE.Vector3((k - (archSyscalls.length - 1) / 2) * PORT_SPACING, LAYER_Y.syscalls, 1.9)
const EXTRACT_PORT = archSyscalls.findIndex((c) => c.name === 'extract')

export const APP_SPACING = 2.3
export const appPos = (k: number, count: number) => new THREE.Vector3((k - (count - 1) / 2) * APP_SPACING, LAYER_Y.apps, 0.6)
export const LAB_INDEX = 4

const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2)
const clamp01 = (u: number) => Math.min(1, Math.max(0, u))

function bezier(a: THREE.Vector3, b: THREE.Vector3, lift: number, u: number) {
  const mid = a.clone().add(b).multiplyScalar(0.5)
  mid.y += lift
  const iu = 1 - u
  return a
    .clone()
    .multiplyScalar(iu * iu)
    .addScaledVector(mid, 2 * iu * u)
    .addScaledVector(b, u * u)
}

/** Walks a list of waypoints with gentle arcs between them. */
export function along(points: THREE.Vector3[], u: number, lift = 0.8) {
  const legs = points.length - 1
  const x = clamp01(u) * legs
  const i = Math.min(legs - 1, Math.floor(x))
  return bezier(points[i], points[i + 1], lift, ease(x - i))
}

export interface PacketPose {
  pos: THREE.Vector3
  visible: boolean
  tone: 'cyan' | 'white' | 'amber' | 'red' | 'ok'
}

/** Where the packet is for a phase at time u (0..1). */
export function packetPose(phase: ArchPhase, u: number, refused: boolean, time: number): PacketPose {
  const cam = devicePos(0).setY(0.9)
  const lab = appPos(LAB_INDEX, 5)
  const port = syscallPos(EXTRACT_PORT)
  switch (phase) {
    case 'enrol':
      return { pos: along([center('base', 0.4), cam], u, 2.5), visible: u > 0.05, tone: 'white' }
    case 'capture':
      return { pos: along([cam, PHOTON.clone().setY(PHOTON.y + 0.3)], u, 0.6), visible: true, tone: 'cyan' }
    case 'seal':
      return { pos: along([PHOTON.clone().setY(PHOTON.y + 0.3), STORE.clone().setY(STORE.y + 0.9)], u, 1.4), visible: true, tone: 'white' }
    case 'admit':
      return { pos: along([STORE.clone().setY(STORE.y + 0.9), center('base', 0.4)], u, 1.2), visible: true, tone: 'cyan' }
    case 'process':
      return { pos: along([center('base', 0.4), center('pauli', 0.3), center('gluon', 0.4), center('base', 0.4)], u, 0.5), visible: true, tone: 'cyan' }
    case 'grant':
      return { pos: along([center('base', 0.4), center('pauli', 0.3)], u, 0.4), visible: true, tone: refused ? 'red' : 'white' }
    case 'approve': {
      const p = center('pauli', 0.3).add(new THREE.Vector3(Math.cos(time * 1.4) * 0.9, Math.sin(time * 2) * 0.1, Math.sin(time * 1.4) * 0.9))
      return { pos: p, visible: true, tone: 'amber' }
    }
    case 'extract':
      if (refused) return { pos: along([lab, port, center('pauli', 0.3), port, lab], u, 0.5), visible: true, tone: u > 0.5 ? 'red' : 'cyan' }
      return { pos: along([lab, port, center('pauli', 0.3), STORE.clone().setY(STORE.y + 0.9), lab], u, 0.8), visible: true, tone: u > 0.5 ? 'ok' : 'cyan' }
    case 'verify':
      return { pos: lab.clone().setY(lab.y + 0.9 + Math.sin(time * 3) * 0.08), visible: !refused, tone: 'ok' }
  }
}

/** Where each named waypoint sits in the stack. */
export function waypoint(w: ArchWaypoint): THREE.Vector3 {
  switch (w) {
    case 'cam':
      return devicePos(0).setY(0.9)
    case 'meter':
      return devicePos(1).setY(0.6)
    case 'rogue':
      return ROGUE.clone().setY(0.7)
    case 'photon':
      return PHOTON.clone().setY(PHOTON.y + 0.3)
    case 'boson':
      return BOSON.clone().setY(BOSON.y + 0.3)
    case 'base':
      return center('base', 0.4)
    case 'store':
      return STORE.clone().setY(STORE.y + 0.9)
    case 'gluon':
      return center('gluon', 0.4)
    case 'pauli':
      return center('pauli', 0.3)
    case 'readPort':
      return syscallPos(archSyscalls.findIndex((c) => c.name === 'read')).setY(LAYER_Y.syscalls + 0.5)
    case 'extractPort':
      return syscallPos(EXTRACT_PORT).setY(LAYER_Y.syscalls + 0.5)
    case 'lab':
      return appPos(LAB_INDEX, 5)
    case 'dash':
      return appPos(0, 5)
    case 'wall':
      return WALL.clone()
  }
}

/** An unenrolled device, shown only in the fake-device drill. */
export const ROGUE = new THREE.Vector3(3.4, 0, 7.8)
/** Where the side-door attempt hits the surface. */
export const WALL = new THREE.Vector3(-2.6, LAYER_Y.syscalls + 0.25, 1.1)

/** Packet pose during a "What if" drill. */
export function drillPose(d: Drill, time: number): PacketPose {
  const sc = archScenario(d.id)
  const beat = sc.beats[d.done ? sc.beats.length - 1 : d.beat]
  const pts = beat.path.map(waypoint)
  const u = d.done ? 1 : Math.min(1, d.t / (BEAT_S * 0.8))
  const pos = pts.length === 1 ? pts[0].clone().add(new THREE.Vector3(0, Math.sin(time * 4) * 0.08, 0)) : along(pts, u, 0.6)
  const tone = beat.tone === 'red' ? 'red' : beat.tone === 'amber' ? 'amber' : beat.tone === 'ok' ? 'ok' : beat.tone === 'white' ? 'white' : 'cyan'
  return { pos, visible: true, tone }
}

export type FlowId = 'facts' | 'iot' | 'material' | 'work' | 'requests' | 'answers'

export interface Flow {
  id: FlowId
  kind: 'fact' | 'work' | 'request' | 'answer'
  points: ArchWaypoint[]
}

/** Standing data flows drawn as moving particles. */
export const flows: Flow[] = [
  { id: 'facts', kind: 'fact', points: ['cam', 'photon', 'base'] },
  { id: 'iot', kind: 'fact', points: ['meter', 'boson', 'base'] },
  { id: 'material', kind: 'fact', points: ['photon', 'store'] },
  { id: 'work', kind: 'work', points: ['base', 'pauli', 'gluon', 'base'] },
  { id: 'requests', kind: 'request', points: ['dash', 'readPort', 'pauli', 'base'] },
  { id: 'answers', kind: 'answer', points: ['base', 'pauli', 'extractPort', 'lab'] },
]

/**
 * How a drill changes a standing flow. `stopAt` is the fraction of the path
 * where particles pile up (blocked); `off` means nothing flows at all.
 */
export function flowState(f: Flow, d: Drill | null): { stopAt: number | null; off: boolean } {
  if (!d) return { stopAt: null, off: false }
  const at = (w: ArchWaypoint) => f.points.indexOf(w) / (f.points.length - 1)
  const late = d.done || d.beat >= 1
  switch (d.id) {
    case 'pauli-down':
      if (late && f.points.includes('pauli')) return { stopAt: at('pauli'), off: false }
      break
    case 'revoked':
      if ((d.done || d.beat >= 2) && f.id === 'work') return { stopAt: at('pauli'), off: false }
      break
    case 'camera-dark':
      if (f.id === 'facts' || f.id === 'material') return { stopAt: null, off: true }
      break
  }
  return { stopAt: null, off: false }
}
