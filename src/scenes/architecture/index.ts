import type { SceneModule } from '../../core/sceneTypes'
import './arch.css'
import { ArchHud } from './ArchHud'
import { ArchStage } from './ArchStage'

export const architectureScene: SceneModule = {
  id: 'architecture',
  title: 'ARCHITECTURE',
  subtitle: 'Base layer · Scheduler · System calls · Reference monitor · one door in',
  Stage: ArchStage,
  Hud: ArchHud,
  camera: { position: [0, 8.6, 25.5], target: [0, 5.6, 0] },
  limits: { minDistance: 8, maxDistance: 44, maxPolarAngle: Math.PI * 0.6 },
}
