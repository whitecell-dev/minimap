# Minimap

Minimap is a proof-of-concept 3D interface for supervising an AI workforce as a spatial system instead of a flat workflow graph. It renders agents, workstations, buildings, routes, and artifacts in a shared scene so a founder/operator can see where work is happening, what is blocked, and what to do next.

Built with React, TypeScript, Vite, and Babylon.js.

## What it demonstrates

- A small simulated world state (`src/sim`) with agents, tasks, buildings, workstations, routes, resources, and events
- A 3D scene (`src/scene`) that visualizes operational state (working/waiting/blocked/idle) and relationships
- An inspection panel (`src/app`) for selecting entities and taking actions like unblocking an agent or approving output
- A command-style dispatch layer (`src/transport`, `src/sim/Simulation.ts`) that keeps the UI decoupled from state mutation

## Run locally

```bash
npm install
npm run dev
```

Then open the local Vite URL shown in the terminal (usually `http://localhost:5173`).

Other scripts:

```bash
npm run typecheck   # TypeScript check
npm run build       # Production build
npm run preview     # Preview production build
```

## Controls

- Drag: orbit camera
- Right-drag: pan
- Scroll: zoom
- Click: inspect a building/agent/resource
- `R` or "Reset View": reset camera

## Advantages of managing a system in 3D space (vs. n8n and similar 2D workflow tools)

Tools like n8n, Zapier, and Make are excellent for defining deterministic automation flows: trigger -> steps -> output. Minimap explores a different problem: supervising autonomous or semi-autonomous agents doing ongoing work. A spatial model has several advantages for that case:

### 1. Operational state is visible at a glance
In a 2D node graph, execution state is often hidden behind node badges, logs, or run history. A 3D workspace can encode status, load, blockage, and flow direction in position, color, motion, and adjacency. You can see "the system is stuck in Analysis" without opening a log panel.

### 2. Natural mapping for multi-agent organizations
Agent teams have roles, locations, handoffs, and ownership boundaries. Buildings/workstations make those boundaries explicit: Research produces findings, Analysis consumes them, QA validates outputs. This is closer to how people reason about an organization than a single abstract DAG.

### 3. Better situational awareness under concurrency
Workflow editors become visually dense when many branches run at once. Spatial layout separates concurrent work into places, while routes show dependencies between places. This makes it easier to monitor parallel work without mentally simulating the whole graph.

### 4. Direct intervention in context
When something is blocked, the operator can click the exact agent/building involved and take the relevant action (unblock, approve, reassign, inspect upstream artifact). The action is attached to the entity in context, not buried in a generic run log or a separate settings page.

### 5. First-class representation of queues, dependencies, and chokepoints
Routes and workstations make handoffs tangible. A blocked edge between Research and Analysis is not just a failed node; it is a visible bottleneck with upstream/downstream impact. This is useful for diagnosing coordination problems, not just execution errors.

### 6. Scales from "workflow" to "workplace"
n8n-style graphs model a process. A spatial system can model a process *and* the operating environment around it: persistent agents, shared resources, ownership, capacity, priorities, and artifacts over time. That makes it a better fit for an AI workforce control plane than for a one-off automation.

### 7. Human-friendly mental model
Spatial metaphors leverage human intuition: where things are, what is near what, what is crowded, what is idle, and where flow is interrupted. For non-technical operators, "go to QA and see why it's waiting" is often easier than interpreting a branching execution graph.

## Tradeoffs (honest)

This model is not a replacement for n8n-style workflow builders in every case. 2D DAGs are better when you need precise, versioned, deterministic automation logic; easy diffing; compact authoring; and low visual overhead. The spatial view adds value when the core problem is *operating* many agents and handoffs in real time.

## Project structure

```text
src/
  app/         # React UI (shell + inspection panel + styles)
  scene/       # Babylon.js scene construction/rendering
  sim/         # World state, simulation rules, initial data
  transport/   # Command/event protocol and event bus
  main.tsx     # App entry
```

## Current status

This is an early prototype with a seeded in-memory simulation. It is intended to validate the interaction model (spatial supervision + inspection + intervention), not to provide a production orchestration backend.
