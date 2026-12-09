/**
 * The fork model endpoints loaded the way a product boots them: a real `cordis.yml` through
 * the Cordis Loader, with the upstream settings controller mounted alongside.
 *
 * A direct `ctx.plugin(ForkModelController)` case cannot catch a missing Default export or a
 * missing `inject`: that path supplies the class directly and builds its own fiber. This case
 * fails when the package resolves through `apply()` with no service handles, which is what the
 * shipped Web composition does.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import LlmRuntime, { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type {
  GenerateOptions, LlmModelInfo, LlmProviderInfo, LlmResolvedModelInfo, StreamChunk,
} from '@deepseek-ai/dsh-llm'
import * as modelsRpc from '@deepseek-ai/dsh-models-rpc'

let root: string | undefined
let context: Context | undefined

class CatalogAdapter extends LlmAdapter {
  constructor(
    private readonly name: string,
    private readonly models: readonly LlmModelInfo[],
  ) {
    super()
  }

  override providerInfo(provider: string): LlmProviderInfo {
    return { id: provider, name: this.name }
  }

  override listModels(): Promise<readonly LlmModelInfo[]> {
    return Promise.resolve(this.models)
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, model, id: model, name: model })
  }

  override async *stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    // Composition cases never enter provider streaming.
  }
}

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

/**
 * Boot the upstream settings controller and this package through the Loader.
 * @returns the composed context.
 */
async function loadComposition(): Promise<Context> {
  root = await mkdtemp(join(tmpdir(), 'dsh-models-rpc-loader-'))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-llm'",
    "- name: '@deepseek-ai/dsh-agent-default-model'",
    '  config:',
    '    provider: deepseek-official',
    '    model: deepseek-chat',
    "- name: '@deepseek-ai/dsh-api-settings-controller'",
    "- name: '@deepseek-ai/dsh-models-rpc'",
    '',
  ].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-llm', LlmRuntime],
    ['@deepseek-ai/dsh-agent-default-model', (await import('@deepseek-ai/dsh-agent-default-model')).default],
    ['@deepseek-ai/dsh-api-settings-controller', (await import('@deepseek-ai/dsh-api-settings-controller')).default],
    ['@deepseek-ai/dsh-models-rpc', modelsRpc],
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

describe('fork models Loader composition', () => {
  it('serves both fork endpoints with the service handles the Loader composition provides', async () => {
    const ctx = await loadComposition()
    ctx.llm.registerAdapter(['deepseek-official'], new CatalogAdapter('Official', [
      { provider: 'deepseek-official', id: 'deepseek-chat', name: 'Chat' },
    ]))

    const fork = ctx.get('forkModelController') as { refreshModelCatalog: () => Promise<{ groups: readonly { models: readonly { id: string }[] }[] }> }
    expect(fork).toBeDefined()

    const refreshed = await fork.refreshModelCatalog()
    expect(refreshed.groups[0]?.models.map(model => model.id)).toEqual(['deepseek-chat'])
  })

  it('persists the deployment default through the same composition', async () => {
    const ctx = await loadComposition()
    ctx.llm.registerAdapter(['deepseek-official'], new CatalogAdapter('Official', [
      { provider: 'deepseek-official', id: 'deepseek-chat', name: 'Chat' },
      { provider: 'deepseek-official', id: 'deepseek-reasoner', name: 'Reasoner' },
    ]))

    const fork = ctx.get('forkModelController') as {
      selectDefaultModel: (request: { provider: string; model: string }) => Promise<{ selected: unknown }>
    }
    await expect(fork.selectDefaultModel({ provider: 'deepseek-official', model: 'deepseek-reasoner' }))
      .resolves.toEqual({ selected: { provider: 'deepseek-official', model: 'deepseek-reasoner' } })
  })
})
