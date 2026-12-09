/**
 * The fork's additions to the `dsh web` command line: extra serve flags, the
 * `open` subcommand, and the values `@deepseek-ai/dsh-web-app/startup` publishes
 * from them.
 *
 * The base flags stay with the upstream command; this module only appends its own
 * and reads the flags it added.
 *
 * @module @deepseek-ai/dsh-web-open/cli
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Command } from 'commander'
import type { TlsConfig } from '@deepseek-ai/dsh-host-webserver'
import type { WebStartupValues } from '@deepseek-ai/dsh-web-app/startup'
import { API_PATH, assertApiPrefix } from '@deepseek-ai/dsh-client-connection'
import { isWebBrowserId, WEB_BROWSER_IDS, type WebBrowserId } from './browsers.ts'

/** The startup values this module publishes; it owns every field the CLI can produce. */
export type WebOpenValues = WebStartupValues

/** Serve-mode flags as commander parsed them, including the base ones this module validates. */
interface ServeOptions {
  host?: string[]
  open: boolean
  auth?: boolean
  port?: string
  publicUrl?: string
  trustedHost?: string[]
  trustedHostForSettings?: string[]
  tlsCert?: string
  tlsKey?: string
  browser?: string
  apiPrefix?: string
}

/** `open` subcommand flags. */
interface OpenOptions {
  open: boolean
  browser?: string
  prompt?: string
  promptFile?: string
  submit: boolean
}

/**
 * Reject an unknown `--browser` spelling.
 * @param program - commander command that owns the flag.
 * @param value - raw flag value.
 * @returns the accepted id.
 */
function requireBrowser(program: Command, value: string | undefined): WebBrowserId | undefined {
  if (value === undefined) return undefined
  if (!isWebBrowserId(value)) {
    program.error(`error: --browser must be one of ${WEB_BROWSER_IDS.join(', ')}; got ${JSON.stringify(value)}`)
  }
  return value
}

/**
 * Resolve `--api-prefix`, rejecting a value the transport cannot address.
 * @param program - commander program carrying this invocation.
 * @param value - raw flag value, absent when not specified.
 * @returns the validated prefix, or `/api` when absent.
 */
function requireApiPrefix(program: Command, value: string | undefined): string {
  if (value === undefined) return API_PATH
  try {
    return assertApiPrefix(value)
  } catch (error) {
    program.error(`error: ${(error as Error).message}`)
  }
}

/** Collect repeated `--host` values in argument order. */
function collectHost(value: string, previous: string[] | undefined): string[] {
  return [...previous ?? [], value]
}

/**
 * Append this fork's flags and its `open` subcommand to the base web command.
 * @param program - the command `@deepseek-ai/dsh-web-app/startup` built.
 */
export function extendWebCommand(program: Command): void {
  program
    .enablePositionalOptions()
    .option('--host <host>', 'bind address: one concrete IPv4 or IPv6 literal of a local interface; repeat for several addresses sharing --port; wildcard addresses are rejected', collectHost)
    .option('--trusted-host-for-settings <authority...>', 'authority whose page may also read and write Host settings, including credentials (host or host:port; repeatable; each must also be a --trusted-host)')
    .option('--api-prefix <path>', 'absolute HTTP prefix of the shared API channel (default /api; use /api/dsh when an outer host already owns /api)')
    .option('--browser <name>', `browser to open (${WEB_BROWSER_IDS.join(', ')})`)
    .option('--no-auth', 'skip process-token and cookie checks; Host/Origin trust still applies (use behind an authenticating outer proxy)')

  program.command('open')
    .description('Create a session for a directory and open it in the running Web UI.')
    .argument('[dir]', 'workspace directory (default: current working directory)')
    .option('--no-open', 'create the session without opening a browser')
    .option('-p, --prompt <text>', 'initial prompt to submit')
    .option('--prompt-file <file>', 'read the initial prompt from a UTF-8 file (relative to invoking cwd)')
    .option('--no-submit', 'save the initial prompt as an editable draft')
    .option('--browser <name>', `browser to open (${WEB_BROWSER_IDS.join(', ')})`)
    .helpOption('-h, --help', 'show this help')
}

/**
 * Read the values this module contributes to a serve invocation, validating the
 * fork flags on the way.
 *
 * Base-flag validation (wildcard host, numeric port, paired TLS files, public URL)
 * stays with the upstream command.
 * @param program - the parsed web command.
 * @param tls - paired TLS configuration the base pass accepted, if any.
 * @returns the published values.
 */
export function readServeValues(program: Command, tls: TlsConfig | undefined): WebOpenValues {
  const options = program.opts<ServeOptions>()
  const trustedHosts = options.trustedHost ?? []
  for (const authority of options.trustedHostForSettings ?? []) {
    // A settings grant is strictly narrower than the fence: an authority the
    // fence rejects can never load the page that would use the grant.
    if (!trustedHosts.includes(authority)) {
      program.error(`error: --trusted-host-for-settings ${authority} is not also a --trusted-host authority`)
    }
  }
  const browser = requireBrowser(program, options.browser)
  delete process.env.DSH_WEB_OPEN
  return {
    mode: 'serve',
    openBrowser: options.open,
    ...browser !== undefined && { browser },
    ...options.host !== undefined && { hosts: options.host },
    ...options.port !== undefined && { port: Number(options.port) },
    ...options.publicUrl !== undefined && { publicUrl: options.publicUrl },
    ...tls !== undefined && { tls },
    ...options.auth === false && { disableAuth: true },
    ...options.trustedHostForSettings !== undefined && { trustedHostsForSettings: options.trustedHostForSettings },
    trustedHosts: trustedHosts,
    apiPrefix: requireApiPrefix(program, options.apiPrefix),
  }
}

/**
 * Read the values one `open` invocation contributes.
 * @param command - the `open` subcommand that ran.
 * @param dir - positional directory, or undefined for the invoking cwd.
 * @returns the contributed values.
 */
export function readOpenValues(command: Command, dir: string | undefined): WebOpenValues {
  const options = command.opts<OpenOptions>()
  const inherited = command.parent?.opts<ServeOptions>().browser
  const browser = requireBrowser(command, options.browser ?? inherited)
  const initialPrompt = resolveInitialPrompt(command, options)
  process.env.DSH_WEB_OPEN = '1'
  return {
    mode: 'open',
    openBrowser: options.open,
    directory: resolve(dir ?? process.cwd()),
    ...initialPrompt !== undefined && { initialPrompt },
    ...browser !== undefined && { browser },
    trustedHosts: [],
    // `open` addresses an already-running server, so its prefix is the default.
    apiPrefix: API_PATH,
  }
}

function resolveInitialPrompt(
  program: Command,
  options: OpenOptions,
): { readonly text: string; readonly submit: boolean } | undefined {
  if (options.prompt !== undefined && options.promptFile !== undefined) {
    program.error('dsh: --prompt and --prompt-file cannot be used together')
  }
  let text = options.prompt
  if (options.promptFile !== undefined) {
    try {
      text = readFileSync(resolve(options.promptFile), 'utf8')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      program.error(`dsh: cannot read prompt file ${JSON.stringify(options.promptFile)}: ${message}`)
    }
  }
  if (text === undefined) {
    if (!options.submit) program.error('dsh: --no-submit requires --prompt or --prompt-file')
    return undefined
  }
  if (text.trim().length === 0) program.error('dsh: initial prompt must contain non-whitespace text')
  return { text, submit: options.submit }
}
