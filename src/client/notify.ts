const PREFERENCE_KEY = 'dsh-imagegen.notify-on-complete'

export type CompletionNotifyPermission = 'granted' | 'denied' | 'default' | 'unsupported'

export function readCompletionNotifyPreference(): boolean {
  try {
    return window.localStorage.getItem(PREFERENCE_KEY) === '1'
  } catch {
    return false
  }
}

export function writeCompletionNotifyPreference(enabled: boolean): void {
  try {
    if (enabled) window.localStorage.setItem(PREFERENCE_KEY, '1')
    else window.localStorage.removeItem(PREFERENCE_KEY)
  } catch {
    // private mode or blocked storage: the toggle still works for this page
  }
}

export function completionNotifyPermission(): CompletionNotifyPermission {
  if (typeof Notification === 'undefined') return 'unsupported'
  return Notification.permission as CompletionNotifyPermission
}

export async function requestCompletionNotifyPermission(): Promise<CompletionNotifyPermission> {
  if (typeof Notification === 'undefined') return 'unsupported'
  if (Notification.permission === 'granted') return 'granted'
  if (Notification.permission === 'denied') return 'denied'
  try {
    return await Notification.requestPermission() as CompletionNotifyPermission
  } catch {
    return completionNotifyPermission()
  }
}

/** Show a system notification for a finished generation task; returns false when unavailable. */
export function showCompletionNotification(taskId: string, title: string, body: string): boolean {
  if (completionNotifyPermission() !== 'granted') return false
  try {
    const notification = new Notification(title, { body, tag: `dsh-imagegen-${taskId}` })
    notification.onclick = () => {
      window.focus()
      notification.close()
    }
    return true
  } catch {
    // Some browsers expose Notification but forbid constructing it (e.g. Android Chrome).
    return false
  }
}
