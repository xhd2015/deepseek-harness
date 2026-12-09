/**
 * Thinking-cap auto-continue as a standalone plugin.
 *
 * It owns the per-Session policy fold and follows up a reasoning-only `max-tokens`
 * stop from the documented `agent/turn-stopping` event, so no loop package has to
 * import this one.
 *
 * @module @deepseek-ai/dsh-auto-continue
 */

import { Service } from '@deepseek-ai/cordis'
import type { Context } from '@deepseek-ai/cordis'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import {
  installThinkingCapAutoContinueListener,
  thinkingCapAutoContinueProjectionDefinition,
  type ThinkingCapAutoContinueState,
} from './thinking-cap-auto-continue.ts'

export {
  THINKING_CAP_AUTO_CONTINUE_LIMIT,
  THINKING_CAP_AUTO_CONTINUE_TEXT,
  applyThinkingCapAutoContinue,
  createThinkingCapAutoContinueMessage,
  isThinkingCapStop,
  shouldFollowupThinkingCap,
  thinkingCapAutoContinueProjectionDefinition,
  type ThinkingCapAutoContinueState,
} from './thinking-cap-auto-continue.ts'

/**
 * Registers the auto-continue projection and its turn-stopping listener.
 *
 * The projection key `thinkingCapAutoContinue` is the wire name clients already
 * read, so it must keep its `stateVersion` and wire view wherever it is registered.
 */
export default class ThinkingCapAutoContinue extends Service {
  static inject = ['sessionProjections', 'agents']

  private handle!: ProjectionHandle<ThinkingCapAutoContinueState>

  /**
   * @param ctx - Host context carrying Session projections and the Agent registry.
   */
  constructor(ctx: Context) {
    super(ctx, 'thinkingCapAutoContinue')
  }

  protected async [Service.init](): Promise<void> {
    const ctx = this.ctx
    this.handle = await ctx.sessionProjections.register(thinkingCapAutoContinueProjectionDefinition)
    ctx.effect(
      () => installThinkingCapAutoContinueListener(ctx, this.handle),
      'thinkingCapAutoContinue.turnStopping()',
    )
  }
}
