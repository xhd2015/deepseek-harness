/**
 * Browser-local record of the text the Host accepted for one Session composer.
 *
 * The composer's own persisted draft cannot say whether its text has reached the
 * Host: a reload after a successful write and a reload after a failed one show
 * the same local text. This record holds the difference, in this plugin's own
 * storage key so it stays independent of the conversation store.
 *
 * @module @deepseek-ai/dsh-client-composer/draft-acknowledgement
 */

import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** Storage prefix; one entry per Session. */
const KEY = 'dsh.composer.draftAcknowledged'

/**
 * Read the text the Host last accepted for one Session.
 * @param sessionId - Session whose composer is being synchronized.
 * @returns that text, or undefined when this browser has no record.
 */
export function readAcknowledged(sessionId: SessionId): string | undefined {
  if (typeof localStorage === 'undefined') return undefined
  try {
    const raw = localStorage.getItem(`${KEY}.${sessionId}`)
    return raw === null ? undefined : raw
  } catch (_storageUnavailable) {
    // Private browsing or a quota failure leaves the composer usable without a record.
    return undefined
  }
}

/**
 * Record the text the Host accepted for one Session.
 * @param sessionId - Session whose composer was synchronized.
 * @param text - text the Host now holds.
 */
export function writeAcknowledged(sessionId: SessionId, text: string): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(`${KEY}.${sessionId}`, text)
  } catch (_storageUnavailable) {
    // The next load treats the local text as unsaved, which keeps it over the Host's copy.
  }
}

/**
 * Decide whether browser-local text still differs from what the Host accepted.
 * @param sessionId - Session whose composer is being synchronized.
 * @param local - text this browser restored into the composer.
 * @returns true when the local text is nonempty and was never acknowledged.
 */
export function hasLocalChanges(sessionId: SessionId, local: string): boolean {
  if (local === '') return false
  return readAcknowledged(sessionId) !== local
}
