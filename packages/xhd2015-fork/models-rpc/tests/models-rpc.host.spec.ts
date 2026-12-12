/** Fork model endpoints: deployment-default persistence and catalog refresh. */
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type {
  GenerateOptions, LlmModelInfo, LlmProviderInfo, LlmResolvedModelInfo, StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { ModelController } from '@deepseek-ai/dsh-api-settings-controller'
import type { ModelCatalogSelection } from '@deepseek-ai/dsh-api-settings-controller/types'
import { ForkModelController } from '../src/index.ts'

class CatalogAdapter extends LlmAdapter {
  constructor(
    private readonly name: string,
    private models: readonly LlmModelInfo[],
  ) {
    super()
  }

  /** Replace the listing a later refresh must observe. */
  replaceModels(models: readonly LlmModelInfo[]): void {
    this.models = models
  }

  override providerInfo(provider: string): LlmProviderInfo {
    return { id: provider, name: this.name }
  }

  override listModels(): Promise<readonly LlmModelInfo[]> {
    return Promise.resolve(this.models)
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: model })
  }

  override async *stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    // These cases never enter provider streaming.
  }
}

/**
 * Mount both model controllers over the real LLM registry and an in-memory default.
 * @returns the context and the fork endpoints.
 */
async function boot() {
  const ctx = new Context()
  let selection: ModelCatalogSelection = { provider: 'deepseek-official', model: 'deepseek-chat' }
  await ctx.plugin(LlmRuntime)
  ctx.provide('agentDefaultModel', {
    currentSelection: () => selection,
    saveSelection: (next: ModelCatalogSelection) => { selection = next; return Promise.resolve() },
  } as never)
  await ctx.plugin(ModelController)
  await ctx.plugin(ForkModelController)
  return { ctx, models: ctx.get('forkModelController') as ForkModelController }
}

describe('fork model endpoints', () => {
  it('persists the deployment default without addressing a Session', async () => {
    const { ctx, models } = await boot()
    const dispose = ctx.llm.registerAdapter(['deepseek-official'], new CatalogAdapter('Official', [
      { provider: 'deepseek-official', id: 'deepseek-chat', name: 'Chat' },
      { provider: 'deepseek-official', id: 'deepseek-reasoner', name: 'Reasoner' },
    ]))
    const before = ctx.agentDefaultModel.currentSelection()
    const selected = await models.selectDefaultModel({
      provider: 'deepseek-official', model: 'deepseek-reasoner',
    })
    expect(selected.selected).toEqual({ provider: 'deepseek-official', model: 'deepseek-reasoner' })
    expect(ctx.agentDefaultModel.currentSelection()).toEqual(selected.selected)
    expect(before).not.toEqual(selected.selected)
    dispose()
  })

  it('refreshes every listing before describing the catalog', async () => {
    const { ctx, models } = await boot()
    const adapter = new CatalogAdapter('Official', [
      { provider: 'deepseek-official', id: 'deepseek-chat', name: 'Chat' },
    ])
    const dispose = ctx.llm.registerAdapter(['deepseek-official'], adapter)
    expect((await models.refreshModelCatalog()).groups[0]?.models.map(model => model.id)).toEqual(['deepseek-chat'])
    adapter.replaceModels([
      { provider: 'deepseek-official', id: 'deepseek-chat', name: 'Chat' },
      { provider: 'deepseek-official', id: 'deepseek-reasoner', name: 'Reasoner' },
    ])
    expect((await models.refreshModelCatalog()).groups[0]?.models.map(model => model.id))
      .toEqual(['deepseek-chat', 'deepseek-reasoner'])
    dispose()
  })
})
