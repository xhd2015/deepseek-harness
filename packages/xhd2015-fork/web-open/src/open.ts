/**
 * `dsh web open` client: create a Workspace and Session on the running GUI,
 * then open the authenticated session URL.
 * @module @deepseek-ai/dsh-web-open/open
 */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { internals as cmdlineInternals } from '@deepseek-ai/dsh-cmdline'
import type { WebStartupValues } from '@deepseek-ai/dsh-web-app/startup'
import { readWebListenFile } from './listen-file.ts'
import { openerInternals } from './opener.ts'
import { isWebBrowserId, type WebBrowserId } from './browsers.ts'

const SESSION_QUERY = 'session'

interface RpcSuccess<T> {
  readonly ok: true
  readonly value: T
}

interface RpcFailure {
  readonly ok: false
  readonly error: { readonly code: string; readonly message: string }
}

type RpcResult<T> = RpcSuccess<T> | RpcFailure

/**
 * Run the `open` client when this invocation asked for it.
 * @param ctx - context that owns the effects and reads the launcher exit.
 * @param published - values the startup module just provided, when it calls this.
 */
export function applyOpenMode(ctx: Context, published?: WebStartupValues): void {
  const startup = published ?? ctx.get('webStartup') as WebStartupValues | undefined
  if (startup === undefined || startup.mode !== 'open') return
  const exit = ctx.get('appExit')
  if (exit === undefined) throw new Error('web-open: the launcher must provide ctx.appExit')
  const directory = startup.directory
  if (directory === undefined) throw new Error('web-open: open mode requires a directory')
  ctx.effect(() => {
    const lifetime = new AbortController()
    void runOpen({
      directory,
      openBrowser: startup.openBrowser,
      // The startup service carries the id as the plain string the CLI accepted;
      // `--browser` was validated against WEB_BROWSER_IDS while parsing.
      ...startup.browser === undefined || !isWebBrowserId(startup.browser)
        ? {}
        : { browser: startup.browser },
      ...startup.initialPrompt === undefined ? {} : { initialPrompt: startup.initialPrompt },
      signal: lifetime.signal,
    }).then(
      (sessionId) => {
        cmdlineInternals.stdout.write(`dsh web: created ${sessionId} in ${directory}\n`)
        if (startup.initialPrompt !== undefined) {
          cmdlineInternals.stdout.write(startup.initialPrompt.submit
            ? 'dsh web: submitted initial prompt\n'
            : 'dsh web: saved initial draft\n')
        }
        exit(0)
      },
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        cmdlineInternals.stderr.write(`dsh: ${message}\n`)
        exit(1)
      },
    )
    return () => { lifetime.abort() }
  }, 'web-open: create session on running GUI')
}

interface OpenRequest {
  readonly directory: string
  readonly openBrowser: boolean
  readonly browser?: WebBrowserId | undefined
  readonly initialPrompt?: NonNullable<WebStartupValues['initialPrompt']> | undefined
  readonly signal: AbortSignal
}

/**
 * Create a Workspace and Session on the recorded listen origin, apply any
 * initial prompt, and optionally open a browser to that Session.
 * Browser launch failures warn on stderr without rejecting. Prompt failures
 * reject with the created Session id and never open the browser.
 * @param request - directory, validated initial prompt, browser handoff, and cancellation.
 * @returns the created Session id.
 */
export async function runOpen(request: OpenRequest): Promise<string> {
  const listen = internals.readListen()
  if (listen === undefined) {
    throw new Error('web is not serving; start it with: dsh web')
  }
  const created = await createWorkspaceAndSession(listen.origin, listen.token, request.directory, request.signal)
  if (request.initialPrompt !== undefined) {
    const { text, submit } = request.initialPrompt
    try {
      await rpc(
        listen.origin,
        listen.token,
        submit ? 'session/prompt' : 'session/setDraft',
        { request: submit
          ? { sessionId: created.sessionId, requestId: randomUUID(), mode: 'queue', content: [{ type: 'text', text }] }
          : { sessionId: created.sessionId, text } },
        request.signal,
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`session ${created.sessionId} was created, but the initial ${submit ? 'prompt' : 'draft'} failed: ${message}`, { cause: error })
    }
  }
  if (request.openBrowser) {
    const url = sessionLaunchUrl(listen.origin, listen.token, created.sessionId)
    try {
      await openerInternals.openBrowser(url, undefined, request.browser)
    } catch (error) {
      // Opener errors may contain the authenticated URL; never echo them.
      void error
      cmdlineInternals.stderr.write(`warning: session ${created.sessionId} was created, but the browser could not be opened\n`)
    }
  }
  return created.sessionId
}

async function createWorkspaceAndSession(
  origin: string,
  token: string | undefined,
  directory: string,
  signal: AbortSignal,
): Promise<{ sessionId: string }> {
  const workspace = await rpc<{ workspace: { workspaceId: string } }>(
    origin,
    token,
    'workspace/create',
    { request: { path: directory } },
    signal,
  )
  const session = await rpc<{ sessionId: string }>(
    origin,
    token,
    'session/create',
    { request: { workspaceId: workspace.workspace.workspaceId } },
    signal,
  )
  return { sessionId: session.sessionId }
}

async function rpc<T>(
  origin: string,
  token: string | undefined,
  endpoint: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
): Promise<T> {
  const rpcId = randomUUID()
  let response: Response
  try {
    response = await internals.fetch(new URL(`/api/${endpoint}`, origin), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...token === undefined ? {} : { authorization: `Bearer ${token}` },
      },
      body: JSON.stringify({
        type: 'client-request',
        rpcId,
        method: endpoint,
        payload: { args },
      }),
      signal,
    })
  } catch (error) {
    if (signal.aborted) throw error
    throw new Error('web is not serving; start it with: dsh web')
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('web is not serving; start it with: dsh web')
  }
  if (!response.ok) {
    throw new Error(`web RPC ${endpoint} failed: HTTP ${String(response.status)}`)
  }
  const body: unknown = await response.json()
  const result = rpcResult<T>(body, rpcId, endpoint)
  if (!result.ok) {
    throw new Error(`${result.error.code}: ${result.error.message}`)
  }
  return result.value
}

function rpcResult<T>(body: unknown, rpcId: string, endpoint: string): RpcResult<T> {
  if (typeof body !== 'object' || body === null) {
    throw new Error(`web RPC ${endpoint} returned a non-object`)
  }
  const envelope = body as Record<string, unknown>
  if (envelope.type !== 'server-response' || envelope.rpcId !== rpcId) {
    throw new Error(`web RPC ${endpoint} returned an invalid envelope`)
  }
  const result = envelope.result
  if (typeof result !== 'object' || result === null || !('ok' in result)) {
    throw new Error(`web RPC ${endpoint} returned an invalid result`)
  }
  return result as RpcResult<T>
}

function sessionLaunchUrl(origin: string, token: string | undefined, sessionId: string): string {
  const url = new URL(origin)
  url.pathname = '/'
  if (token !== undefined) url.searchParams.set('token', token)
  url.searchParams.set(SESSION_QUERY, sessionId)
  return url.href
}

/** Test hooks; production never mutates them. */
export const internals: {
  fetch: typeof fetch
  readListen: typeof readWebListenFile
} = {
  fetch,
  readListen: readWebListenFile,
}
