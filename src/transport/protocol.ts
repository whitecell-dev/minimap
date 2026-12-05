import type { AgentState, EntityKind, WorldState } from '../sim/types'

export type Command =
  | { type: 'submit_objective'; objective: string }
  | { type: 'assign_agent'; agentId: string; workstationId: string; taskId?: string }
  | { type: 'move_agent'; agentId: string; targetId: string }
  | { type: 'pause_agent'; agentId: string }
  | { type: 'resume_agent'; agentId: string }
  | { type: 'redirect_agent'; agentId: string; workstationId: string }
  | { type: 'create_route'; fromId: string; toId: string }
  | { type: 'unblock_agent'; agentId: string }
  | { type: 'approve_agent_output'; agentId: string }

export type DomainEvent =
  | { type: 'snapshot'; state: WorldState }
  | { type: 'agent_state_changed'; agentId: string; state: AgentState; message: string }
  | { type: 'task_updated'; taskId: string; status: string; message: string }
  | { type: 'artifact_created'; artifactId: string; message: string }
  | { type: 'route_changed'; routeId: string; status: string; message: string }
  | { type: 'entity_selected'; entityKind: EntityKind; entityId: string }
  | { type: 'notice'; message: string }
