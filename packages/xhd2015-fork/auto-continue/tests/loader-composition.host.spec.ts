/**
 * The auto-continue plugin booted the way a product boots it: a real `cordis.yml`
 * through the Cordis Loader, mounted beside the Agent loop it observes.
 *
 * The loop no longer registers this projection or listener itself, so this case
 * fails when the plugin stops being mounted, stops being a Service class, or
 * loses the `sessionProjections` inject its registration needs.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as autoContinue from '@deepseek-ai/dsh-auto-continue'
import { MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

/**
 * Boot the projection registry and this plugin through the Loader.
 * @returns the composed context.
 */
async function loadComposition(): Promise<Context> {
  root = await mkdtemp(join(tmpdir(), 'dsh-auto-continue-loader-'))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: 'memory-session-data'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-agent'",
    "- name: '@deepseek-ai/dsh-auto-continue'",
    '',
  ].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['memory-session-data', { default: MemorySessionDataService }],
    ['@deepseek-ai/dsh-session-projection', (await import('@deepseek-ai/dsh-session-projection')).default],
    ['@deepseek-ai/dsh-agent', (await import('@deepseek-ai/dsh-agent')).default],
    ['@deepseek-ai/dsh-auto-continue', autoContinue],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof context.loader.internal>
  await context.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await context.loader.await()
  return context
}

describe('auto-continue Loader composition', () => {
  it('registers the thinkingCapAutoContinue projection under the key clients read', async () => {
    const ctx = await loadComposition()
    expect(ctx.get('thinkingCapAutoContinue')).toBeDefined()
    // The client reads this projection face by key; a different key or version
    // would silently stop the policy reaching the Session menu.
    expect(autoContinue.thinkingCapAutoContinueProjectionDefinition.key).toBe('thinkingCapAutoContinue')
    expect(autoContinue.thinkingCapAutoContinueProjectionDefinition.stateVersion).toBe(1)
  })

  it('keeps the pure fold and message contract the plugin installs', async () => {
    const state = autoContinue.applyThinkingCapAutoContinue(
      autoContinue.thinkingCapAutoContinueProjectionDefinition.init(),
      {
        type: 'session/thinking-cap-auto-continue',
        data: { enabled: true },
        seq: 1,
      } as never,
    )
    expect(autoContinue.thinkingCapAutoContinueProjectionDefinition.wire.view(state)).toBe(true)
    expect(autoContinue.createThinkingCapAutoContinueMessage().content[0]).toEqual({
      type: 'text', text: autoContinue.THINKING_CAP_AUTO_CONTINUE_TEXT,
    })
  })
})
