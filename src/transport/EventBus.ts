import type { DomainEvent } from './protocol'

type Handler = (event: DomainEvent) => void

export class EventBus {
  private handlers = new Set<Handler>()

  publish(event: DomainEvent) {
    for (const h of this.handlers) h(event)
  }

  subscribe(handler: Handler) {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }
}
