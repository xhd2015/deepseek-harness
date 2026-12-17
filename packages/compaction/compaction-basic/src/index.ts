/**
 * Basic replay-aware compaction backend.
 *
 * @module @deepseek-ai/dsh-compaction-basic
 */

import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { CompactionEngine, ManualCompactionError } from '@deepseek-ai/dsh-compaction'
import type { CompactionBudget, CompactionResult, CompactionTrigger } from '@deepseek-ai/dsh-compaction'
import type { EpochHeader, Session, SessionSeq } from '@deepseek-ai/dsh-session'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import { CONTEXT_WINDOW_EXCEEDED_CODE, LlmError } from '@deepseek-ai/dsh-llm'
import type { LlmCallConfig, LlmResolvedModelInfo } from '@deepseek-ai/dsh-llm'
import { assertNever } from '@deepseek-ai/dsh-util-values'
import type { Agent, ModelSelection, PreStepDecision } from '@deepseek-ai/dsh-agent'
import type { CommandId } from '@deepseek-ai/dsh-commands/types'
// Type-only: makes the optional sibling service available to `ctx.get()`.
import type {} from '@deepseek-ai/dsh-compaction-tool-result-pruner'
import { answeredRouteProjectionDefinition } from './answered-route.ts'
import type { AnsweredRoute } from './answered-route.ts'
import {
  resolveCompactSpec,
  resolveConfig,
  resolveTargetPolicy,
  TargetPressureConfigError,
} from './config.ts'
import {
  assertNoActiveCompaction,
  checkpointOnlyRangePrice,
  compactSurfaceRegion,
  retainTokensForSummarizerOnSurface,
  selectCompactableRange,
} from './region.ts'
import { summarizeWithLlm } from './summarizer.ts'
import type { SummarizationInput, SummaryResult, SummaryRoute } from './summarizer.ts'
import type {
  BasicCompactionConfig,
  ModelCompactPolicyConfig,
  ResolvedCompactSpec,
  ResolvedConfig,
  ResolvedTargetPolicy,
} from './types.ts'

export type {
  BasicCompactionConfig,
  CompactionPolicyConfig,
  ModelCompactPolicyConfig,
  ResolvedCompactSpec,
  ResolvedConfig,
  ResolvedRetention,
  ResolvedTargetPolicy,
} from './types.ts'

/** Detach a route that names both provider and model; any other value is no route. */
function completeRoute(route: { provider?: string; model?: string } | undefined): SummaryRoute | undefined {
  if (route?.provider === undefined || route.provider.length === 0
    || route.model === undefined || route.model.length === 0) return undefined
  return { provider: route.provider, model: route.model }
}

/**
 * The header a step on a newly selected route will request under, or undefined
 * when the selection keeps the latest durable route. The previous reasoning
 * effort never carries over; a previous output cap carries over only when the
 * caller set it, so the destination adapter materializes its own defaults.
 */
function switchedHeader(previous: EpochHeader | undefined, selection: Readonly<ModelSelection>): EpochHeader | undefined {
  if (previous === undefined || completeRoute(previous.config) === undefined) return undefined
  if (previous.config.provider === selection.provider && previous.config.model === selection.model) return undefined
  const config: LlmCallConfig = { ...previous.config, ...selection }
  if (selection.reasoningEffort === undefined) delete config.reasoningEffort
  if (previous.adapterDefaults?.maxTokens === true) delete config.maxTokens
  const header: EpochHeader = { ...previous, config }
  delete header.adapterDefaults
  return header
}

/** Resolve the exact provider/model durably routed for the latest request. */
function routedTarget(session: Session): SummaryRoute | undefined {
  return completeRoute(session.requestHeader()?.config)
}

/**
 * Explanation to offer when the destination model cannot be used. Every code
 * here comes from resolving the model the switch names — a model the provider
 * does not configure, a provider no adapter owns, a rejected configuration
 * entry, or metadata the adapter returned invalid — so the remedy is a
 * different model, never a larger context window.
 * @param code - failure code raised while resolving the destination model.
 * @returns the advice sentence, or `undefined` for every other failure.
 */
function switchTargetAdvice(code: string): string | undefined {
  switch (code) {
    case 'UNKNOWN_MODEL':
    case 'INVALID_CONFIG':
      return 'select a model this provider configures.'
    case 'NO_ADAPTER':
      return 'select a model from a provider this deployment serves.'
    case 'INVALID_MODEL_INFO':
    case 'INVALID_MODEL_CONTEXT':
    case 'INVALID_MODEL_MAX_TOKENS':
    case 'INVALID_MODEL_REASONING':
      return 'select another model for this provider.'
    default:
      return undefined
  }
}

/**
 * Report a destination that failed to resolve before any compaction work.
 * A recognized model-selection failure keeps its own code and explains the
 * model choice; any other lookup failure (transport, timeout, discovery)
 * keeps the switch-compaction code but says the capacity check did not run,
 * since no summary was attempted.
 * @param config - the proposed request route.
 * @param error - the failure raised while resolving that route.
 * @returns the error to surface for the failed switch.
 */
function switchResolutionFailure(config: LlmCallConfig, error: unknown): LlmError {
  const message = error instanceof Error ? error.message : String(error)
  const advice = error instanceof LlmError ? switchTargetAdvice(error.code) : undefined
  if (error instanceof LlmError && advice !== undefined) {
    return LlmError.fromFailure({
      ...error.failure,
      message: `Cannot switch to ${config.provider}/${config.model}: ${message}. `
        + `The previous request model is preserved; ${advice}`,
    }, { cause: error })
  }
  return new LlmError(
    `Cannot switch to ${config.provider}/${config.model}: cannot check the destination model's `
    + `capacity: ${message}. The previous request model is preserved; `
    + 'retry or select a model with a larger context window.',
    'MODEL_SWITCH_COMPACTION_FAILED',
    { cause: error },
  )
}

/**
 * Report a switch whose compaction phase failed: the destination resolved and
 * the switch was priced, but the history could not be brought below its
 * threshold (or the summary call itself failed).
 * @param config - the proposed request route.
 * @param error - the failure raised during compaction.
 * @returns the error to surface for the failed switch.
 */
function switchCompactionFailure(config: LlmCallConfig, error: unknown): LlmError {
  const message = error instanceof Error ? error.message : String(error)
  return new LlmError(
    `Cannot switch to ${config.provider}/${config.model}: context compaction failed: ${message}. `
    + 'The previous request model is preserved; retry or select a model with a larger context window.',
    'MODEL_SWITCH_COMPACTION_FAILED',
    { cause: error },
  )
}

/**
 * Output tokens the routed request reserves, which the provider charges to the
 * same window as the prompt. The effective envelope's own cap wins; otherwise
 * the adapter's per-request default, which the adapter materializes when that
 * envelope omits one. No declared cap means no reservation.
 */
function reservedCompletionTokens(header: EpochHeader, defaultMaxTokens: number | undefined): number {
  return header.config.maxTokens ?? defaultMaxTokens ?? 0
}

/**
 * Resolve the route that summarizes the conversation and selects its policy
 * override. The route that last answered already accepted this history; the
 * latest header may name a route whose only request overflowed.
 * @param agent - supplies the latest header and the live fallback options.
 * @param answered - route recorded on the latest assistant message; `null` before the first one.
 * @returns the first complete route among `answered`, the latest header, and the agent options.
 */
function conversationTarget(
  agent: Agent,
  answered: AnsweredRoute,
): SummaryRoute | undefined {
  return completeRoute(answered ?? undefined) ?? routedTarget(agent.session) ?? completeRoute(agent.options)
}

const thresholdRatioSchema = z.number()
const headroomTokensSchema = z.number().step(1).min(0)
const retainRatioSchema = z.number()
const retainTokensSchema = z.number().step(1).min(0)
const summarizationProviderSchema = z.string()
const summarizationModelSchema = z.string()
const maxTokensSchema = z.number().step(1).min(1)
const compactionRetriesSchema = z.number().step(1).min(0)
const maxOverflowRetriesSchema = z.number().step(1).min(0)

const modelPolicy: z<ModelCompactPolicyConfig> = z.object({
  provider: z.string().required(),
  model: z.string().required(),
  thresholdRatio: thresholdRatioSchema,
  headroomTokens: headroomTokensSchema,
  retainRatio: retainRatioSchema,
  retainTokens: retainTokensSchema,
  summarizationProvider: summarizationProviderSchema,
  summarizationModel: summarizationModelSchema,
  maxTokens: maxTokensSchema,
  compactionRetries: compactionRetriesSchema,
  maxOverflowRetries: maxOverflowRetriesSchema,
})

/**
 * Dependency-light compaction backend using `ctx.tokenMeter` for pressure,
 * retention, cited source events, and summary-convergence pricing.
 *
 * `summarize()` is the sole subclass customization hook; the replay and durable
 * mutation strategy stays fixed so every pricing decision uses the singleton
 * token meter.
 */
export class BasicCompactionEngine extends CompactionEngine {
  static inject = ['llm', 'tokenMeter', 'sessions', 'sessionProjections']

  static Config: z<BasicCompactionConfig> = z.object({
    thresholdRatio: thresholdRatioSchema,
    headroomTokens: headroomTokensSchema,
    retainRatio: retainRatioSchema,
    retainTokens: retainTokensSchema,
    summarizationProvider: summarizationProviderSchema,
    summarizationModel: summarizationModelSchema,
    maxTokens: maxTokensSchema,
    compactionRetries: compactionRetriesSchema,
    maxOverflowRetries: maxOverflowRetriesSchema,
    modelPolicies: z.array(modelPolicy),
    auto: z.boolean(),
  })

  /** Resolved and validated compaction configuration. */
  readonly config: ResolvedConfig

  private readonly warnedPressureConfigTargets = new Set<string>()
  private readonly warnedClippedHeadroomTargets = new Set<string>()
  private readonly overflowRetries = new WeakMap<Agent, number>()
  private readonly overflowAgents = new WeakMap<Session, Agent>()
  /** Registered at construction; `summarize()` awaits it, so no read precedes readiness. */
  private readonly answeredRoute: Promise<ProjectionHandle<AnsweredRoute>>

  constructor(ctx: Context, config: BasicCompactionConfig = {}) {
    super(ctx)
    this.config = resolveConfig(config)
    this.answeredRoute = this.ctx.sessionProjections.register(answeredRouteProjectionDefinition)
    if (this.config.auto) this._registerAutomaticCompaction()
  }

  /** Fail plugin activation when the answered-route projection cannot register. */
  protected async [Service.init](): Promise<void> {
    await this.answeredRoute
  }

  /**
   * Register between-step pressure, model-switch pressure, and request-overflow
   * recovery. Pressure and overflow dispatch through `compactIfNeeded`; a model
   * switch prices the step's selected route at pre-step, before the claimed
   * input is committed to the step. All summaries use `summarize`.
   */
  private _registerAutomaticCompaction(): void {
    const { ctx } = this
    const logResult = (result: CompactionResult, trigger: string): void => {
      ctx.logger.info(
        `compaction (${trigger}): shadowed ${result.shadowedSeqs.length} surface nodes `
        + `(seqs ${result.shadowedRange.start}-${result.shadowedRange.end}, `
        + `~${result.shadowedTokenCount} tokens)`,
      )
    }

    ctx.on('agent/pre-step', async (
      { agent, signal, modelSelection },
      next,
    ): Promise<PreStepDecision> => {
      if (signal.aborted) return next()
      const switched = switchedHeader(agent.session.requestHeader(), modelSelection)
      if (switched !== undefined) {
        // The step's route is fixed here, and the claimed input is still
        // recoverable: a failure returns it to the queue instead of losing it
        // behind `step/start`. The previous route summarizes the history.
        // Resolve the destination before pricing it, in its own failure scope:
        // a model this route does not serve is a model-selection failure, never
        // evidence that a summary ran. Only the compaction phase may claim a
        // compaction failure.
        let info: LlmResolvedModelInfo
        try {
          info = await this.ctx.llm.resolveModelInfo(switched.config.provider, switched.config.model, signal)
        } catch (error: unknown) {
          signal.throwIfAborted()
          throw switchResolutionFailure(switched.config, error)
        }
        try {
          const result = await this.compactPressure(agent, switched, signal, true, info)
          if (result !== null) logResult(result, 'model switch')
        } catch (error: unknown) {
          signal.throwIfAborted()
          throw switchCompactionFailure(switched.config, error)
        }
        return next()
      }
      try {
        const result = await this.compactIfNeeded(agent, 'pressure', signal)
        if (result !== null) logResult(result, 'step pressure')
      } catch (error: unknown) {
        if (error instanceof TargetPressureConfigError) {
          if (this.warnedPressureConfigTargets.has(error.targetKey)) return next()
          this.warnedPressureConfigTargets.add(error.targetKey)
        }
        const message = error instanceof Error ? error.message : String(error)
        ctx.logger.warn(`step compaction failed: ${message}; continuing the turn`)
      }
      return next()
    })
    ctx.on('agent/status', ({ agent, status }) => {
      if (status === 'idle') this.overflowRetries.delete(agent)
    })
    // A successful response starts a fresh overflow-recovery sequence even
    // when tool calls continue the same turn into another request.
    ctx.on('session/event', (session, event) => {
      if (event.type !== 'assistant/message') return
      const agent = this.overflowAgents.get(session)
      if (agent !== undefined) this.overflowRetries.delete(agent)
    })

    ctx.on('agent/request-error', async (
      { agent, failure, signal },
      next,
    ) => {
      if (failure.code !== CONTEXT_WINDOW_EXCEEDED_CODE || signal.aborted) return next()
      this.overflowAgents.set(agent.session, agent)
      const target = routedTarget(agent.session)
      if (target === undefined) return next()
      const policy = resolveTargetPolicy(this.config, target)
      const retries = this.overflowRetries.get(agent) ?? 0
      if (retries >= policy.maxOverflowRetries) return next()

      const generation = agent.session.surface.replaceGeneration
      let result: CompactionResult | null
      try {
        result = await this.compactIfNeeded(agent, 'context-overflow', signal)
      } catch (recoveryError: unknown) {
        const message = recoveryError instanceof Error ? recoveryError.message : String(recoveryError)
        // A model-free prune can land before later summary work fails. That
        // durable reduction is sufficient retry proof; do not discard it just
        // because the optional second phase threw. Cancellation still wins.
        // oxlint-disable-next-line typescript/no-unnecessary-condition -- the signal can abort while recovery is awaited.
        if (!signal.aborted && agent.session.surface.replaceGeneration > generation) {
          ctx.logger.warn(
            `context-overflow compaction failed after durable surface progress: ${message}; `
            + 'retrying from the replacement surface',
          )
          this.overflowRetries.set(agent, retries + 1)
          return { kind: 'retry' }
        }
        ctx.logger.warn(
          // oxlint-disable-next-line typescript/no-unnecessary-condition -- the signal can abort while recovery is awaited.
          `context-overflow compaction failed: ${message}; ${signal.aborted
            ? 'cancellation prevents retry'
            : 'preserving the original request error'}`,
        )
        return next()
      }
      // oxlint-disable-next-line typescript/no-unnecessary-condition -- the signal can abort while compaction is awaited.
      if (signal.aborted
        || agent.session.surface.replaceGeneration <= generation) return next()
      if (result !== null) logResult(result, 'context overflow recovery')
      this.overflowRetries.set(agent, retries + 1)
      return { kind: 'retry' }
    })
  }

  /**
   * Summarize the replayed conversation region through a direct one-shot
   * `ctx.llm.stream()` call whose prefix reuses the conversation's own system
   * prompt, tools, and messages so the provider's KV cache is not invalidated.
   * Without a configured summary target the call goes to the route recorded
   * on the latest assistant message, then the latest request header, then the
   * agent options. A model selected for a later request is not used.
   * Override this sole hook for a template or remote summarizer.
   * @param input - replayed conversation prefix (system, tools, and leading messages) to condense.
   * @param agent - supplies the session history, fallback model, and session id.
   * @param signal - optional cancellation forwarded to the adapter.
   * @returns safe text summary blocks and the exact auxiliary call envelope and output.
   */
  protected async summarize(
    input: SummarizationInput,
    agent: Agent,
    signal?: AbortSignal,
  ): Promise<SummaryResult> {
    const target = conversationTarget(agent, (await this.answeredRoute).stateOf(agent.session))
    const config = target === undefined
      ? this.config
      : resolveTargetPolicy(this.config, target)
    return summarizeWithLlm(this.ctx, config, input, agent, target, signal)
  }

  /**
   * Report once per routed target that the policy's headroom exceeds the slack
   * the threshold ratio leaves, so the effective headroom is smaller than the
   * configured value and the trigger starts above it.
   * @param targetKey - routed `provider/model` identity the warning is deduplicated by.
   * @param policy - target policy carrying the configured headroom and ratio.
   * @param spec - resolved budget whose effective headroom was clamped.
   */
  private warnClippedHeadroom(
    targetKey: string,
    policy: ResolvedTargetPolicy,
    spec: ResolvedCompactSpec,
  ): void {
    if (spec.headroomTokens >= policy.headroomTokens) return
    if (this.warnedClippedHeadroomTargets.has(targetKey)) return
    this.warnedClippedHeadroomTargets.add(targetKey)
    this.ctx.logger.warn(
      `compaction-basic: ${targetKey} headroomTokens ${policy.headroomTokens} exceeds the `
      + `${spec.headroomTokens}-token slack that thresholdRatio ${policy.thresholdRatio} leaves in `
      + `a ${spec.contextWindow}-token window reserving ${spec.reservedCompletionTokens} completion tokens; `
      + `pressure starts at ${spec.thresholdTokens} tokens`,
    )
  }

  /**
   * Compact for replayed step-boundary pressure or one provider-confirmed context
   * overflow. Both triggers price the latest durable routed request envelope;
   * overflow bypasses the pressure threshold and keeps only enough tail for the
   * summarizer request to fit in the routed context window.
   * @param agent - agent whose latest durable routed request is measured.
   * @param trigger - normal step-boundary pressure or context-overflow recovery.
   * @param signal - live turn cancellation signal forwarded to summarization.
   * @returns the latest summary compaction result, or `null` when no summary ran.
   */
  override async compactIfNeeded(
    agent: Agent,
    trigger: CompactionTrigger,
    signal: AbortSignal,
  ): Promise<CompactionResult | null> {
    const header = agent.session.requestHeader()
    if (header === undefined || routedTarget(agent.session) === undefined) return null
    switch (trigger) {
      case 'pressure':
        return this.compactPressure(agent, header, signal, false)
      case 'context-overflow': {
        // Keep enough recent tail that the summarizer request still fits in the
        // routed context window; a zero tail re-summarized the prior checkpoint.
        const prune = this.ctx.get('toolResultPruner')
        if (prune !== undefined) {
          prune.pruneSession(agent.session)
        }
        const measurement = this.ctx.tokenMeter.measure(agent.session)
        const range = selectCompactableRange(
          agent.session,
          measurement,
          await this.retainForSummarizer(agent, measurement, signal),
        )
        if (range === null) return null
        return this.compactRegion(range.start, range.end, agent, signal)
      }
      /* v8 ignore next -- closed-union exhaustiveness guard */
      default:
        assertNever(trigger, 'compaction trigger')
    }
  }

  /**
   * Price the proposed header; switch checks require history below its threshold.
   * @param resolved - destination metadata a caller already resolved, so a
   * switch prices the model it just checked instead of resolving it twice.
   */
  private async compactPressure(
    agent: Agent,
    header: EpochHeader,
    signal: AbortSignal,
    requireBelowThreshold: boolean,
    resolved?: LlmResolvedModelInfo,
  ): Promise<CompactionResult | null> {
    const target = header.config
    const policy = resolveTargetPolicy(this.config, target)
    const meter = this.ctx.tokenMeter
    let measurement = meter.measure(agent.session, header)
    const prune = this.ctx.get('toolResultPruner')
    const info = resolved ?? await this.ctx.llm.resolveModelInfo(target.provider, target.model, signal)
    assertNoActiveCompaction(agent.session, 'automatic pressure compaction')
    const targetKey = `${target.provider}/${target.model}`
    if (info.context === undefined) {
      throw new TargetPressureConfigError(
        targetKey,
        `compaction-basic: no context capacity for ${targetKey}; `
        + 'configure contextWindow on that adapter model',
      )
    }
    const spec = resolveCompactSpec(
      policy,
      info.context.contextWindow,
      reservedCompletionTokens(header, info.defaultMaxTokens),
    )
    if (measurement.totalTokens < spec.thresholdTokens) return null

    // Once pressure qualifies, land the model-free pass before choosing a
    // summary range, then remeasure through the singleton replay fold.
    if (prune !== undefined) {
      prune.pruneSession(agent.session)
      measurement = meter.measure(agent.session, header)
    }
    this.warnClippedHeadroom(targetKey, policy, spec)
    if (measurement.totalTokens < spec.thresholdTokens) return null

    const budget: CompactionBudget = {
      contextWindow: spec.contextWindow,
      reservedCompletionTokens: spec.reservedCompletionTokens,
      headroomTokens: spec.headroomTokens,
      thresholdTokens: spec.thresholdTokens,
      retainTokens: spec.retainTokens,
    }
    let result: CompactionResult | null = null
    for (let attempt = 0; attempt <= spec.compactionRetries; attempt += 1) {
      const range = selectCompactableRange(agent.session, measurement, spec.retainTokens)
      if (range === null) {
        if (result === null && !requireBelowThreshold) return null
        throw new Error(
          'no safe compaction range can reduce context below threshold '
          + `(${measurement.totalTokens} estimated tokens >= threshold ${spec.thresholdTokens})`,
        )
      }
      // A retry that can only re-summarize a prior checkpoint cannot close the
      // excess, so fail with the reason instead of spending another summary call.
      const excessTokens = measurement.totalTokens - spec.thresholdTokens
      const checkpointPrice = checkpointOnlyRangePrice(agent.session, measurement, range)
      if (checkpointPrice !== null && checkpointPrice <= excessTokens) {
        throw new Error(
          'compaction still above threshold: selected range is only a prior checkpoint '
          + `(${checkpointPrice} estimated tokens cannot close ${excessTokens} tokens `
          + `above threshold ${spec.thresholdTokens})`,
        )
      }
      result = await this.compactRegion(range.start, range.end, agent, signal, budget)
      measurement = meter.measure(agent.session, header)
      if (measurement.totalTokens < spec.thresholdTokens) return result
    }

    throw new Error(
      `compaction still above threshold after ${spec.compactionRetries + 1} compaction attempts `
      + `(${measurement.totalTokens} estimated tokens >= threshold ${spec.thresholdTokens})`,
    )
  }

  /**
   * Compact one inclusive positional range from the agent-owned surface using
   * the effective token meter for all retention and shrink pricing.
   * @param start - inclusive first surface-node seq.
   * @param end - inclusive last surface-node seq.
   * @param agent - owner of the target session, used by the summarizer.
   * @param signal - optional summarization cancellation signal.
   * @param budget - pressure budget that admitted an automatic trigger, recorded
   *   on `compaction/start`; absent for a manual range compaction.
   * @returns the successful durable compaction result.
   */
  override async compactRegion(
    start: SessionSeq,
    end: SessionSeq,
    agent: Agent,
    signal?: AbortSignal,
    budget?: CompactionBudget,
  ): Promise<CompactionResult> {
    return compactSurfaceRegion(
      this.regionDependencies(),
      agent.session,
      start,
      end,
      agent,
      { owner: 'current-turn', stability: 'whole-surface', ...budget === undefined ? {} : { budget } },
      signal,
    )
  }

  /**
   * Force one useful idle-session compaction below the pressure threshold,
   * retaining enough tail for the summarizer request to fit, and resolve only
   * after its standalone marker pair is durably checkpointed.
   * @param agent - idle agent whose next-turn admission this call reserves.
   * @param signal - cancellation scoped to this compaction request.
   * @param sourceCommandId - initiating command identity for presentation correlation.
   * @returns the committed result, or `null` when no safe useful range exists.
   */
  override compactNow(
    agent: Agent,
    signal: AbortSignal,
    sourceCommandId?: CommandId,
  ): Promise<CompactionResult | null> {
    signal.throwIfAborted()
    try {
      return agent.runMaintenance(async (agentSignal) => {
        const operationSignal = AbortSignal.any([agentSignal, signal])
        try {
          operationSignal.throwIfAborted()
          const measurement = this.ctx.tokenMeter.measure(agent.session)
          const range = selectCompactableRange(
            agent.session,
            measurement,
            this.retainFromProjectedWindow(agent.session, measurement),
          )
          if (range === null) return null
          return await compactSurfaceRegion(
            this.regionDependencies(),
            agent.session,
            range.start,
            range.end,
            agent,
            {
              owner: null,
              stability: 'selected-span',
              ...sourceCommandId === undefined ? {} : { sourceCommandId },
              flush: async () => {
                await this.ctx.sessions.flush(agent.session)
              },
            },
            operationSignal,
          )
        } catch (error: unknown) {
          if (agentSignal.aborted && operationSignal.reason === agentSignal.reason) {
            throw new ManualCompactionError(
              'cancelled',
              'manual compaction was cancelled',
              { cause: error },
            )
          }
          operationSignal.throwIfAborted()
          throw error
        }
      })
    } catch (error: unknown) {
      throw new ManualCompactionError(
        'busy',
        'manual compaction requires an idle agent with no waking queued work',
        { cause: error },
      )
    }
  }

  /**
   * Retain budget from the projected context window, or `0` when none is known.
   * @param session - session whose `contextPressure` projection is read.
   * @param measurement - current conversation-meter totals.
   */
  private retainFromProjectedWindow(
    session: Session,
    measurement: Parameters<typeof retainTokensForSummarizerOnSurface>[1],
  ): number {
    const contextWindow = this.ctx.get('sessionProjections')
      ?.getProjections(session).values.contextPressure?.contextWindow
    if (typeof contextWindow !== 'number' || !Number.isInteger(contextWindow) || contextWindow <= 0) {
      return 0
    }
    return retainTokensForSummarizerOnSurface(session, measurement, contextWindow)
  }

  /**
   * Retain enough recent tail that the shadowed prefix plus the request envelope
   * still fit in the routed context window for the summarizer call.
   * @param agent - supplies the durable route or AgentOptions fallback.
   * @param measurement - current conversation-meter totals.
   * @param signal - forwarded to model-info resolution when no window is logged.
   * @returns `0` when no capacity is known, otherwise the summarizer-fit retain budget.
   */
  private async retainForSummarizer(
    agent: Agent,
    measurement: Parameters<typeof retainTokensForSummarizerOnSurface>[1],
    signal: AbortSignal,
  ): Promise<number> {
    const projectedWindow = this.ctx.get('sessionProjections')
      ?.getProjections(agent.session).values.contextPressure?.contextWindow
    if (typeof projectedWindow === 'number' && Number.isInteger(projectedWindow) && projectedWindow > 0) {
      return retainTokensForSummarizerOnSurface(agent.session, measurement, projectedWindow)
    }
    const target = routedTarget(agent.session) ?? conversationTarget(agent, (await this.answeredRoute).stateOf(agent.session))
    if (target === undefined) return 0
    try {
      const context = (await this.ctx.llm.resolveModelInfo(target.provider, target.model, signal)).context
      if (context === undefined) return 0
      return retainTokensForSummarizerOnSurface(agent.session, measurement, context.contextWindow)
    } catch (error: unknown) {
      // Unlisted routes have no adapter capacity; overflow still force-compacts.
      void error
      return 0
    }
  }

  /** Bind the effective token meter and dynamically dispatched summarizer hook. */
  private regionDependencies(): Parameters<typeof compactSurfaceRegion>[0] {
    return {
      meter: this.ctx.tokenMeter,
      summarize: (input, owner, abort) => this.summarize(input, owner, abort),
      recover: (error, agent, sourceEventSeqs, signal) => this.ctx.waterfall('compaction/summary-error', {
        session: agent.session,
        sourceEventSeqs,
        error,
        ...signal === undefined ? {} : { signal },
      }, () => false),
    }
  }
}

export default BasicCompactionEngine
