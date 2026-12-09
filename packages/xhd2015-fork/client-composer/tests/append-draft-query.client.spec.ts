// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  AppendDraftQuery, joinDraft, peekAppendDraft, sessionIdFromSearch,
} from '../src/client/append-draft-query.ts'

const SESSION = brandString<SessionId>('session-abc')

describe('appendDraft query', () => {
  it('reads a single appendDraft value', () => {
    expect(peekAppendDraft('?session=session-abc&appendDraft=%2Fbrainstorm%20hello')).toBe('/brainstorm hello')
    expect(peekAppendDraft('?session=session-abc')).toBeUndefined()
    expect(peekAppendDraft('?appendDraft=a&appendDraft=b')).toBeUndefined()
  })

  it('reads the addressed Session', () => {
    expect(sessionIdFromSearch('?session=session-abc&appendDraft=x')).toBe('session-abc')
    expect(sessionIdFromSearch('?appendDraft=x')).toBeUndefined()
    expect(sessionIdFromSearch('')).toBeUndefined()
  })

  it('joins onto an existing draft with a newline', () => {
    expect(joinDraft('', '/brainstorm one')).toBe('/brainstorm one')
    expect(joinDraft('  ', '/brainstorm one')).toBe('/brainstorm one')
    expect(joinDraft('keep this\n', '/brainstorm two')).toBe('keep this\n/brainstorm two')
  })

  it('strips appendDraft from the page URL and keeps the payload for the addressed Session', () => {
    const previous = window.location.href
    window.history.replaceState(null, '', '/?session=session-abc&appendDraft=%2Fbrainstorm%20hello&token=t')
    const query = new AppendDraftQuery()
    query.capture(window.location.search)
    expect(window.location.search).toBe('?session=session-abc&token=t')
    expect(query.take(SESSION)).toBe('/brainstorm hello')
    // One payload serves exactly one Session.
    expect(query.take(SESSION)).toBeUndefined()
    window.history.replaceState(null, '', previous)
  })

  it('keeps a captured payload for another Session', () => {
    const query = new AppendDraftQuery()
    query.capture('?session=other&appendDraft=test%20draft', () => {})
    expect(query.take(SESSION)).toBeUndefined()
    expect(query.take(brandString<SessionId>('other'))).toBe('test draft')
  })
})
