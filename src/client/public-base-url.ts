import { REMOTE_INVITE_API } from '../protocol.ts'

/**
 * Normalize the optional public base URL used for the guest invitation portal.
 * Only an absolute http(s) origin plus optional path prefix is accepted; query,
 * hash, credentials and trailing slashes are intentionally rejected/stripped.
 */
export function normalizePublicBaseUrl(raw: string | undefined): string {
  const value = (raw ?? '').trim().replace(/\/+$/, '')
  if (value === '') return ''
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    if (url.username !== '' || url.password !== '') return ''
    if (url.search !== '' || url.hash !== '') return ''
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
  } catch {
    return ''
  }
}

/** Build the public portal URL from the configured base, falling back to the current origin. */
export function invitePortalUrl(publicBaseUrl: string | undefined, currentOrigin: string): string {
  const base = normalizePublicBaseUrl(publicBaseUrl) || normalizePublicBaseUrl(currentOrigin)
  return base === '' ? REMOTE_INVITE_API.portal : `${base}${REMOTE_INVITE_API.portal}`
}
