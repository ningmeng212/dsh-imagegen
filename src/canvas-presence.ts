import type { CanvasPeerPresencePayload, CanvasPresencePayload, CanvasPresencePeer } from './protocol.ts'

export interface CanvasPresenceSnapshot extends CanvasPresencePayload {
  updatedAt: number
}

/** How long a browser's presence stays visible without a heartbeat. */
export const CANVAS_PRESENCE_TTL_MS = 20000

/**
 * Last canvas state reported by the browser plus the multi-browser presence
 * roster used by the collaborative canvas. The canvas is a browser surface;
 * its active document and selection only exist in the client, so Agent tools
 * read this small mirror instead of guessing from the saved project list.
 */
export class CanvasPresence {
  private current: CanvasPresenceSnapshot | null = null
  private readonly clients = new Map<string, CanvasPresencePeer>()
  private readonly ttlMs: number

  constructor(ttlMs = CANVAS_PRESENCE_TTL_MS) {
    this.ttlMs = ttlMs
  }

  update(payload: CanvasPresencePayload): CanvasPresenceSnapshot {
    const clientId = typeof payload.clientId === 'string' && payload.clientId !== '' ? payload.clientId : 'legacy'
    const now = Date.now()
    this.current = { ...payload, clientId, updatedAt: now }
    this.register({
      clientId,
      documentId: payload.document.id,
      selectedIds: payload.selectedIds,
      ...(payload.name !== undefined ? { name: payload.name } : {}),
      ...(payload.color !== undefined ? { color: payload.color } : {}),
      viewport: payload.document.viewport,
    }, now)
    return this.current
  }

  /** Lightweight periodic presence update (selection / viewport) without resending the document. */
  heartbeat(payload: CanvasPeerPresencePayload): CanvasPresencePeer {
    const now = Date.now()
    return this.register(payload, now)
  }

  private register(payload: CanvasPeerPresencePayload, now: number): CanvasPresencePeer {
    const previous = this.clients.get(payload.clientId)
    const rawCursor = payload.cursor
    const cursor = rawCursor !== undefined && rawCursor !== null && Number.isFinite(rawCursor.x) && Number.isFinite(rawCursor.y)
      ? { x: Math.round(rawCursor.x), y: Math.round(rawCursor.y) }
      : rawCursor === null ? undefined : previous?.cursor
    const entry: CanvasPresencePeer = {
      clientId: payload.clientId,
      name: typeof payload.name === 'string' && payload.name.trim() !== '' ? payload.name.trim().slice(0, 40) : previous?.name ?? '访客',
      color: typeof payload.color === 'string' && payload.color !== '' ? payload.color : previous?.color ?? '#5c7cfa',
      documentId: payload.documentId,
      selectedIds: payload.selectedIds.filter((id): id is string => typeof id === 'string'),
      ...(payload.viewport !== undefined ? { viewport: payload.viewport } : previous?.viewport !== undefined ? { viewport: previous.viewport } : {}),
      ...(cursor !== undefined ? { cursor } : {}),
      updatedAt: now,
    }
    this.clients.set(payload.clientId, entry)
    if (this.current !== null && this.current.clientId === payload.clientId && this.current.document.id === payload.documentId) {
      this.current = { ...this.current, selectedIds: entry.selectedIds }
    }
    return entry
  }

  /** Active collaborators for one canvas (or every canvas when omitted). */
  list(documentId?: string): CanvasPresencePeer[] {
    this.prune()
    return [...this.clients.values()]
      .filter(peer => documentId === undefined || peer.documentId === documentId)
      .sort((a, b) => a.updatedAt - b.updatedAt)
  }

  read(): CanvasPresenceSnapshot | null {
    return this.current
  }

  /** Clear one browser's presence, or every browser when clientId is omitted. */
  clear(clientId?: string): void {
    if (clientId !== undefined) {
      this.clients.delete(clientId)
      if (this.current !== null && this.current.clientId === clientId) this.current = null
      return
    }
    this.clients.clear()
    this.current = null
  }

  private prune(): void {
    const cutoff = Date.now() - this.ttlMs
    for (const [clientId, peer] of this.clients) {
      if (peer.updatedAt < cutoff) {
        this.clients.delete(clientId)
        if (this.current !== null && this.current.clientId === clientId) this.current = null
      }
    }
  }
}
