/** Fork-only Remote endpoints on the existing `models` namespace. */

import { brandString } from '@deepseek-ai/dsh-brand'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { ModelCatalog, ModelCatalogSelection } from '@deepseek-ai/dsh-api-settings-controller/types'
import type {} from '@deepseek-ai/dsh-api-settings-controller'
import type {} from '@deepseek-ai/dsh-agent-default-model'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Fork-only endpoints on the `models` namespace. */
    forkModelController: ForkModelController
  }
}

/**
 * Endpoints this fork adds to the `models` namespace owned by the upstream controller.
 *
 * The Gateway resolves an endpoint by namespace and method across every Service, so a second
 * Service on the same namespace keeps the wire names `models/selectDefaultModel` and
 * `models/refreshModelCatalog` while the upstream controller keeps only its own endpoints.
 */
export class ForkModelController extends TypertRemoteService {
  /** Services this controller reads; `modelController` owns the catalog projection. */
  static inject = ['llm', 'agentDefaultModel', 'modelController']

  /**
   * @param ctx - Host context carrying the LLM registry and the deployment default.
   */
  constructor(ctx: Context) {
    super(ctx, 'forkModelController', { namespace: 'models' })
  }

  /**
   * Persist the deployment default model without addressing a Session.
   * @param request - provider, model, and optional reasoning effort.
   * @returns the normalized selection after the default is durable.
   */
  @Remote
  async selectDefaultModel(request: ModelCatalogSelection): Promise<{ selected: ModelCatalogSelection }> {
    const selected = {
      provider: request.provider,
      model: request.model,
      ...request.reasoningEffort === undefined
        ? {}
        : { reasoningEffort: brandString<ReasoningEffortId>(request.reasoningEffort) },
    }
    await this.ctx.llm.resolveCallConfig(selected)
    await this.ctx.agentDefaultModel.saveSelection(selected)
    return { selected: { ...selected } }
  }

  /**
   * Re-read every provider's model listing before describing the catalog.
   * @returns the refreshed provider-grouped catalog.
   */
  @Remote
  async refreshModelCatalog(): Promise<ModelCatalog> {
    await this.ctx.llm.refreshListings()
    return this.ctx.modelController.catalog()
  }
}

/**
 * The package default is the Service class itself.
 *
 * The Loader mounts a package by its default export, so this must stay a class with `inject`:
 * a named `apply()` would itself hold no service handles, and constructing the Service inside
 * it would read `ctx.llm` before Cordis has a fiber that declares the dependency.
 */
export default ForkModelController
