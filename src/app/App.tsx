import { useEffect, useMemo, useRef, useState } from 'react'
import { SceneRoot } from '../scene/SceneRoot'
import { initialState } from '../sim/initialState'
import { Simulation } from '../sim/Simulation'
import type { EntityKind, WorldState } from '../sim/types'
import { InspectionPanel } from './InspectionPanel'

export interface Selection {
  kind: EntityKind
  id: string
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const sceneRef = useRef<SceneRoot | null>(null)
  const simRef = useRef<Simulation | null>(null)
  if (!simRef.current) simRef.current = new Simulation(initialState)

  const [state, setState] = useState<WorldState>(simRef.current.getState())
  const [selection, setSelection] = useState<Selection | null>({ kind: 'building', id: 'command' })

  useEffect(() => {
    const sim = simRef.current!
    return sim.subscribe((next) => {
      setState(structuredClone(next))
    })
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const scene = new SceneRoot(canvas, simRef.current!, (sel) => setSelection(sel))
    sceneRef.current = scene
    scene.renderState(simRef.current!.getState())
    return () => {
      scene.dispose()
      sceneRef.current = null
    }
  }, [])

  useEffect(() => {
    sceneRef.current?.renderState(state)
  }, [state])

  useEffect(() => {
    sceneRef.current?.setSelection(selection)
  }, [selection])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'r' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (document.activeElement?.tagName ?? '').toLowerCase()
        if (tag === 'input' || tag === 'textarea' || (document.activeElement as HTMLElement | null)?.isContentEditable) return
        sceneRef.current?.resetCamera()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const stats = useMemo(() => {
    const agents = Object.values(state.agents)
    return {
      active: agents.filter((a) => a.state === 'working' || a.state === 'moving').length,
      waiting: agents.filter((a) => a.state === 'waiting').length,
      blocked: agents.filter((a) => a.state === 'blocked' || a.state === 'failed').length,
      done: agents.filter((a) => a.state === 'completed').length,
    }
  }, [state])

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <div className="title">MINIMAP</div>
          <div className="subtitle">Spatial AI workforce orchestration — proof of concept</div>
        </div>
        <div className="stats">
          <span>Active {stats.active}</span>
          <span>Waiting {stats.waiting}</span>
          <span>Blocked {stats.blocked}</span>
          <span>Completed {stats.done}</span>
        </div>
      </header>
      <div className="workspace">
        <div className="scene-wrap">
          <canvas ref={canvasRef} className="scene-canvas" />
          <div className="hint">
            <span>Drag to orbit · Right-drag to pan · Scroll to zoom · Click to inspect</span>
            <button className="reset-btn" onClick={() => sceneRef.current?.resetCamera()} title="Reset camera (R)">Reset View</button>
          </div>
        </div>
        <InspectionPanel state={state} selection={selection} onSelect={setSelection} sim={simRef.current!} />
      </div>
    </div>
  )
}
