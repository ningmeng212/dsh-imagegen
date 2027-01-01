/**
 * Decide what the generation queue should do when connectivity or its pause
 * state changes.
 *
 * Going offline pauses the queue so no queued task is started while the
 * browser cannot talk to the upstream provider. Coming back online resumes
 * only when this panel paused the queue itself — a manual pause stays paused.
 */
export type OfflineQueueAction = 'pause' | 'resume' | 'none'

export function offlineQueueAction(online: boolean, paused: boolean, autoPaused: boolean): OfflineQueueAction {
  if (!online) return paused ? 'none' : 'pause'
  return autoPaused && paused ? 'resume' : 'none'
}

/** Treat only an explicit offline snapshot as offline. */
export function isOnlineSnapshot(value: boolean | undefined): boolean {
  return value !== false
}
