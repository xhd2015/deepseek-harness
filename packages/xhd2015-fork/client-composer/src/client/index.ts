/**
 * Composer draft mirroring, mounted as its own client plugin.
 *
 * It contributes one headless entry to the composer dock, so no conversation or
 * chat package imports it. The entry receives the Session identity and the
 * composer's standard input hooks and actions from the slot, then keeps that
 * Session's draft synchronized with the Host draft API.
 *
 * @module @deepseek-ai/dsh-client-composer
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/remote'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { AppendDraftQuery } from './append-draft-query.ts'
import { DraftMirrorDock } from './DraftMirrorDock.tsx'
import { DraftMirror } from './mirror.ts'
import { DICTIONARIES, NS, type DraftKey } from './locale.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** The composer draft-mirroring copy. */
    'client-composer': DraftKey
  }
}

/** Namespace whose dictionaries this plugin registers. */
export const name = NS

/** Services this plugin reads; the transport arrives through `remote.session`. */
export const inject = ['slots', 'remote', 'locale']

/**
 * Install the draft mirror and its headless composer entry.
 * @param ctx - Client root Context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, DICTIONARIES), 'client-composer: dictionaries')

  const remote = ctx.get('remote')?.session
  if (remote === undefined) throw new Error('client-composer: the remote service is unavailable')
  const query = new AppendDraftQuery()
  query.capture()
  const mirror = new DraftMirror(remote, query)

  ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
    name: 'conversation.input.dock',
    id: 'draft-mirror',
    order: 90,
    locale: NS,
    inject: (sessionId: SessionId) => ({ mirror, sessionId }),
  }, DraftMirrorDock))
}
