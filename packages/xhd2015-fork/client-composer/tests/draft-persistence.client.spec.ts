// @vitest-environment jsdom
/** Draft synchronization races use explicit deferred Host operations. */
import { describe, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { brandString } from '@deepseek-ai/dsh-brand'
import { readAcknowledged, writeAcknowledged, hasLocalChanges } from '../src/client/draft-acknowledgement.ts'
import { DraftMirror } from '../src/client/mirror.ts'
import { DraftPersistence } from '../src/client/draft-persistence.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function fixture(text = '') {
  const read = deferred<string>()
  const adopt = vi.fn()
  const write = vi.fn(async (_text: string) => {})
  const failed = vi.fn()
  const acknowledge = vi.fn()
  return { text, read, adopt, write, failed, acknowledge, hasLocalChanges: text !== '' }
}

function start(f: ReturnType<typeof fixture>) {
  return new DraftPersistence({ ...f, read: () => f.read.promise }, f.text)
}

describe('durable composer draft synchronization', () => {
  it('adopts a Host draft without rewriting it or submitting a message', async () => {
    const f = fixture()
    const sync = start(f)
    f.read.resolve('task\nwith Unicode 世界\n')
    await f.read.promise
    expect(f.adopt).toHaveBeenCalledWith('task\nwith Unicode 世界\n')
    expect(f.write).not.toHaveBeenCalled()
    await sync.dispose()
  })

  it('keeps browser-local recovery text ahead of an older Host value', async () => {
    const f = fixture('local edit')
    const sync = start(f)
    f.read.resolve('old seed')
    await f.read.promise
    await sync.dispose()
    expect(f.adopt).not.toHaveBeenCalled()
    expect(f.write).toHaveBeenCalledWith('local edit')
  })

  it('preserves a browser-local clear when the Host still has an old seed', async () => {
    const f = fixture()
    f.hasLocalChanges = true
    const sync = start(f)
    f.read.resolve('old seed')
    await f.read.promise
    await sync.dispose()
    expect(f.adopt).not.toHaveBeenCalled()
  })

  it('does not overwrite typing or a discard while loading', async () => {
    const f = fixture()
    const sync = start(f)
    sync.push('typed during load')
    sync.push('')
    f.read.resolve('Host seed')
    await f.read.promise
    await sync.dispose()
    expect(f.adopt).not.toHaveBeenCalled()
    expect(f.write).toHaveBeenLastCalledWith('')
  })

  it('serializes writes and coalesces intervening edits including a clear', async () => {
    const f = fixture()
    const sync = start(f)
    f.read.resolve('')
    await f.read.promise
    const first = deferred<undefined>()
    f.write.mockImplementationOnce(async () => { await first.promise })
    sync.push('one')
    sync.push('two')
    sync.push('')
    expect(f.write).toHaveBeenCalledTimes(1)
    expect(f.write).toHaveBeenLastCalledWith('one')
    first.resolve(undefined)
    await sync.dispose()
    expect(f.write).toHaveBeenLastCalledWith('')
  })

  it('surfaces load failure without clearing local text and still saves later edits', async () => {
    const f = fixture('kept')
    const sync = start(f)
    f.read.reject(new Error('offline'))
    await f.read.promise.catch(() => {})
    expect(f.failed).toHaveBeenCalled()
    expect(f.adopt).not.toHaveBeenCalled()
    await sync.dispose()
    expect(f.write).toHaveBeenCalledWith('kept')
  })

  it('contains a failed write and allows the next edit', async () => {
    const f = fixture()
    const sync = start(f)
    f.read.resolve('')
    await f.read.promise
    f.write.mockRejectedValueOnce(new Error('rejected'))
    sync.push('first')
    await Promise.resolve()
    sync.push('second')
    await sync.dispose()
    expect(f.failed).toHaveBeenCalled()
    expect(f.write).toHaveBeenLastCalledWith('second')
  })

  it('disposal waits for loading, suppresses late adoption and stops accepting text', async () => {
    const f = fixture()
    const sync = start(f)
    const disposed = sync.dispose()
    sync.push('after dispose')
    f.read.resolve('Host seed')
    await disposed
    expect(f.adopt).not.toHaveBeenCalled()
    expect(f.write).not.toHaveBeenCalled()
  })
})

describe('draft acknowledgement record', () => {
  const SESSION = brandString<SessionId>('session-ack')

  it('treats recorded text as saved and any other text as unsaved', () => {
    writeAcknowledged(SESSION, 'mirrored')
    expect(readAcknowledged(SESSION)).toBe('mirrored')
    expect(hasLocalChanges(SESSION, 'mirrored')).toBe(false)
    expect(hasLocalChanges(SESSION, 'edited after the write')).toBe(true)
    expect(hasLocalChanges(SESSION, '')).toBe(false)
  })

  it('counts text with no record as unsaved', () => {
    expect(readAcknowledged(brandString<SessionId>('session-no-record'))).toBeUndefined()
    expect(hasLocalChanges(brandString<SessionId>('session-no-record'), 'restored')).toBe(true)
  })
})

describe('composer draft mirror', () => {
  const SESSION = brandString<SessionId>('session-mirror')

  /**
   * Build a mirror over an in-memory Host and one composer port.
   * @param host - Host draft text the mirror reads.
   * @returns the mirror, its port, and the recorded Host writes.
   */
  function mirrorFixture(host: string) {
    const writes: string[] = []
    let text = ''
    const appended: Record<string, string | undefined> = {}
    const failures: number[] = []
    const port = {
      currentText: () => text,
      setDraft: (next: string) => { text = next },
      persist: () => {},
      notifyFailure: () => { failures.push(1) },
    }
    const mirror = new DraftMirror({
      getDraft: async () => ({ ok: true, value: { text: host } }),
      setDraft: async ({ text: next }) => { writes.push(next); return { ok: true } },
    }, { take: id => appended[id] })
    return { mirror, port, writes, failures, appended, textOf: () => text }
  }

  it('adopts the Host draft for an empty composer and records it as saved', async () => {
    const f = mirrorFixture('Host seed')
    f.mirror.attach(SESSION, f.port)
    await f.mirror.loaded(SESSION)
    expect(f.textOf()).toBe('Host seed')
    expect(f.writes).toEqual([])
    expect(readAcknowledged(SESSION)).toBe('Host seed')
  })

  it('appends a captured payload after the Host draft loads', async () => {
    const f = mirrorFixture('Host seed')
    f.appended[SESSION] = '/brainstorm now'
    f.mirror.attach(SESSION, f.port)
    await f.mirror.loaded(SESSION)
    expect(f.textOf()).toBe('Host seed\n/brainstorm now')
  })

  it('surfaces a Host failure through the composer port', async () => {
    const failures: number[] = []
    let text = ''
    const mirror = new DraftMirror({
      getDraft: async () => ({ ok: false, error: { message: 'offline' } }),
      setDraft: async () => ({ ok: true }),
    }, { take: () => undefined })
    mirror.attach(brandString<SessionId>('session-failed'), {
      currentText: () => text,
      setDraft: (next) => { text = next },
      persist: () => {},
      notifyFailure: () => { failures.push(1) },
    })
    await mirror.loaded(brandString<SessionId>('session-failed'))
    expect(failures).toHaveLength(1)
  })
})
