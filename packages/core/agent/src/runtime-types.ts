/**
 * Public agent types and live-runtime events. Durable transcript facts and
 * turn/step boundaries remain `@deepseek-ai/dsh-session` events.
 *
 * @module @deepseek-ai/dsh-agent
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Branded } from '@deepseek-ai/dsh-brand'
import type { Scoped } from '@deepseek-ai/dsh-scope'
import type {
  FinishReason, LlmAttemptId, LlmCallConfig, MessageId, ReasoningEffortId, ResolvedRetryPolicy, StreamChunk, TokenUsage,
} from '@deepseek-ai/dsh-llm'
import type { AgentCancelCause, Session, SessionSeq, UserMessage } from '@deepseek-ai/dsh-session'
export type { AgentCancelCause } from '@deepseek-ai/dsh-session'
import type { Agent, InboxTarget, ModelSelection } from './types.ts'
export type { Agent } from './types.ts'

/** Unique identity of one active blocking pause on a live agent. */
export type AgentPauseId = Branded<'AgentPauseId'>
import type {} from '@deepseek-ai/dsh-system-prompt'
declare module '@deepseek-ai/dsh-system-prompt' {
  interface AssembleContext {
    /** Agent for this assembly; absent on diagnostics. When present, `scope` must identify the same agent. */
    agent?: Agent
    /** Captured step selection, retained across retries; omitted effort uses adapter defaults. Absent outside agent steps. */
    modelSelection?: Readonly<ModelSelection>
  }
}

/**
 * Merge-extensible agent options. Route fields may be live accessors until the
 * Session records a selection or request; step preparation captures their value.
 * Persona belongs to system-prompt sections.
 */
export interface AgentOptions {
  /** Provider route (must have a registered adapter at call time). */
  provider?: string
  /** Model id interpreted by the selected provider adapter. */
  model?: string
  /** Adapter-owned reasoning effort for the selected provider/model route. */
  reasoningEffort?: ReasoningEffortId | undefined
  /** Maximum output tokens for each conversation-model request. */
  maxTokens?: number
}

/** Options for {@link Agent.cancel}. */
export interface CancelOptions {
  /**
   * Preserve queued and steering inbox items instead of discarding them. The
   * active turn is still aborted, but un-started and pending work survives for a
   * later turn and no canceled inbox splice is logged.
   */
  keepInbox?: boolean | undefined
}

/** Agent-owned access to the model choice for future steps. */
export interface Model {
  /**
   * Resolve the choice for the next step to begin preparation. Recorded choices
   * take precedence over the last request and then the Agent's live options.
   * This read neither starts a step nor changes an already-prepared step.
   * @returns a detached choice, or undefined when no source names both provider and model.
   */
  current(): Readonly<ModelSelection> | undefined

  /**
   * Replace the next step's complete selection. Omitted effort follows adapter
   * defaults without inheriting a previous effort or resolving defaults here.
   * An equal recorded choice is a no-op; an options-only fallback is
   * always recorded. Callers own model availability and capability validation.
   * The append uses the Session's existing persistence and failure guarantees.
   * @param selection - complete provider, model, and optional explicit effort.
   */
  select(selection: Readonly<ModelSelection>): void
}

/** Agent-owned access to pending work; concrete storage belongs to the driver. */
export interface Inbox {
  /** Prompts awaiting individual turns. */
  readonly nextTurn: readonly UserMessage[]
  /** Input awaiting the next step boundary. */
  readonly nextStep: readonly UserMessage[]

  /** Durably cancel all pending input, clearing next-step before next-turn. */
  clear(): void

  /**
   * Append one message to a pending list.
   * @param target - pending list to extend.
   * @param message - message to append.
   */
  append(target: InboxTarget, message: UserMessage): void

  /**
   * Prepend one message to a pending list.
   * @param target - pending list to extend.
   * @param message - message to prepend.
   */
  prepend(target: InboxTarget, message: UserMessage): void

  /**
   * Replace one pending message in place.
   * @param messageId - identity of the pending message to replace.
   * @param newMessage - replacement message.
   * @returns whether the message was still pending.
   */
  replace(messageId: MessageId, newMessage: UserMessage): boolean

  /**
   * Remove one pending message.
   * @param messageId - identity of the pending message to remove.
   * @returns whether the message was still pending.
   */
  remove(messageId: MessageId): boolean

  /**
   * Apply standard splice semantics and durably record the normalized result.
   * @param target - pending list to mutate.
   * @param start - splice position.
   * @param deleteCount - maximum number of messages to remove.
   * @param inserted - messages to insert at the resolved position.
   * @returns messages removed by the splice.
   */
  splice(
    target: InboxTarget,
    start: number,
    deleteCount: number,
    inserted: UserMessage[],
  ): UserMessage[]
}

/**
 * An agent's lifecycle state, emitted on every transition as `agent/status`:
 * `idle` means no driver is active; `running` begins when waking input starts
 * cancellable pre-step processing and lasts while the driver drains,
 * closes, or checkpoints turns. Disposal removes the agent from its registry;
 * it is not a third observable status.
 */
export type AgentStatus = 'idle' | 'running'

/** Whether and with which messages the loop enters a proposed step. */
export type PreStepDecision =
  | { kind: 'reject' }
  | {
    kind: 'enter'
    messages: UserMessage[]
    /** Start a distinct model-message series before this step's admitted messages. */
    startsRequestSeries?: true
  }

/**
 * Action returned by a listener that decides what follows one finished model-request attempt.
 * With `beforeResend`, the loop logs the discarded attempt, awaits the callback, and then
 * sends the request again; a rejection fails the turn. The callback does not run once the
 * turn is cancelled.
 */
export type RequestFinishAction = { kind: 'retry'; beforeResend?: () => Promise<void> } | undefined

/** One finished model-request attempt, as `agent/request-finish` listeners receive it. */
export interface RequestFinishPayload {
  /** The agent whose request finished. */
  agent: Agent
  /** The turn containing the request. */
  turn: number
  /** The step containing the finished attempt. */
  step: number
  /** The attempt's id in `agent/assistant-stream` frames. */
  attemptId: LlmAttemptId
  /** The call config the loop sent the request with, as logged in its `request/header`. */
  config: Readonly<LlmCallConfig>
  /** The finish reason; `error` and `aborted` carry the failure normalized at the final adapter boundary. */
  reason: FinishReason
  /** The usage the adapter reported for the attempt; absent when it reported none. */
  usage?: Readonly<TokenUsage>
  /** When the loop handed the request to the `llm` service, in epoch milliseconds. */
  startTime: number
  /** When the loop finished reading the response stream, in epoch milliseconds; never before `startTime`. */
  endTime: number
  /** The policy of the adapter registration that served the request. */
  retryPolicy: ResolvedRetryPolicy | undefined
  /** The turn abort signal. */
  signal: AbortSignal
}

/** Why a session lifecycle began; seeded creates are `startup`, while persisted loads are `resume`. */
export type SessionStartSource = 'startup' | 'resume' | 'clear' | 'compact'

/** One process-local live assistant streaming publication. */
export type AssistantStreamFrame =
  | {
    readonly type: 'start'
    readonly attemptId: LlmAttemptId
    /** Monotone within one attached Agent lifecycle; replacement restarts at 1. */
    readonly revision: number
    readonly turn: number
    readonly step: number
  }
  | {
    readonly type: 'chunk'
    readonly attemptId: LlmAttemptId
    readonly revision: number
    /** Dense zero-based position within the attempt. */
    readonly index: number
    /** Safe-integer timestamp reused by the durable embedded stream. */
    readonly time: number
    readonly chunk: StreamChunk
  }
  | {
    readonly type: 'end'
    readonly attemptId: LlmAttemptId
    readonly revision: number
    /** Number of chunk frames emitted by this attempt. */
    readonly index: number
    /** Durable settlement committed before this notification, or live abandonment without one. */
    readonly outcome:
      | {
        readonly kind: 'committed'
        readonly eventType: 'assistant/message' | 'assistant/attempt'
        readonly seq: SessionSeq
      }
      | { readonly kind: 'abandoned' }
  }

declare module './types.ts' {
  interface Agent {
    /** Route fallback and output controls; live accessors apply until the Session records a selection or request. */
    readonly options: AgentOptions
    /** The live session this agent drives; its log is the durable source of truth. */
    readonly session: Session
    /** Agent-owned access to durable model selection for future steps. */
    readonly model: Model
    /** Agent-owned access to durable pending work. */
    readonly inbox: Inbox
    /** The current lifecycle state, mirrored on every `agent/status` transition. */
    readonly status: AgentStatus
    /** Agent-scoped context; its contributions are agent-local, unwind on disposal, and reject registration afterward. */
    readonly ctx: Context

    /**
   * Clear queued and steering work — unless `keepInbox` — and abort the active
   * turn or between-turn task. The first cause wins for that activity. With no
   * active activity, cancellation is a no-op and does not arm later work.
   * Queue-write failures still abort the activity and propagate to the caller.
   * @param cause - the stable caller intent carried by the active operation signal.
   * @param options - cancellation options; `keepInbox` preserves pending work.
   */
    cancel(cause: AgentCancelCause, options?: CancelOptions): void

    /**
   * Suspend the live turn without ending the session: the stream is aborted,
   * the partial output is kept out of model-visible history, and the turn
   * closes with the `paused` hook reason. Pending inbox work is kept.
   * @returns whether a live turn was suspended.
   */
    pause(): boolean

    /**
   * Continue a paused session with no new input. The model sees the durable
   * history as it stood before the stream was cut, and no user message is
   * inserted for the continuation.
   * @returns whether a paused session was resumed.
   */
    resumePaused(): boolean

    /**
   * Resolve after the current whole-agent activity reaches quiescence. This
   * follows replacement work started before the observed driver retires,
   * but does not identify the settlement of any particular message.
   * @returns fulfillment after no active driver or maintenance task remains.
   */
    whenIdle(): Promise<void>

    /**
   * Run one non-turn maintenance task from the true idle phase. The task starts
   * synchronously after claiming that phase; later waking input remains in the
   * inbox until the task settles, while public status stays `idle`.
   * `whenIdle()` follows both the task and any waking work released behind it.
   * @param task - operation whose fulfillment or rejection is preserved, with a signal aborted by {@link cancel}.
   * @throws synchronously when turn-driving or another maintenance task already owns the agent.
   * @returns the task promise.
   */
    runMaintenance<T>(task: (signal: AbortSignal) => Promise<T>): Promise<T>

    /**
     * Wake the driver to consume already-pending inbox input in order without
     * inserting a new message. Latches behind an active maintenance task or
     * aborting turn so pending work runs once the agent converges to idle;
     * no-op when the inbox is empty or the agent is disposed.
     */
    wake(): void

    /**
   * Route identified input to an inbox boundary and optionally wake the driver.
   * Waking input submitted after active cancellation is queued for the next
   * turn and runs when the aborted activity converges to idle; a `disposed`
   * cancel leaves it parked. A wake submitted while already idle always opens
   * its turn boundary, even when its message is cleared before the driver
   * claims ([driver wake convergence](../../agent-loop/src/agent.ts)).
   * @param message - identified content and the source that supplied it.
   * @param target - the preferred next-turn or next-step inbox boundary.
   * @param wakeup - whether delivery may wake the driver.
   */
    send(message: UserMessage, target: InboxTarget, wakeup: boolean): void

    /**
   * Queue an ordinary follow-up turn and wake the driver. The item becomes the
   * sole ordinary message of its own turn.
   * @param message - identified prompt content and the source that supplied it.
   */
    followup(message: UserMessage): void

    /**
   * Submit steering for the nearest step. An idle driver starts a turn;
   * a running driver consumes it at its next step boundary.
   * A rejected step leaves steering parked in the inbox until the next
   * wake; cancellation or disposal may discard pending steering.
   * @param message - identified steering content and the source that supplied it.
   */
    steer(message: UserMessage): void

    /**
   * Queue model-facing context for the next pre-step without waking the
   * driver. A running driver claims it at the nearest later step boundary;
   * idle drivers leave it pending until follow-up or steering
   * wakes them. It may miss a request whose pre-step already claimed its
   * batch. Cancellation or disposal may discard pending context.
   * @param message - identified injected context and the source that supplied it.
   */
    inject(message: UserMessage): void

    /**
     * Inject one batch of transcript events and make the driver act on them.
     *
     * The whole batch lands in a single `Session.append` call: one contiguous
     * seq run, one durability commit, all-or-nothing. Nothing goes through the
     * inbox, so `user` messages keep their authored position inside the batch
     * instead of arriving at a step boundary.
     *
     * After the commit the driver is told there is work to do even though the
     * inbox is untouched: an idle agent opens a turn, a running agent takes one
     * more step. That is what makes "inject, then run" one call rather than an
     * inject followed by a queued prompt.
     * @param messages - ordered batch; each entry is a `user`, `thinking`
     * (reasoning) or `assistant` (text) transcript event.
     * @returns the committed seqs in batch order, and whether a run was started.
     * Optional: a test double or a foreign driver may not implement batch
     * injection at all, and callers must degrade explicitly rather than assume
     * it exists. The shipped loop driver always provides it.
     * @throws when the batch is empty, a text is blank, or an assistant event
     * has no provider/model route.
     */
    injectBatch?(messages: readonly InjectedMessage[]): InjectedBatchResult

    /**
     * Commit one batch of changes to already-produced messages as a single
     * transcript event, then let the driver act on the edited history.
     *
     * The commit is the transaction: a change that names no current surface
     * message throws before anything is written. Message identity is preserved,
     * so a client keyed by seq keeps its rows.
     * @param edits - ordered rewrites and removals.
     * @param options - whether an idle driver starts a turn on the edited history.
     * @returns the committed record seq and whether a run was started.
     * @throws when the batch is empty, a rewrite is blank, or a removal is
     * malformed.
     */
    editBatch?(edits: readonly InjectedMessageEdit[], options?: InjectedEditOptions): InjectedEditResult
  }
}

/** One transcript event requested through {@link AgentRuntime.injectBatch}. */
export type InjectedMessageKind = 'user' | 'thinking' | 'assistant' | 'tool-call' | 'tool-result'

/** A batch entry that carries model-visible text. */
export interface InjectedTextMessage {
  readonly kind: 'user' | 'thinking' | 'assistant'
  readonly text: string
}

/**
 * A batch entry that asserts the model called a tool.
 *
 * `arguments` is the raw JSON string the model would have produced, exactly as
 * `tool/call` stores it: unparsed, so an injected call and a real one are
 * indistinguishable to every reader.
 */
export interface InjectedToolCall {
  readonly kind: 'tool-call'
  /** Tool name, as the registry knows it. */
  readonly tool: string
  /** Raw JSON argument object text. */
  readonly arguments: string
}

/**
 * A batch entry that asserts a tool returned a result.
 *
 * `call` names the call this answers: either a seq from the same batch (a
 * `tool-call` entry already listed) or an existing call seq in the session. The
 * pairing is validated before anything is committed, because a result that
 * answers no call makes the next request invalid at the provider rather than at
 * the log.
 */
export interface InjectedToolResult {
  readonly kind: 'tool-result'
  /** Call seq this result answers. */
  readonly call: SessionSeq
  /** Model-visible result text. */
  readonly text: string
  /** Whether the call failed; absent means success. */
  readonly isError?: boolean
}

/**
 * One entry of an injected batch. `thinking` becomes an assistant message
 * carrying a reasoning block, `assistant` an assistant message carrying text,
 * `user` an ordinary user message, and the two tool forms assert one call and
 * its result.
 */
export type InjectedMessage = InjectedTextMessage | InjectedToolCall | InjectedToolResult

/** One change to an already-produced message. */
export type InjectedMessageEdit =
  | {
    /** Surface node being rewritten; the node keeps this seq. */
    readonly seq: SessionSeq
    /** Replacement message text. */
    readonly text: string
  }
  | {
    /** Surface node removed from model history; the node keeps this seq. */
    readonly seq: SessionSeq
    readonly deleted: true
  }

/** What an edit batch committed, and whether it woke the driver. */
export interface InjectedEditResult {
  /** Seq of the committed `message/edit` record. */
  readonly seq: SessionSeq
  /** Whether the driver will act on the edited history without another call. */
  readonly started: boolean
}

/**
 * How an edit batch reaches a driver that is not already running.
 *
 * A rewrite is normally followed by the model reading the new history, which is
 * why an idle driver is woken by default. Withdrawal is the opposite intent: the
 * reader removes a message and does not want a turn to open on what is left, so
 * it passes `wake: false` and the commit stays a history change only.
 */
export interface InjectedEditOptions {
  /** Whether an idle driver starts a turn on the edited history. Defaults to true. */
  readonly wake?: boolean
}

/** What an injected batch committed, and whether it woke the driver. */
export interface InjectedBatchResult {
  /**
   * Committed event seqs, in batch order.
   *
   * A batch can produce more events than it has entries: a `tool-result` entry
   * commits one surface event, while a `tool-call` commits a log-only event that
   * never appears on the surface. Callers that need to address a specific entry
   * read {@link callSeqs} or {@link resultSeqs}.
   */
  readonly seqs: readonly SessionSeq[]
  /** Seqs of committed `tool/call` events, in batch order. */
  readonly callSeqs: readonly SessionSeq[]
  /** Seqs of committed `tool/result` events, in batch order. */
  readonly resultSeqs: readonly SessionSeq[]
  /** Whether the driver will act on the batch without another call. */
  readonly started: boolean
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    // ---- lifecycle ----
    /**
     * An entered agent is ready for per-agent initialization after factory setup.
     * Listeners run in order and are awaited before creation resolves. AgentLoop
     * holds queued input until all listeners finish. A throw or rejection fails
     * creation and skips later listeners. Disposal retains the scope and session
     * until dispatch settles; listeners must not await agent.whenIdle() or their
     * own owner's disposal.
     * @param payload.agent - the newly registered agent with its live session and completed setup.
     * @param payload.source - fresh creation, resume, clear, or compaction source.
     * @param payload.signal - factory initialization cancellation signal, when provided.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode serial
     */
    'agent/created'(this: Scoped<Agent>, payload: { agent: Agent; source: SessionStartSource; signal?: AbortSignal }): undefined | Promise<undefined>
    /**
     * An agent left the registry; AgentLoop emits this after driver quiescence
     * and scoped-registration unwind, but before session detachment. Custom
     * registry users own their driver-ordering contract.
     * @param payload.agent - the exact agent removed from the registry.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode emit
     */
    'agent/disposed'(this: Scoped<Agent>, payload: { agent: Agent }): void
    /**
     * Agent status changed (`idle` ⇄ `running`). A waking delivery enters
     * `running` synchronously after reserving cancellation; `idle` means no
     * driver remains scheduled or active.
     * @param payload.agent - the agent whose status flipped.
     * @param payload.status - the status just entered (the transition's destination).
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode emit
     */
    'agent/status'(this: Scoped<Agent>, payload: { agent: Agent; status: AgentStatus }): void
    /**
     * One blocking wait began on a live agent (for example, awaiting an
     * approval decision or user answer during a turn or maintenance run).
     * Multiple waits may overlap concurrently; each is paired by `agent/resumed`
     * with the same `id` when that wait settles, aborts, or expires.
     * @param payload.agent - the live agent blocked by the wait.
     * @param payload.id - unique identity of this pause, paired with `agent/resumed`.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode emit
     */
    'agent/paused'(this: Scoped<Agent>, payload: { agent: Agent; id: AgentPauseId }): void
    /**
     * One blocking wait previously announced by `agent/paused` ended (settled,
     * aborted, or timed out). Other overlapping waits on the same agent may
     * still be active.
     * @param payload.agent - the agent whose blocking wait ended.
     * @param payload.id - identity of the pause that ended.
     * @param payload.cancelled - true when the wait ended because its cancellation signal aborted.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode emit
     */
    'agent/resumed'(this: Scoped<Agent>, payload: { agent: Agent; id: AgentPauseId; cancelled?: boolean }): void
    /**
     * One message entered the live inbox.
     * @param payload.agent - the agent whose inbox changed.
     * @param payload.message - the inserted message.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode emit
     */
    'agent/inbox/inserted'(this: Scoped<Agent>, payload: { agent: Agent; message: UserMessage }): void
    /**
     * One message left the inbox inside its open turn. If the proposed step
     * is rejected, the claimed message ends here: it is neither discarded nor
     * re-emitted as a user/message, and the turn closes without a step.
     * @param payload.agent - the agent whose inbox changed.
     * @param payload.message - the claimed message.
     * @param payload.turn - the owning turn.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode emit
     */
    'agent/inbox/claimed'(this: Scoped<Agent>, payload: { agent: Agent; message: UserMessage; turn: number }): void
    /**
     * One message was discarded from the live inbox.
     * @param payload.agent - the agent whose inbox changed.
     * @param payload.message - the discarded message.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode emit
     */
    'agent/inbox/discarded'(this: Scoped<Agent>, payload: { agent: Agent; message: UserMessage }): void
    // ---- the machine's extension points ----
    /**
     * Reject a proposed step or replace the messages that enter it. Calling
     * `next()` preserves the current messages.
     * @param payload.agent - the agent proposing the step.
     * @param payload.messages - messages removed from the inbox for this step.
     * @param payload.turn - the turn that will own the step.
     * @param payload.step - the step proposed by the loop.
     * @param payload.signal - the current turn's cancellation signal.
     * @param payload.modelSelection - captured step selection, retained across retries; omitted effort uses adapter defaults.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode waterfall
     */
    'agent/pre-step'(this: Scoped<Agent>, payload: { agent: Agent; messages: UserMessage[]; turn: number; step: number; signal: AbortSignal; modelSelection: Readonly<ModelSelection> }, next: () => Promise<PreStepDecision>): Promise<PreStepDecision>
    /**
     * Replace the frozen call configuration. `await next()` yields the config
     * the machine would use (the step's model selection with agent options on
     * the first request, the logged header's controls afterwards); a
     * replacement may adjust controls but must keep the provider, model, and
     * reasoning effort selection. On step admission,
     * this runs after assembly and `step/start`, before the system prompt and
     * accepted user batch are committed. Cancellation here or during subsequent
     * `prepareCall()` resolution commits neither. The prepared call capability
     * governs prompt admission. Model-visible content must use logged channels;
     * this waterfall cannot mutate messages.
     * @deprecated Retained for existing listeners; do not add new listeners.
     * Use agent.model.select() before step preparation for model and reasoning
     * choices, and AgentOptions.maxTokens for the output cap. Other per-request
     * control overrides have no replacement API.
     * @param payload.agent - the agent making the model call.
     * @param payload.turn - the open turn number.
     * @param payload.step - the step whose request this is.
     * @param payload.signal - the current turn's explicit abort signal.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode waterfall
    */
    'agent/request'(this: Scoped<Agent>, payload: { agent: Agent; turn: number; step: number; signal: AbortSignal }, next: () => Promise<LlmCallConfig>): Promise<LlmCallConfig>
    /**
     * Decide what follows one finished model-request attempt, whatever its
     * finish reason. A listener returns `{ kind: 'retry' }` without calling
     * `next()` to make the loop discard the attempt and send the step's request
     * again, or calls `next()` to delegate. Session changes that the resent
     * request depends on, such as a compaction, go in the action's
     * `beforeResend` when the attempt did not fail, so that the log keeps the
     * discarded attempt ahead of them. With the default `undefined`, a
     * failed attempt (`error` or `aborted`) ends the step with its failure and
     * any other attempt becomes the step's assistant message. A failed attempt
     * is already logged as `assistant/attempt` when listeners run; any other
     * attempt is logged only after they return. Until then, cancelling the turn
     * keeps its text and reasoning as an interrupted `assistant/message`, and a
     * listener that throws makes the loop log it as `assistant/attempt` and
     * fail the turn with that error.
     * @param payload - the finished attempt and the turn abort signal.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode waterfall
     */
    'agent/request-finish'(this: Scoped<Agent>, payload: RequestFinishPayload, next: () => Promise<RequestFinishAction>): Promise<RequestFinishAction>
    /**
     * Process-local assistant-stream publication. Chunk frames are transient;
     * the loop appends one final v2 `assistant/message` or `assistant/attempt`
     * with the same stream before a committed end frame.
     * @param payload.agent - the agent whose attempt produced the frame.
     * @param payload.frame - one ordered start, chunk, or end publication.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode emit
     */
    'agent/assistant-stream'(this: Scoped<Agent>, payload: { agent: Agent; frame: AssistantStreamFrame }): void
    /**
     * The turn is about to close: the model owes no response (no live tool
     * calls, no fresh steering). Awaited before the boundary commits — a
     * listener that objects steers (`agent.steer(...)`) and the machine
     * re-reads its inbox: fresh steering runs another step, none closes the
     * turn. Data decides, so listener order cannot change the outcome. The
     * inverse control (stop a tool loop early) is data too: a tool result
     * carrying `concludesTurn` ends the turn at its step. The conclusion
     * never short-circuits already-submitted next-step work: same-step
     * `additionalContexts` or racing steering still runs, and the turn
     * closes only when that inbox drains.
     * @param payload.agent - the agent whose turn is at its stop boundary.
     * @param payload.turn - the turn about to close.
     * @param payload.signal - the current turn's explicit abort signal.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode serial
     */
    'agent/turn-stopping'(this: Scoped<Agent>, payload: { agent: Agent; turn: number; signal: AbortSignal }): Promise<void> | void
    // ---- error notifications (emit) ----
    /**
     * A step or turn errored. The machine reports a failure here even when
     * the error has no in-turn position for a durable record.
     * @param payload.agent - the agent whose turn errored.
     * @param payload.turn - the turn in which the failure surfaced.
     * @param payload.step - the step at which the failure surfaced.
     * @param payload.error - the failure, verbatim.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @mode emit
     */
    'agent/error'(this: Scoped<Agent>, payload: { agent: Agent; turn: number; step: number; error: unknown }): void
  }
}
