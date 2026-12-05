import { initialState } from './initialState'
import type { Command } from '../transport/protocol'
import type { SimEvent, WorldState } from './types'

type Listener = (state: WorldState, event: SimEvent) => void

function uid(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`
}

export class Simulation {
  private state: WorldState
  private listeners = new Set<Listener>()

  constructor(seed: WorldState = initialState) {
    this.state = structuredClone(seed)
  }

  getState(): WorldState {
    return this.state
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  dispatch(command: Command): SimEvent {
    const event = this.apply(command)
    this.state = { ...this.state, events: [...this.state.events, event].slice(-100) }
    for (const l of this.listeners) l(this.state, event)
    return event
  }

  private emit(type: string, message: string, entityKind?: SimEvent['entityKind'], entityId?: string): SimEvent {
    return { id: uid('evt'), timestamp: Date.now(), type, message, entityKind, entityId }
  }

  private apply(command: Command): SimEvent {
    switch (command.type) {
      case 'submit_objective':
        this.state = { ...this.state, objective: command.objective }
        return this.emit('objective_submitted', `Objective set: ${command.objective}`)
      case 'assign_agent':
      case 'redirect_agent':
        return this.assignAgent(command.agentId, command.workstationId)
      case 'move_agent':
        return this.assignAgent(command.agentId, command.targetId)
      case 'pause_agent':
        return this.setAgentState(command.agentId, 'waiting', 'paused by founder')
      case 'resume_agent':
        return this.setAgentState(command.agentId, 'working', 'resumed by founder')
      case 'unblock_agent':
        return this.unblockAgent(command.agentId)
      case 'approve_agent_output':
        return this.approveAgentOutput(command.agentId)
      case 'create_route': {
        const id = uid('route')
        this.state = {
          ...this.state,
          routes: {
            ...this.state.routes,
            [id]: { id, fromId: command.fromId, toId: command.toId, kind: 'dependency', status: 'active' },
          },
        }
        return this.emit('route_created', `Route created: ${command.fromId} -> ${command.toId}`, 'route', id)
      }
      default:
        return this.emit('notice', 'Unknown command')
    }
  }

  private unblockAgent(agentId: string): SimEvent {
    const agent = this.state.agents[agentId]
    if (!agent) return this.emit('error', 'Agent not found')
    const routes = { ...this.state.routes }
    // Unblock inbound routes to this agent's building/workstation context for demo realism.
    const ws = agent.workstationId ? this.state.workstations[agent.workstationId] : null
    const buildingId = ws?.buildingId
    for (const r of Object.values(routes)) {
      if (r.status === 'blocked' && (r.toId === buildingId || r.toId === agent.workstationId || r.toId === agentId)) {
        routes[r.id] = { ...r, status: 'active' }
      }
      // demo-specific: analyst waiting on research->analysis
      if (agentId === 'agent-analyst' && r.id === 'route-research-analysis') routes[r.id] = { ...r, status: 'active' }
      if (agentId === 'agent-architect' && r.id === 'route-analysis-dev') routes[r.id] = { ...r, status: 'active' }
    }
    this.state = {
      ...this.state,
      routes,
      agents: {
        ...this.state.agents,
        [agentId]: {
          ...agent,
          state: agent.currentTaskId ? 'working' : 'idle',
          unblockAction: 'Unblocked by founder. Resuming execution.',
        },
      },
    }
    return this.emit('agent_unblocked', `${agent.name} unblocked and resumed`, 'agent', agentId)
  }

  private approveAgentOutput(agentId: string): SimEvent {
    const agent = this.state.agents[agentId]
    if (!agent) return this.emit('error', 'Agent not found')
    const now = Date.now()
    const artifactId = uid('art')
    const title = `${agent.name} output (approved)`
    this.state = {
      ...this.state,
      artifacts: {
        ...this.state.artifacts,
        [artifactId]: {
          id: artifactId,
          title,
          type: 'report',
          createdAt: now,
          createdBy: agent.id,
          summary: `Founder-approved output from ${agent.name}.`,
        },
      },
      agents: {
        ...this.state.agents,
        [agentId]: {
          ...agent,
          state: 'completed',
          artifactIds: [...agent.artifactIds, artifactId],
          lastOutputArtifact: title,
          unblockAction: 'Output approved by founder.',
        },
      },
    }
    return this.emit('artifact_approved', `${agent.name} output approved`, 'agent', agentId)
  }

  private assignAgent(agentId: string, workstationId: string): SimEvent {
    const agent = this.state.agents[agentId]
    const ws = this.state.workstations[workstationId]
    if (!agent || !ws) return this.emit('error', 'Agent or workstation not found')

    const prevWs = agent.workstationId ? this.state.workstations[agent.workstationId] : undefined
    const workstations = { ...this.state.workstations }
    if (prevWs) {
      workstations[prevWs.id] = { ...prevWs, agentIds: prevWs.agentIds.filter((id) => id !== agentId) }
    }
    workstations[ws.id] = { ...ws, agentIds: [...ws.agentIds.filter((id) => id !== agentId), agentId] }

    const agents = {
      ...this.state.agents,
      [agentId]: {
        ...agent,
        state: 'moving' as const,
        locationId: ws.id,
        workstationId: ws.id,
        position: { ...ws.position },
      },
    }
    this.state = { ...this.state, workstations, agents }
    // settle to working/idle after move in simple model
    this.state = {
      ...this.state,
      agents: {
        ...this.state.agents,
        [agentId]: { ...this.state.agents[agentId], state: agent.currentTaskId ? 'working' : 'idle' },
      },
    }
    return this.emit('agent_assigned', `${agent.name} assigned to ${ws.name}`, 'agent', agentId)
  }

  private setAgentState(agentId: string, state: WorldState['agents'][string]['state'], reason: string): SimEvent {
    const agent = this.state.agents[agentId]
    if (!agent) return this.emit('error', 'Agent not found')
    this.state = {
      ...this.state,
      agents: { ...this.state.agents, [agentId]: { ...agent, state } },
    }
    return this.emit('agent_state_changed', `${agent.name} ${reason}`, 'agent', agentId)
  }
}
