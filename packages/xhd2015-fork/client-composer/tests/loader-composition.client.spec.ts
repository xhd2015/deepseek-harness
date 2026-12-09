// @vitest-environment jsdom
/**
 * The draft mirror booted the way the page boots it: a real `cordis.yml`
 * resolved through the Cordis Loader by package name, over the live Slot
 * Registry and locale runtime the conversation client uses.
 *
 * A suite that calls `ctx.plugin(...)` with the imported module passes even when
 * the package name, the plugin exports, or the slot registration is wrong, so
 * this case resolves the package by name and then drives the entry the Loader
 * mounted against a fake Host transport.
 */
import { afterEach, describe, expect, it, onTestFinished } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import * as composerNode from '@deepseek-ai/dsh-client-composer'
import * as composer from '@deepseek-ai/dsh-client-composer/client'
import { joinDraft } from '../src/client/append-draft-query.ts'

const SESSION = brandString<SessionId>('session-composer')
const PACKAGE = '@deepseek-ai/dsh-client-composer'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

/** Host draft transport stand-in that records what the mirror wrote. */
class FakeHost extends Service {
  /** Every text the mirror stored. */
  readonly writes: string[] = []
  /** Text the Host already holds. */
  stored = ''

  /** @param serviceCtx - context owning the service. */
  constructor(serviceCtx: Context) {
    super(serviceCtx, 'remote')
  }

  /** The `session` namespace the plugin reads through `remote.session`. */
  get session() {
    return {
      getDraft: async (_request: { readonly sessionId: SessionId }) => ({ ok: true as const, value: { text: this.stored } }),
      setDraft: async (request: { readonly sessionId: SessionId; readonly text: string }) => {
        this.writes.push(request.text)
        this.stored = request.text
        return { ok: true as const }
      },
    }
  }
}

/**
 * Boot the plugin through the Loader over live client services.
 * @returns the composed context and the fake Host transport.
 */
async function loadComposition(): Promise<{ ctx: Context; host: FakeHost }> {
  const ctx = new Context()
  context = ctx
  onTestFinished(async () => { await ctx.fiber.dispose() })

  await ctx.plugin(LocaleRuntime).await()
  ctx.provide('locale', new LocaleRuntime(ctx))
  await ctx.plugin(SlotRegistry).await()
  ctx.slots.register({
    name: 'root',
    children: { 'conversation.input.dock': { kind: 'list', scope: 'session' } },
  } as never, (() => null) as never)
  const host = new FakeHost(ctx)

  root = await mkdtemp(join(tmpdir(), 'dsh-composer-loader-'))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, `- name: '${PACKAGE}'\n`)
  ctx.baseUrl = pathToFileURL(root).href + '/'
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  ctx.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (specifier !== PACKAGE) throw new Error(`unexpected Loader import: ${specifier}`)
      return composer
    },
  } as unknown as NonNullable<typeof ctx.loader.internal>
  await ctx.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await ctx.loader.await()
  return { ctx, host }
}

/**
 * Read the entry the plugin contributed to the composer dock.
 * @param ctx - composed context.
 * @returns the single registered entry.
 */
function dockEntry(ctx: Context) {
  const entries = ctx.slots.entries('conversation.input.dock')
  const entry = entries.find(candidate => candidate.options.id === 'draft-mirror')
  if (entry === undefined) throw new Error('the plugin registered no draft-mirror dock entry')
  return entry
}

describe('composer draft mirror Loader composition', () => {
  it('resolves by package name as a function plugin with no default export', async () => {
    await loadComposition()
    expect(composer.name).toBe('client-composer')
    expect(composer.inject).toEqual(['slots', 'remote', 'locale'])
    // A function plugin that also default-exported anything would have its named
    // namespace discarded by the Loader, mounting an empty plugin instead.
    expect((composer as { default?: unknown }).default).toBeUndefined()
    // The node half stays inert: it exists so the plugin appears in a host composition.
    expect(typeof composerNode.apply).toBe('function')
    expect((composerNode as { default?: unknown }).default).toBeUndefined()
  })

  it('registers one headless dock entry attributed to this package', async () => {
    const { ctx } = await loadComposition()
    const entry = dockEntry(ctx)
    expect(entry.options.id).toBe('draft-mirror')
    expect(entry.locale).toBe('client-composer')
    expect(entry.module).toBe(PACKAGE)
    expect(ctx.slots.entries('conversation.input.dock')).toHaveLength(1)
  })

  it('mirrors the mounted composer draft to the Host through the entry it registered', async () => {
    // The page carries the deep-link payload before the plugin loads, which is
    // the only way the packaged plugin can ever see it.
    const previous = window.location.href
    window.history.replaceState(null, '', `/?session=${SESSION}&appendDraft=%2Fbrainstorm%20now`)
    const { ctx, host } = await loadComposition()
    expect(window.location.search).toBe(`?session=${SESSION}`)
    host.stored = 'Host seed'
    const injected = dockEntry(ctx).inject?.(SESSION as never) as { mirror: import('../src/client/mirror.ts').DraftMirror }
    let text = ''
    const release = injected.mirror.attach(SESSION, {
      currentText: () => text,
      setDraft: (next) => { text = next },
      persist: () => {},
      notifyFailure: () => {},
    })
    await injected.mirror.loaded(SESSION)
    // The empty composer adopts the Host draft, then the captured payload lands.
    expect(text).toBe(joinDraft('Host seed', '/brainstorm now'))
    injected.mirror.push(SESSION, 'typed after load')
    await Promise.resolve()
    await Promise.resolve()
    release()
    expect(host.writes).toContain('typed after load')
    window.history.replaceState(null, '', previous)
  })
})
