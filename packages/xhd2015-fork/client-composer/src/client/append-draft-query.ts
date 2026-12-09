/**
 * `?appendDraft=` handling: capture the payload once, then append it to a
 * Session composer after that Session's Host draft has loaded.
 *
 * It waits for the Host read because adopting the Host draft would otherwise
 * replace the appended text.
 *
 * @module @deepseek-ai/dsh-client-composer/append-draft-query
 */

import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** Query key whose value is appended to the Session composer, then stripped. */
export const APPEND_DRAFT_QUERY = 'appendDraft'

/** Composer text this module appends to: plain text, or a document carrying its own text. */
export type AppendDraftText = string | { readonly text: string }

/**
 * Read the page URL a caller addresses.
 * @returns the current search string, or an empty string without a page.
 */
function pageSearch(): string {
  return typeof location === 'undefined' ? '' : location.search
}

/**
 * Read the Session a deep link addresses.
 * @param search - page query string.
 * @returns the Session id, when the query names one.
 */
export function sessionIdFromSearch(search: string): string | undefined {
  if (search === '') return undefined
  const value = new URLSearchParams(search).get('session')
  return value === null || value === '' ? undefined : value
}

/**
 * Read the `appendDraft` payload without changing the page.
 * @param search - page query string.
 * @returns the payload, when present and non-empty.
 */
export function peekAppendDraft(search: string): string | undefined {
  if (search === '') return undefined
  // One payload only: a repeated parameter is ambiguous, so nothing is appended.
  const values = new URLSearchParams(search).getAll(APPEND_DRAFT_QUERY)
  const value = values[0]
  return values.length !== 1 || value === '' ? undefined : value
}

/**
 * Join appended text onto existing composer text.
 * @param current - composer text already present.
 * @param extra - appended payload.
 * @returns the payload alone for an empty composer, otherwise one blank line between them.
 */
export function joinDraft(current: string, extra: string): string {
  const trimmed = current.replace(/\s+$/u, '')
  if (trimmed === '') return extra
  return `${trimmed}\n${extra}`
}

/**
 * Read the text a draft contribution carries.
 * @param draft - plain text or a document.
 * @returns its text.
 */
export function draftText(draft: AppendDraftText): string {
  return typeof draft === 'string' ? draft : draft.text
}

/**
 * Owns the one captured `?appendDraft=` payload until the addressed Session consumes it.
 *
 * The payload lives on this instance rather than at module scope so a plugin
 * lifetime, not the module, owns when it is captured and dropped.
 */
export class AppendDraftQuery {
  private sessionId: string | undefined
  private extra: string | undefined

  /**
   * Capture the payload from the page and strip it so a reload cannot replay it.
   * @param search - page query string; defaults to the current page.
   * @param replaceState - history writer used to strip the parameter.
   */
  capture(
    search: string = pageSearch(),
    replaceState: (url: string) => void = (url) => { globalThis.history.replaceState(globalThis.history.state, '', url) },
  ): void {
    const extra = peekAppendDraft(search)
    const sessionId = sessionIdFromSearch(search)
    if (extra !== undefined && sessionId !== undefined) {
      this.extra = extra
      this.sessionId = sessionId
    }
    this.strip(search, replaceState)
  }

  /**
   * Take the payload addressed to one Session.
   * @param sessionId - Session whose composer is ready to receive it.
   * @returns the payload when this Session owns the captured one.
   */
  take(sessionId: SessionId): string | undefined {
    if (this.extra === undefined || this.sessionId !== sessionId) return undefined
    const extra = this.extra
    this.extra = undefined
    this.sessionId = undefined
    return extra
  }

  private strip(search: string, replaceState: (url: string) => void): void {
    if (typeof location === 'undefined' || typeof history === 'undefined') return
    if (search === '' || !new URLSearchParams(search).has(APPEND_DRAFT_QUERY)) return
    const url = new URL(location.href)
    url.searchParams.delete(APPEND_DRAFT_QUERY)
    replaceState(`${url.pathname}${url.search}${url.hash}`)
  }
}
