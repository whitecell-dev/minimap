import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core'
import type { Simulation } from '../sim/Simulation'
import type { Agent, Building, EntityKind, ResourceNode, Route, WorldState } from '../sim/types'
import type { Selection } from '../app/App'

interface PickMeta {
  kind: EntityKind
  id: string
}

interface BuildingStyle {
  color: string
  roof: 'flat' | 'pyramid' | 'dome' | 'peak' | 'saw'
  accent: string
}

interface AgentStyle {
  color: string
}

interface LabelEntry {
  el: HTMLButtonElement
  nameEl: HTMLDivElement
  pillEl: HTMLDivElement
  dotEl: HTMLSpanElement
}

const BUILDING_STYLES: Record<string, BuildingStyle> = {
  command: { color: '#b8892f', roof: 'dome', accent: '#ffd36a' },
  research: { color: '#3d6ea8', roof: 'pyramid', accent: '#7fc0ff' },
  analysis: { color: '#5b4ea3', roof: 'peak', accent: '#b8a8ff' },
  development: { color: '#2f7a66', roof: 'saw', accent: '#7fe0c2' },
  qa: { color: '#a34b5a', roof: 'flat', accent: '#ff9ba8' },
}

const AGENT_STYLES: Record<string, AgentStyle> = {
  'agent-scout': { color: '#58d5ff' },
  'agent-analyst': { color: '#b18cff' },
  'agent-architect': { color: '#7dffad' },
  'agent-builder': { color: '#ffbf66' },
  'agent-auditor': { color: '#ff7f9a' },
}

const DEFAULT_CAM_ALPHA = -Math.PI / 4
const DEFAULT_CAM_BETA = Math.PI / 3.1
const DEFAULT_CAM_RADIUS = 26
const DEFAULT_CAM_TARGET = new Vector3(0, 0.5, -4)

export class SceneRoot {
  private engine: Engine
  private scene: Scene
  private camera: ArcRotateCamera
  private shadowGen: ShadowGenerator
  private meshes = new Map<string, Mesh | TransformNode>()
  private materials = new Map<string, StandardMaterial>()
  private overlay: HTMLDivElement
  private labels = new Map<string, LabelEntry>()
  private selected: Selection | null = null
  private onSelect: (sel: Selection | null) => void
  private disposed = false
  private state: WorldState | null = null
  private elapsed = 0
  private routeVisuals = new Map<string, { from: Vector3; to: Vector3; base: Color3; blocked: boolean; choke: boolean; label?: string }>()

  constructor(canvas: HTMLCanvasElement, _sim: Simulation, onSelect: (sel: Selection | null) => void) {
    this.onSelect = onSelect
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true, antialias: true })
    this.scene = new Scene(this.engine)
    this.scene.clearColor = new Color4(0.14, 0.16, 0.2, 1)
    this.scene.fogMode = Scene.FOGMODE_EXP2
    this.scene.fogDensity = 0.0085
    this.scene.fogColor = new Color3(0.14, 0.16, 0.2)

    this.camera = new ArcRotateCamera('camera', DEFAULT_CAM_ALPHA, DEFAULT_CAM_BETA, DEFAULT_CAM_RADIUS, DEFAULT_CAM_TARGET.clone(), this.scene)
    this.camera.attachControl(canvas, true)
    this.camera.wheelPrecision = 18
    this.camera.panningSensibility = 900
    this.camera.lowerRadiusLimit = 10
    this.camera.upperRadiusLimit = 55
    this.camera.lowerBetaLimit = 0.35
    this.camera.upperBetaLimit = 1.25

    const parent = canvas.parentElement
    if (!parent) throw new Error('Canvas parent missing')
    this.overlay = document.createElement('div')
    this.overlay.className = 'scene-overlay'
    parent.appendChild(this.overlay)

    const hemi = new HemisphericLight('hemi', new Vector3(0.2, 1, 0.1), this.scene)
    hemi.intensity = 1.15
    hemi.diffuse = new Color3(0.95, 0.97, 1)
    hemi.groundColor = new Color3(0.35, 0.38, 0.45)
    hemi.specular = new Color3(0.1, 0.1, 0.1)

    const dir = new DirectionalLight('dir', new Vector3(-0.55, -1, -0.45), this.scene)
    dir.position = new Vector3(24, 36, 14)
    dir.intensity = 1.15
    dir.diffuse = new Color3(1, 0.97, 0.92)

    this.shadowGen = new ShadowGenerator(1024, dir)
    this.shadowGen.useBlurExponentialShadowMap = true
    this.shadowGen.blurKernel = 16
    this.shadowGen.darkness = 0.35

    this.buildGround()
    this.setupPicking()

    this.engine.runRenderLoop(() => {
      if (this.disposed) return
      const dt = this.engine.getDeltaTime() / 1000
      this.elapsed += dt
      this.animate(dt)
      this.scene.render()
      this.syncLabelPositions()
    })
    window.addEventListener('resize', this.handleResize)
  }

  private handleResize = () => this.engine.resize()

  resetCamera() {
    this.camera.alpha = DEFAULT_CAM_ALPHA
    this.camera.beta = DEFAULT_CAM_BETA
    this.camera.radius = DEFAULT_CAM_RADIUS
    this.camera.target = DEFAULT_CAM_TARGET.clone()
  }

  private mat(name: string, hex: string, opts?: { emissive?: string; alpha?: number; specular?: string }): StandardMaterial {
    const emissive = opts?.emissive ?? '#000000'
    const alpha = opts?.alpha ?? 1
    const specular = opts?.specular ?? '#141414'
    const key = `${name}:${hex}:${emissive}:${alpha}:${specular}`
    const existing = this.materials.get(key)
    if (existing) return existing
    const m = new StandardMaterial(key, this.scene)
    m.diffuseColor = Color3.FromHexString(hex)
    m.emissiveColor = Color3.FromHexString(emissive)
    m.specularColor = Color3.FromHexString(specular)
    m.alpha = alpha
    this.materials.set(key, m)
    return m
  }

  private buildGround() {
    const ground = MeshBuilder.CreateGround('ground', { width: 80, height: 80 }, this.scene)
    ground.material = this.mat('ground', '#3a414d', { specular: '#1a1a1a' })
    ground.receiveShadows = true
    ground.isPickable = false

    for (let i = -40; i <= 40; i += 2) {
      const major = i % 10 === 0
      const alpha = major ? 0.18 : 0.07
      const c = major ? new Color3(0.62, 0.68, 0.78) : new Color3(0.52, 0.58, 0.68)
      const l1 = MeshBuilder.CreateLines(`gx${i}`, { points: [new Vector3(i, 0.01, -40), new Vector3(i, 0.01, 40)] }, this.scene)
      l1.color = c; l1.alpha = alpha; l1.isPickable = false
      const l2 = MeshBuilder.CreateLines(`gz${i}`, { points: [new Vector3(-40, 0.01, i), new Vector3(40, 0.01, i)] }, this.scene)
      l2.color = c; l2.alpha = alpha; l2.isPickable = false
    }
  }

  private setupPicking() {
    this.scene.onPointerDown = (_evt, pick) => {
      const mesh = pick.pickedMesh
      const meta = mesh?.metadata as PickMeta | undefined
      if (meta?.kind && meta.id) {
        this.selected = { kind: meta.kind, id: meta.id }
        this.onSelect(this.selected)
        this.applySelectionVisual()
      }
    }
  }

  setSelection(sel: Selection | null) {
    this.selected = sel
    this.applySelectionVisual()
  }

  private isSelected(kind: EntityKind, id: string) {
    return !!this.selected && this.selected.kind === kind && this.selected.id === id
  }

  private applySelectionVisual() {
    if (!this.state) return
    for (const b of Object.values(this.state.buildings)) {
      const body = this.meshes.get(`building:${b.id}`) as Mesh | undefined
      if (body) {
        body.renderOutline = this.isSelected('building', b.id)
        body.outlineColor = new Color3(1, 1, 1)
        body.outlineWidth = 0.045
      }
      const label = this.labels.get(b.id)
      if (label) label.el.classList.toggle('selected', this.isSelected('building', b.id))
    }
    for (const a of Object.values(this.state.agents)) {
      const body = this.meshes.get(`agent:${a.id}`) as Mesh | undefined
      if (body) {
        body.renderOutline = this.isSelected('agent', a.id)
        body.outlineColor = new Color3(1, 1, 1)
        body.outlineWidth = 0.06
      }
    }
    for (const r of Object.values(this.state.resources)) {
      const body = this.meshes.get(`resource:${r.id}`) as Mesh | undefined
      if (body) {
        body.renderOutline = this.isSelected('resource', r.id)
        body.outlineColor = new Color3(1, 1, 1)
        body.outlineWidth = 0.04
      }
    }
  }

  renderState(state: WorldState) {
    this.state = state
    this.syncBuildings(state)
    this.syncWorkstations(state)
    this.syncResources(state)
    this.syncRoutes(state)
    this.syncAgents(state)
    this.applySelectionVisual()
  }

  private upsertMesh<T extends Mesh | TransformNode>(key: string, create: () => T, update: (mesh: T) => void): T {
    let mesh = this.meshes.get(key) as T | undefined
    if (!mesh) {
      mesh = create()
      this.meshes.set(key, mesh)
    }
    update(mesh)
    return mesh
  }

  private buildingStatus(b: Building, state: WorldState): 'working' | 'waiting' | 'blocked' | 'idle' {
    const agents = Object.values(state.agents).filter((a) => b.workstationIds.includes(a.workstationId ?? ''))
    if (agents.some((a) => a.state === 'working' || a.state === 'moving')) return 'working'
    if (agents.some((a) => a.state === 'blocked' || a.state === 'failed')) return 'blocked'
    if (agents.some((a) => a.state === 'waiting')) return 'waiting'
    return 'idle'
  }

  private syncBuildings(state: WorldState) {
    for (const b of Object.values(state.buildings)) this.upsertBuilding(b, state)
  }

  private upsertBuilding(b: Building, state: WorldState) {
    const style = BUILDING_STYLES[b.id] ?? { color: '#4a5568', roof: 'flat' as const, accent: '#a0aec0' }
    const status = this.buildingStatus(b, state)

    this.upsertMesh(`building:${b.id}`, () => {
      const m = MeshBuilder.CreateBox(`building:${b.id}`, { width: b.size.width, depth: b.size.depth, height: b.size.height }, this.scene)
      m.metadata = { kind: 'building', id: b.id } satisfies PickMeta
      m.material = this.mat(`bmat-${b.id}`, style.color, { specular: '#2a2a2a' })
      m.enableEdgesRendering()
      m.edgesWidth = 1.5
      m.edgesColor = new Color4(0.15, 0.15, 0.15, 0.3)
      this.shadowGen.addShadowCaster(m)
      m.receiveShadows = true
      return m
    }, (m) => {
      m.position.set(b.position.x, b.size.height / 2, b.position.z)
      const mat = m.material as StandardMaterial
      mat.diffuseColor = Color3.FromHexString(style.color)
      ;(m as any).__buildingStatus = status
      ;(m as any).__buildingStyle = style
    })

    this.upsertRoof(b, style)
    this.upsertLabel(b, status)
    this.upsertBuildingGlow(b, status)
  }

  private upsertRoof(b: Building, style: BuildingStyle) {
    const key = `building-roof:${b.id}`
    const existing = this.meshes.get(key) as Mesh | undefined
    // Roof shape may differ; recreate if wrong type stored in metadata
    if (existing && (existing.metadata as any)?.roofType !== style.roof) {
      existing.dispose()
      this.meshes.delete(key)
    }
    this.upsertMesh(key, () => {
      let r: Mesh
      const w = b.size.width + 0.2
      const d = b.size.depth + 0.2
      if (style.roof === 'pyramid') {
        r = MeshBuilder.CreateCylinder(key, { diameterTop: 0, diameterBottom: Math.max(w, d) * 0.72, height: 1.1, tessellation: 4 }, this.scene)
        r.rotation.y = Math.PI / 4
      } else if (style.roof === 'dome') {
        r = MeshBuilder.CreateSphere(key, { diameterX: w * 0.85, diameterZ: d * 0.85, diameterY: 1.4, slice: 0.5 }, this.scene)
      } else if (style.roof === 'peak') {
        r = MeshBuilder.CreateCylinder(key, { diameterTop: 0, diameterBottom: w * 0.7, height: 1.1, tessellation: 4 }, this.scene)
        r.scaling.z = d / w
        r.rotation.y = Math.PI / 4
      } else if (style.roof === 'saw') {
        r = MeshBuilder.CreateBox(key, { width: w, depth: d, height: 0.45 }, this.scene)
        // add a second slanted hint via a small prism-like box
        const top = MeshBuilder.CreateCylinder(`${key}-ridge`, { diameterTop: 0, diameterBottom: w * 0.55, height: 0.9, tessellation: 4 }, this.scene)
        top.parent = r
        top.scaling.z = d / w
        top.rotation.y = Math.PI / 4
        top.position.y = 0.45
        top.material = this.mat(`roof-${b.id}-top`, style.accent, { emissive: '#1a1a1a', specular: '#222222' })
        top.isPickable = false
        this.meshes.set(`${key}-ridge`, top)
        this.shadowGen.addShadowCaster(top)
      } else {
        r = MeshBuilder.CreateBox(key, { width: w, depth: d, height: 0.18 }, this.scene)
      }
      r.metadata = { roofType: style.roof }
      r.isPickable = false
      r.material = this.mat(`roof-${b.id}`, style.accent, { emissive: '#111111', specular: '#222222' })
      this.shadowGen.addShadowCaster(r)
      return r
    }, (r) => {
      const topY = b.size.height
      if (style.roof === 'pyramid' || style.roof === 'peak') r.position.set(b.position.x, topY + 0.55, b.position.z)
      else if (style.roof === 'dome') r.position.set(b.position.x, topY, b.position.z)
      else if (style.roof === 'saw') r.position.set(b.position.x, topY + 0.22, b.position.z)
      else r.position.set(b.position.x, topY + 0.09, b.position.z)
    })
  }

  private statusLabel(status: 'working' | 'waiting' | 'blocked' | 'idle') {
    if (status === 'working') return 'WORKING'
    if (status === 'waiting') return 'WAITING'
    if (status === 'blocked') return 'BLOCKED'
    return 'IDLE'
  }

  private statusPillClass(status: 'working' | 'waiting' | 'blocked' | 'idle') {
    if (status === 'working') return 'pill-working'
    if (status === 'waiting') return 'pill-waiting'
    if (status === 'blocked') return 'pill-blocked'
    return 'pill-idle'
  }

  private ensureLabel(b: Building): LabelEntry {
    const existing = this.labels.get(b.id)
    if (existing) return existing
    const el = document.createElement('button')
    el.className = 'building-label'
    el.type = 'button'
    el.addEventListener('click', (e) => {
      e.stopPropagation()
      this.onSelect({ kind: 'building', id: b.id })
      this.selected = { kind: 'building', id: b.id }
      this.applySelectionVisual()
    })
    const nameEl = document.createElement('div')
    nameEl.className = 'building-label-name'
    const pillEl = document.createElement('div')
    pillEl.className = 'building-label-pill pill-idle'
    const dotEl = document.createElement('span')
    dotEl.className = 'pill-dot'
    const textEl = document.createElement('span')
    textEl.className = 'pill-text'
    pillEl.append(dotEl, textEl)
    el.append(nameEl, pillEl)
    this.overlay.appendChild(el)
    const entry: LabelEntry = { el, nameEl, pillEl, dotEl }
    ;(pillEl as any).__textEl = textEl
    this.labels.set(b.id, entry)
    return entry
  }

  private upsertLabel(b: Building, status: 'working' | 'waiting' | 'blocked' | 'idle') {
    const entry = this.ensureLabel(b)
    entry.nameEl.textContent = b.name
    const pill = entry.pillEl
    pill.className = `building-label-pill ${this.statusPillClass(status)}`
    const textEl = (pill as any).__textEl as HTMLSpanElement
    textEl.textContent = this.statusLabel(status)
    const selected = this.isSelected('building', b.id)
    entry.el.classList.toggle('selected', selected)
    ;(entry.el as any).__world = new Vector3(b.position.x, b.size.height + 1.25, b.position.z)
  }

  private syncLabelPositions() {
    if (!this.state) return
    const rect = this.engine.getRenderingCanvasClientRect()
    if (!rect) return
    const width = rect.width
    const height = rect.height
    if (!width || !height) return
    const viewport = this.camera.viewport.toGlobal(width, height)
    for (const b of Object.values(this.state.buildings)) {
      const entry = this.labels.get(b.id)
      if (!entry) continue
      const world = (entry.el as any).__world as Vector3 | undefined
      if (!world) continue
      const p = Vector3.Project(world, this.camera.getViewMatrix(), this.camera.getProjectionMatrix(), viewport)
      // hide if behind camera
      const behind = p.z < 0 || p.z > 1
      entry.el.style.display = behind ? 'none' : 'flex'
      if (!behind) {
        entry.el.style.transform = `translate(-50%, -100%) translate(${p.x}px, ${p.y}px)`
      }
    }
  }

  private upsertBuildingGlow(b: Building, status: 'working' | 'waiting' | 'blocked' | 'idle') {
    const key = `building-glow:${b.id}`
    this.upsertMesh(key, () => {
      const m = MeshBuilder.CreateBox(key, { width: b.size.width + 0.18, depth: b.size.depth + 0.18, height: b.size.height + 0.18 }, this.scene)
      m.isPickable = false
      const mat = new StandardMaterial(`bglowmat-${b.id}`, this.scene)
      mat.diffuseColor = Color3.Black()
      mat.emissiveColor = Color3.FromHexString('#63d18b')
      mat.alpha = 0.08
      mat.specularColor = Color3.Black()
      mat.wireframe = true
      m.material = mat
      return m
    }, (m) => {
      m.position.set(b.position.x, b.size.height / 2, b.position.z)
      ;(m as any).__status = status
    })
  }

  private syncWorkstations(state: WorldState) {
    for (const ws of Object.values(state.workstations)) this.upsertWorkstation(ws)
  }

  private upsertWorkstation(ws: any) {
    this.upsertMesh(`workstation:${ws.id}`, () => {
      const m = MeshBuilder.CreateCylinder(`workstation:${ws.id}`, { diameter: 1.25, height: 0.1, tessellation: 28 }, this.scene)
      m.metadata = { kind: 'workstation', id: ws.id } satisfies PickMeta
      m.material = this.mat(`ws-${ws.id}`, '#68758a', { emissive: '#10131a', specular: '#222222' })
      m.receiveShadows = true
      return m
    }, (m) => {
      m.position.set(ws.position.x, 0.06, ws.position.z)
    })
  }

  private syncResources(state: WorldState) {
    for (const r of Object.values(state.resources)) this.upsertResource(r)
  }

  private upsertResource(r: ResourceNode) {
    this.upsertMesh(`resource:${r.id}`, () => {
      const m = MeshBuilder.CreateBox(`resource:${r.id}`, { width: 1.8, depth: 1.2, height: 0.7 }, this.scene)
      m.metadata = { kind: 'resource', id: r.id } satisfies PickMeta
      m.material = this.mat(`res-${r.id}`, '#8a6542', { emissive: '#1a120b', specular: '#222222' })
      this.shadowGen.addShadowCaster(m)
      m.receiveShadows = true
      return m
    }, (m) => {
      m.position.set(r.position.x, 0.35, r.position.z)
    })
  }

  private syncRoutes(state: WorldState) {
    for (const route of Object.values(state.routes)) this.upsertRoute(route, state)
    for (const [key, obj] of Array.from(this.meshes.entries())) {
      if (key.startsWith('route:') || key.startsWith('route-dot:') || key.startsWith('route-q:') || key.startsWith('route-choke:')) {
        let routeId = ''
        if (key.startsWith('route:')) routeId = key.slice('route:'.length)
        else if (key.startsWith('route-dot:')) routeId = key.slice('route-dot:'.length).split(':')[0]
        else if (key.startsWith('route-q:')) routeId = key.slice('route-q:'.length).split(':')[0]
        else if (key.startsWith('route-choke:')) routeId = key.slice('route-choke:'.length)
        if (routeId && !state.routes[routeId]) { (obj as Mesh).dispose?.(); this.meshes.delete(key); this.routeVisuals.delete(routeId) }
      }
    }
  }

  private getNodePosition(id: string, state: WorldState): Vector3 | null {
    const b = state.buildings[id]
    if (b) return new Vector3(b.position.x, 0.1, b.position.z)
    const r = state.resources[id]
    if (r) return new Vector3(r.position.x, 0.1, r.position.z)
    const ws = state.workstations[id]
    if (ws) return new Vector3(ws.position.x, 0.1, ws.position.z)
    return null
  }

  private routeColor(route: Route) {
    if (route.status === 'blocked') return '#f0b45c'
    return route.kind === 'dependency' ? '#8ea2bb' : '#8fd3ff'
  }

  private upsertRoute(route: Route, state: WorldState) {
    const from = this.getNodePosition(route.fromId, state)
    const to = this.getNodePosition(route.toId, state)
    if (!from || !to) return
    const key = `route:${route.id}`
    const existing = this.meshes.get(key) as Mesh | undefined
    if (existing) { existing.dispose(); this.meshes.delete(key) }
    const blocked = route.status === 'blocked'
    const choke = route.id === 'route-research-analysis' && blocked
    const line = MeshBuilder.CreateLines(key, { points: [from, to] }, this.scene)
    line.color = Color3.FromHexString(this.routeColor(route))
    line.alpha = blocked ? 0.95 : 0.75
    line.isPickable = false
    ;(line as any).metadata = { routeId: route.id, blocked }
    this.meshes.set(key, line as unknown as Mesh)
    this.routeVisuals.set(route.id, { from: from.clone(), to: to.clone(), base: Color3.FromHexString(this.routeColor(route)), blocked, choke, label: route.label })

    const dotCount = choke ? 5 : 4
    for (let i = 0; i < 6; i++) {
      const dk = `route-dot:${route.id}:${i}`
      this.upsertMesh(dk, () => {
        const s = MeshBuilder.CreateSphere(dk, { diameter: 0.2, segments: 10 }, this.scene)
        s.isPickable = false
        s.material = this.mat(`routedot-${route.id}-${i}`, blocked ? '#ffcc66' : '#d7f0ff', { emissive: blocked ? '#ffb84d' : '#9ed8ff', specular: '#111111' })
        return s
      }, (s) => {
        s.setEnabled(i < dotCount)
        ;(s as any).__route = { routeId: route.id, index: i, count: dotCount }
        const m = s.material as StandardMaterial
        m.diffuseColor = Color3.FromHexString(blocked ? '#ffcc66' : '#d7f0ff')
        m.emissiveColor = Color3.FromHexString(blocked ? '#ffb84d' : '#9ed8ff')
      })
    }

    // queue pileup markers near destination for choke
    for (let i = 0; i < 3; i++) {
      const qk = `route-q:${route.id}:${i}`
      this.upsertMesh(qk, () => {
        const b = MeshBuilder.CreateBox(qk, { width: 0.28, height: 0.16, depth: 0.28 }, this.scene)
        b.isPickable = false
        b.material = this.mat(`routeq-${route.id}-${i}`, '#f0b45c', { emissive: '#a86812', specular: '#222222' })
        return b
      }, (m) => {
        m.setEnabled(choke)
        ;(m as any).__queue = { routeId: route.id, index: i }
      })
    }

    this.upsertMesh(`route-choke:${route.id}`, () => {
      const ring = MeshBuilder.CreateTorus(`route-choke:${route.id}`, { diameter: 1.4, thickness: 0.07, tessellation: 32 }, this.scene)
      ring.isPickable = false
      ring.rotation.x = Math.PI / 2
      ring.material = this.mat(`routechoke-${route.id}`, '#f0b45c', { emissive: '#f0b45c', specular: '#111111', alpha: 0.6 })
      return ring
    }, (r) => {
      r.setEnabled(choke)
      ;(r as any).__choke = { routeId: route.id }
      r.position.copyFrom(to)
      r.position.y = 0.08
    })
  }

  private syncAgents(state: WorldState) {
    for (const agent of Object.values(state.agents)) this.upsertAgent(agent)
  }

  private agentAnchor(agent: Agent, state: WorldState) {
    const ws = agent.workstationId ? state.workstations[agent.workstationId] : null
    if (ws) return { x: ws.position.x, z: ws.position.z + 1.35 }
    return { x: agent.position.x, z: agent.position.z }
  }

  private upsertAgent(agent: Agent) {
    const style = AGENT_STYLES[agent.id] ?? { color: '#d6dde8' }
    const anchor = this.state ? this.agentAnchor(agent, this.state) : { x: agent.position.x, z: agent.position.z }
    this.upsertMesh(`agent:${agent.id}`, () => {
      const body = MeshBuilder.CreateSphere(`agent:${agent.id}`, { diameter: 0.72, segments: 18 }, this.scene)
      body.metadata = { kind: 'agent', id: agent.id } satisfies PickMeta
      body.material = this.mat(`agent-${agent.id}`, style.color, { emissive: style.color, specular: '#333333' })
      this.shadowGen.addShadowCaster(body)
      return body
    }, (m) => {
      m.position.set(anchor.x, 0.55, anchor.z)
      const mat = m.material as StandardMaterial
      mat.diffuseColor = Color3.FromHexString(style.color)
      ;(m as any).__agentState = agent.state
      ;(m as any).__anchor = anchor
    })

    this.upsertMesh(`agent-ring:${agent.id}`, () => {
      const ring = MeshBuilder.CreateTorus(`agent-ring:${agent.id}`, { diameter: 0.95, thickness: 0.045, tessellation: 28 }, this.scene)
      ring.isPickable = false
      ring.material = this.mat(`agent-ring-m-${agent.id}`, style.color, { emissive: '#000000', specular: '#111111', alpha: 0.55 })
      return ring
    }, (r) => {
      r.position.set(anchor.x, 0.05, anchor.z)
      ;(r as any).__agentState = agent.state
      ;(r as any).__anchor = anchor
    })
  }

  private animate(_dt: number) {
    if (!this.state) return
    const t = this.elapsed

    for (const b of Object.values(this.state.buildings)) {
      const glow = this.meshes.get(`building-glow:${b.id}`) as Mesh | undefined
      if (glow) {
        const status = (glow as any).__status as 'working' | 'waiting' | 'blocked' | 'idle'
        const mat = glow.material as StandardMaterial
        if (status === 'working') {
          const p = 0.1 + 0.12 * (Math.sin(t * 2.4) * 0.5 + 0.5)
          mat.alpha = p
          mat.emissiveColor = Color3.FromHexString('#63d18b')
        } else if (status === 'waiting') {
          const p = 0.1 + 0.16 * (Math.sin(t * 1.8) * 0.5 + 0.5)
          mat.alpha = p
          mat.emissiveColor = Color3.FromHexString('#f0b45c')
        } else if (status === 'blocked') {
          const p = 0.1 + 0.22 * (Math.sin(t * 3.2) * 0.5 + 0.5)
          mat.alpha = p
          mat.emissiveColor = Color3.FromHexString('#ff6a5a')
        } else {
          mat.alpha = 0.02
          mat.emissiveColor = Color3.FromHexString('#7a8596')
        }
      }
    }

    for (const a of Object.values(this.state.agents)) {
      const mesh = this.meshes.get(`agent:${a.id}`) as Mesh | undefined
      const ring = this.meshes.get(`agent-ring:${a.id}`) as Mesh | undefined
      const anchor = this.agentAnchor(a, this.state)
      const style = AGENT_STYLES[a.id] ?? { color: '#d6dde8' }
      const base = Color3.FromHexString(style.color)

      if (mesh) {
        const mat = mesh.material as StandardMaterial
        if (a.state === 'working') {
          // orbit around workstation and occasionally "shuttle" outward to suggest artifact handling
          const orbitR = 0.55
          const angle = t * 1.6 + anchor.x * 0.3
          const shuttle = 0.25 * (Math.sin(t * 0.9 + anchor.z) * 0.5 + 0.5)
          mesh.position.x = anchor.x + Math.cos(angle) * (orbitR + shuttle)
          mesh.position.z = anchor.z + Math.sin(angle) * (orbitR * 0.55)
          mesh.position.y = 0.55 + Math.sin(t * 3.2 + anchor.x) * 0.1
          mat.emissiveColor = base.scale(0.9 + 0.3 * (Math.sin(t * 3.2) * 0.5 + 0.5))
          mesh.scaling.setAll(1)
        } else if (a.state === 'moving') {
          mesh.position.x = anchor.x + Math.sin(t * 1.2) * 0.2
          mesh.position.z = anchor.z
          mesh.position.y = 0.55 + Math.abs(Math.sin(t * 3)) * 0.12
          mat.emissiveColor = base.scale(0.9)
          mesh.scaling.setAll(1)
        } else if (a.state === 'waiting') {
          // waiting on upstream: amber pulse, mostly stationary
          mesh.position.x = anchor.x + Math.sin(t * 0.8) * 0.04
          mesh.position.z = anchor.z
          mesh.position.y = 0.55 + Math.sin(t * 1.4) * 0.03
          const pulse = 0.45 + 0.55 * (Math.sin(t * 2.4) * 0.5 + 0.5)
          const warn = Color3.Lerp(base, Color3.FromHexString('#ffcc66'), 0.7)
          mat.emissiveColor = warn.scale(0.55 + 0.7 * pulse)
          const s = 1 + 0.03 * pulse
          mesh.scaling.set(s, s, s)
        } else if (a.state === 'blocked' || a.state === 'failed') {
          // hard blocked: red pulse, sharper "stuck" jitter
          mesh.position.x = anchor.x + Math.sin(t * 6.5) * 0.06
          mesh.position.z = anchor.z + Math.cos(t * 5.8) * 0.03
          mesh.position.y = 0.55
          const pulse = 0.45 + 0.55 * (Math.sin(t * 4.2) * 0.5 + 0.5)
          const danger = Color3.Lerp(base, Color3.FromHexString('#ff6a5a'), 0.75)
          mat.emissiveColor = danger.scale(0.6 + 0.9 * pulse)
          const s = 1 + 0.05 * pulse
          mesh.scaling.set(s, s, s)
        } else {
          mesh.position.x = anchor.x
          mesh.position.z = anchor.z
          mesh.position.y = 0.55
          mat.emissiveColor = base.scale(0.35)
          mesh.scaling.setAll(1)
        }
      }

      if (ring) {
        const mat = ring.material as StandardMaterial
        ring.position.x = anchor.x
        ring.position.z = anchor.z
        ring.position.y = 0.06
        if (a.state === 'waiting') {
          const pulse = Math.sin(t * 2.4) * 0.5 + 0.5
          mat.alpha = 0.3 + 0.45 * pulse
          mat.emissiveColor = Color3.FromHexString('#f0b45c').scale(0.75)
          ring.scaling.setAll(1 + 0.14 * pulse)
        } else if (a.state === 'blocked' || a.state === 'failed') {
          const pulse = Math.sin(t * 4.2) * 0.5 + 0.5
          mat.alpha = 0.35 + 0.6 * pulse
          mat.emissiveColor = Color3.FromHexString('#ff6a5a').scale(0.9)
          ring.scaling.setAll(1 + 0.22 * pulse)
        } else if (a.state === 'working') {
          mat.alpha = 0.45
          mat.emissiveColor = Color3.FromHexString('#63d18b').scale(0.35)
          ring.scaling.setAll(1 + 0.05 * (Math.sin(t * 2.4) * 0.5 + 0.5))
        } else {
          mat.alpha = 0.18
          mat.emissiveColor = Color3.Black()
          ring.scaling.setAll(1)
        }
      }
    }

    // route flow pulses
    for (const [routeId, info] of this.routeVisuals) {
      // dots
      const dotCount = info.choke ? 5 : 4
      for (let i = 0; i < 6; i++) {
        const s = this.meshes.get(`route-dot:${routeId}:${i}`) as Mesh | undefined
        if (!s) continue
        const enabled = i < dotCount
        s.setEnabled(enabled)
        if (!enabled) continue

        if (info.choke) {
          // pile up near the destination end (show jam)
          const speed = 0.08
          const raw = (t * speed + i / dotCount) % 1
          const phase = Math.min(raw, 0.78 + (i * 0.035))
          const pos = Vector3.Lerp(info.from, info.to, phase)
          s.position.copyFrom(pos)
          s.position.y = 0.18 + Math.sin(raw * Math.PI) * 0.05
          const mat = s.material as StandardMaterial
          mat.emissiveColor = Color3.FromHexString('#ffbf5f').scale(0.9)
        } else {
          const speed = info.blocked ? 0.04 : 0.18
          const phase = (t * speed + i / dotCount) % 1
          const pos = Vector3.Lerp(info.from, info.to, phase)
          s.position.copyFrom(pos)
          s.position.y = 0.18 + Math.sin(phase * Math.PI) * 0.09
          const mat = s.material as StandardMaterial
          const pulse = 0.7 + 0.3 * Math.sin((phase + t * 0.3) * Math.PI * 2)
          mat.emissiveColor = (info.blocked ? Color3.FromHexString('#ffbf5f') : Color3.FromHexString('#9ed8ff')).scale(pulse)
        }
      }

      // queue stack cubes near blocked target
      for (let i = 0; i < 3; i++) {
        const q = this.meshes.get(`route-q:${routeId}:${i}`) as Mesh | undefined
        if (!q) continue
        q.setEnabled(info.choke)
        if (!info.choke) continue
        // place near the destination, slightly offset perpendicular
        const dir = info.to.subtract(info.from)
        const len = dir.length() || 1
        dir.scaleInPlace(1 / len)
        const perp = new Vector3(-dir.z, 0, dir.x)
        const basePos = info.to.subtract(dir.scale(0.9 + i * 0.34))
        basePos.addInPlace(perp.scale((i - 1) * 0.22))
        q.position.copyFrom(basePos)
        q.position.y = 0.08 + 0.03 * Math.sin(t * 2.2 + i)
        q.rotation.y = Math.sin(t * 0.7 + i) * 0.15
        const pulse = 0.6 + 0.4 * (Math.sin(t * 2.8 + i * 0.6) * 0.5 + 0.5)
        const mat = q.material as StandardMaterial
        mat.emissiveColor = Color3.FromHexString('#f0b45c').scale(0.35 + 0.5 * pulse)
      }

      const chokeRing = this.meshes.get(`route-choke:${routeId}`) as Mesh | undefined
      if (chokeRing) {
        chokeRing.setEnabled(info.choke)
        if (info.choke) {
          chokeRing.position.copyFrom(info.to)
          chokeRing.position.y = 0.06
          const pulse = 0.5 + 0.5 * (Math.sin(t * 2.6) * 0.5 + 0.5)
          const mat = chokeRing.material as StandardMaterial
          mat.alpha = 0.25 + 0.5 * pulse
          chokeRing.scaling.setAll(1 + 0.15 * pulse)
        }
      }

      // make the line itself pulse on choke
      const line = this.meshes.get(`route:${routeId}`) as any
      if (line && line.color) {
        if (info.choke) {
          const pulse = 0.6 + 0.4 * (Math.sin(t * 2.8) * 0.5 + 0.5)
          line.color = Color3.FromHexString('#ffbf5f').scale(pulse)
          line.alpha = 0.75 + 0.25 * pulse
        } else {
          line.color = info.base
          line.alpha = info.blocked ? 0.95 : 0.7
        }
      }
    }
  }

  dispose() {
    this.disposed = true
    window.removeEventListener('resize', this.handleResize)
    this.overlay.remove()
    this.scene.dispose()
    this.engine.dispose()
  }
}
