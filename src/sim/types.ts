export type AgentState =
  | 'idle'
  | 'moving'
  | 'working'
  | 'waiting'
  | 'blocked'
  | 'completed'
  | 'failed'

export type BuildingStatus = 'working' | 'waiting' | 'blocked' | 'idle'

export type EntityKind = 'building' | 'workstation' | 'agent' | 'resource' | 'route'

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface Artifact {
  id: string
  title: string
  type: string
  createdAt: number
  createdBy: string
  summary: string
}

export interface Task {
  id: string
  title: string
  objective: string
  status: 'pending' | 'assigned' | 'in_progress' | 'blocked' | 'completed' | 'failed'
  assignedAgentId: string | null
  workstationId: string
  dependsOn: string[]
  artifactIds: string[]
}

export interface Agent {
  id: string
  name: string
  specialty: string
  responsibility: string
  state: AgentState
  locationId: string
  workstationId: string | null
  currentTaskId: string | null
  recentEventIds: string[]
  artifactIds: string[]
  tools: string[]
  permissions: string[]
  position: Vec3
  currentPrompt?: string
  tokenBurn?: number
  lastOutputArtifact?: string
  unblockAction?: string
}

export interface Workstation {
  id: string
  buildingId: string
  name: string
  purpose: string
  position: Vec3
  agentIds: string[]
  currentTaskId: string | null
}

export interface Building {
  id: string
  name: string
  purpose: string
  position: Vec3
  size: { width: number; depth: number; height: number }
  workstationIds: string[]
  inputRequirements: string[]
  outputArtifacts: string[]
}

export interface ResourceNode {
  id: string
  name: string
  kind: string
  position: Vec3
  contents: string[]
}

export interface Route {
  id: string
  fromId: string
  toId: string
  kind: 'handoff' | 'dependency'
  status: 'active' | 'blocked'
  label?: string
}

export interface SimEvent {
  id: string
  timestamp: number
  type: string
  entityKind?: EntityKind
  entityId?: string
  message: string
}

export interface WorldState {
  objective: string | null
  buildings: Record<string, Building>
  workstations: Record<string, Workstation>
  agents: Record<string, Agent>
  tasks: Record<string, Task>
  resources: Record<string, ResourceNode>
  routes: Record<string, Route>
  artifacts: Record<string, Artifact>
  events: SimEvent[]
}
