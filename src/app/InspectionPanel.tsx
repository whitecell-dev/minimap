import type { EntityKind, WorldState } from '../sim/types'
import type { Selection } from './App'
import type { Simulation } from '../sim/Simulation'

interface Props {
  state: WorldState
  selection: Selection | null
  onSelect: (sel: Selection) => void
  sim: Simulation
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="section">
      <div className="section-title">{title}</div>
      {children}
    </div>
  )
}

function KV({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="kv"><span className="k">{label}</span><span className="v">{value}</span></div>
  )
}

export function InspectionPanel({ state, selection, onSelect, sim }: Props) {
  const recentEvents = [...state.events].slice(-8).reverse()

  return (
    <aside className="panel">
      <Section title="Objective">
        <div className="objective">{state.objective ?? 'No objective submitted.'}</div>
      </Section>

      <Section title="Selection">
        {!selection && <div className="muted">Select a building, workstation, or agent.</div>}
        {selection && <EntityDetails state={state} kind={selection.kind} id={selection.id} onSelect={onSelect} sim={sim} />}
      </Section>

      <Section title="Recent Events">
        <div className="events">
          {recentEvents.map((e) => (
            <div key={e.id} className="event">
              <div className="event-msg">{e.message}</div>
              <div className="event-meta">{new Date(e.timestamp).toLocaleTimeString()} · {e.type}</div>
            </div>
          ))}
        </div>
      </Section>
    </aside>
  )
}

function EntityDetails({ state, kind, id, onSelect, sim }: { state: WorldState; kind: EntityKind; id: string; onSelect: (s: Selection) => void; sim: Simulation }) {
  if (kind === 'agent') {
    const a = state.agents[id]
    if (!a) return <div className="muted">Agent not found.</div>
    const task = a.currentTaskId ? state.tasks[a.currentTaskId] : null
    const ws = a.workstationId ? state.workstations[a.workstationId] : null
    const building = ws ? state.buildings[ws.buildingId] : null
    const canUnblock = a.state === 'blocked' || a.state === 'waiting'
    return (
      <div>
        <div className="entity-name">{a.name}</div>
        <KV label="Specialty" value={a.specialty} />
        <KV label="Status" value={<span className={`status status-${a.state}`}>{a.state}</span>} />
        <KV label="Responsibility" value={a.responsibility} />
        <KV label="Location" value={ws ? <button className="link" onClick={() => onSelect({ kind: 'workstation', id: ws.id })}>{ws.name}</button> : a.locationId} />
        <KV label="Building" value={building ? <button className="link" onClick={() => onSelect({ kind: 'building', id: building.id })}>{building.name}</button> : '—'} />
        <KV label="Task" value={task ? `${task.title} (${task.status})` : 'None'} />
        <KV label="Current prompt" value={a.currentPrompt || '—'} />
        <KV label="Token burn" value={typeof a.tokenBurn === 'number' ? `${a.tokenBurn.toLocaleString()} tokens` : '—'} />
        <KV label="Last output" value={a.lastOutputArtifact || '—'} />
        <KV label="Unblock action" value={a.unblockAction || '—'} />
        <KV label="Tools" value={a.tools.join(', ')} />
        <KV label="Permissions" value={a.permissions.join(', ')} />
        <KV label="Artifacts" value={a.artifactIds.length ? a.artifactIds.map((aid) => state.artifacts[aid]?.title ?? aid).join(', ') : 'None'} />
        <div className="actions">
          {canUnblock && <button className="action-btn action-primary" onClick={() => sim.dispatch({ type: 'unblock_agent', agentId: a.id })}>Unblock / Resume</button>}
          <button className="action-btn" onClick={() => sim.dispatch({ type: 'approve_agent_output', agentId: a.id })}>Approve Output</button>
          {ws && <button className="action-btn" onClick={() => onSelect({ kind: 'workstation', id: ws.id })}>Inspect Workstation</button>}
        </div>
      </div>
    )
  }

  if (kind === 'building') {
    const b = state.buildings[id]
    if (!b) return <div className="muted">Building not found.</div>
    const agents = Object.values(state.agents).filter((a) => b.workstationIds.includes(a.workstationId ?? ''))
    const tasks = b.workstationIds.map((wid) => state.workstations[wid]?.currentTaskId).filter(Boolean).map((tid) => state.tasks[tid!]).filter(Boolean)
    const blockedAgent = agents.find((a) => a.state === 'blocked') ?? agents.find((a) => a.state === 'waiting')
    const primaryAgent = blockedAgent ?? agents[0]
    return (
      <div>
        <div className="entity-name">{b.name}</div>
        <KV label="Purpose" value={b.purpose} />
        <KV label="Workstations" value={b.workstationIds.length} />
        <KV label="Active agents" value={agents.length ? agents.map((a) => (
          <button key={a.id} className="link inline" onClick={() => onSelect({ kind: 'agent', id: a.id })}>{a.name}</button>
        )) : 'None'} />
        <KV label="Workload" value={`${tasks.filter((t) => t.status === 'in_progress' || t.status === 'assigned').length} active / ${tasks.length} tracked`} />
        <KV label="Inputs" value={b.inputRequirements.join(', ') || 'None'} />
        <KV label="Outputs" value={b.outputArtifacts.length ? b.outputArtifacts.join(', ') : 'None'} />
        <div className="actions">
          {blockedAgent && <button className="action-btn action-primary" onClick={() => sim.dispatch({ type: 'unblock_agent', agentId: blockedAgent.id })}>Unblock / Approve</button>}
          {primaryAgent && <button className="action-btn" onClick={() => onSelect({ kind: 'agent', id: primaryAgent.id })}>Inspect Agent</button>}
          {primaryAgent && <button className="action-btn" onClick={() => sim.dispatch({ type: 'approve_agent_output', agentId: primaryAgent.id })}>Approve Output</button>}
          {primaryAgent && <button className="action-btn" onClick={() => sim.dispatch({ type: 'assign_agent', agentId: primaryAgent.id, workstationId: 'ws-command' })}>Reassign Agent</button>}
          {b.workstationIds[0] && <button className="action-btn" onClick={() => onSelect({ kind: 'workstation', id: b.workstationIds[0] })}>Inspect Workstation</button>}
          <button className="action-btn" onClick={() => onSelect({ kind: 'resource', id: 'res-shared' })}>Inspect Artifacts</button>
        </div>
      </div>
    )
  }

  if (kind === 'workstation') {
    const ws = state.workstations[id]
    if (!ws) return <div className="muted">Workstation not found.</div>
    const building = state.buildings[ws.buildingId]
    const task = ws.currentTaskId ? state.tasks[ws.currentTaskId] : null
    const primaryAgent = ws.agentIds.map((aid) => state.agents[aid]).find(Boolean)
    return (
      <div>
        <div className="entity-name">{ws.name}</div>
        <KV label="Building" value={<button className="link" onClick={() => onSelect({ kind: 'building', id: building.id })}>{building?.name ?? ws.buildingId}</button>} />
        <KV label="Purpose" value={ws.purpose} />
        <KV label="Agents" value={ws.agentIds.length ? ws.agentIds.map((aid) => {
          const a = state.agents[aid]
          return <button key={aid} className="link inline" onClick={() => onSelect({ kind: 'agent', id: aid })}>{a?.name ?? aid}</button>
        }) : 'None'} />
        <KV label="Task" value={task ? `${task.title} (${task.status})` : 'None'} />
        <div className="actions">
          {primaryAgent && (primaryAgent.state === 'blocked' || primaryAgent.state === 'waiting') && (
            <button className="action-btn action-primary" onClick={() => sim.dispatch({ type: 'unblock_agent', agentId: primaryAgent.id })}>Unblock / Resume</button>
          )}
          {primaryAgent && <button className="action-btn" onClick={() => sim.dispatch({ type: 'approve_agent_output', agentId: primaryAgent.id })}>Approve Output</button>}
          {primaryAgent && <button className="action-btn" onClick={() => onSelect({ kind: 'agent', id: primaryAgent.id })}>Inspect Agent</button>}
        </div>
      </div>
    )
  }

  if (kind === 'resource') {
    const r = state.resources[id]
    if (!r) return <div className="muted">Resource not found.</div>
    return (
      <div>
        <div className="entity-name">{r.name}</div>
        <KV label="Kind" value={r.kind} />
        <KV label="Contents" value={r.contents.join(', ')} />
      </div>
    )
  }

  return <div className="muted">No details.</div>
}
