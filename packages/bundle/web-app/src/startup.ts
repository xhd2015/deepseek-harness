/**
 * The web app's command-line provider: it parses the `dsh --profile web` flag
 * family (`--host`, `--port`, `--public-url`, `--trusted-host`, `--no-open`, TLS)
 * and its `--help` text, then provides the immutable values as
 * {@link WEB_STARTUP_SERVICE}. Ordinary rows inject that service before
 * reading it from lazy config.
 *
 * The fork's flags, its `open` subcommand, and every published value come from the
 * mounted `webOpen` service; this package imports nothing from the fork group.
 *
 * @module @deepseek-ai/dsh-web-app/startup
 */

import { Command } from 'commander'
import type { Context } from '@deepseek-ai/cordis'
import { parseCmdline } from '@deepseek-ai/dsh-cmdline'
import { isWildcardHost, type TlsConfig } from '@deepseek-ai/dsh-host-webserver'
import { parsePublicUrl } from './public-url.ts'

/** Stable Cordis plugin name. */
export const name = 'web-startup'

/** Services required before the flags can be resolved. */
export const inject = ['cmdlineArgs', 'webOpen']

/** Service provided by this ordinary plugin and injected by flag-configured rows. */
export const WEB_STARTUP_SERVICE = 'webStartup'

/** What the web rows read from {@link WEB_STARTUP_SERVICE}. */
export interface WebStartupValues {
  /** `serve` binds the GUI; `open` talks to a running GUI and exits. */
  mode: 'serve' | 'open'
  openBrowser: boolean
  /** `--browser` id, absent when the invocation did not name one. */
  browser?: string
  /** Absolute directory for `open`; absent in `serve` mode. */
  directory?: string
  /** Validated initial text and whether to submit it; absent without a prompt source. */
  initialPrompt?: { readonly text: string; readonly submit: boolean }
  /** `--host` addresses in argument order, absent when the invocation named none. */
  hosts?: string[]
  port?: number
  /**
   * `--public-url`, absent when not specified: the advertised HTTP(S) root.
   * See [public deployments](../README.md#public-deployments).
   */
  publicUrl?: string
  /** `--no-auth`: skip process-token and cookie checks; Host and Origin trust still apply. */
  disableAuth?: boolean
  /** `--trusted-host-for-settings` authorities; each is also a `--trusted-host`. */
  trustedHostsForSettings?: string[]
  trustedHosts: string[]
  /** Absolute HTTP prefix of the shared API channel. */
  apiPrefix: string
  tls?: TlsConfig
}

/** The mounted `webOpen` service, declared structurally so this package imports nothing from the fork group. */
export interface WebOpenExtension {
  extendCommand(program: Command): void
  serveValues(program: Command, tls: TlsConfig | undefined): WebStartupValues
  openValues(command: Command, dir: string | undefined): WebStartupValues
  startOpen(ctx: Context, values: WebStartupValues): void
  openBrowser(url: string, signal?: AbortSignal, browser?: string): Promise<void>
  publishListenRecord(authenticatedUrl: string, origin: string): void
  clearListenRecord(pid: number): void
}

/** The web flag family, as commander parsed it. */
interface WebOptions {
  host?: string[]
  open: boolean
  port?: string
  publicUrl?: string
  trustedHost?: string[]
  tlsCert?: string
  tlsKey?: string
}

/**
 * This app's command: its flags, its description, and its help text.
 * @returns a fresh program, so one process can parse more than once (tests).
 */
function webCommand(): Command {
  return new Command()
    .name('dsh --profile web')
    .description('Serve the DeepSeek Harness browser UI.')
    .helpOption('-h, --help', 'show this help')
    .option('--no-open', 'do not open the Web UI in the default browser')
    .option('--port <port>', 'listen port; pass 0 to let the OS pick a free one')
    .option('--public-url <url>', 'advertise this HTTP(S) root in the printed, opened, runtime-context, and DSH_WEB_URL forms; grants no trust')
    .option('--trusted-host <authority...>', 'extra authority the /api browser-trust fence accepts (host or host:port; repeatable)')
    .option('--tls-cert <file>', 'PEM server certificate chain; requires --tls-key')
    .option('--tls-key <file>', 'unencrypted PEM private key; requires --tls-cert')
    .addHelpText('after', `
Examples:
  dsh --profile web                          serve on the composed host and port
  dsh --profile web --no-open                serve without opening a browser
  dsh --profile web --port 8080              serve on another port
  dsh --profile web --host 10.0.0.7          bind one local interface address
  dsh --profile web --public-url https://app.example/ui/ --trusted-host app.example
                                             advertise a prefix-stripping HTTPS proxy entry and admit its authority
  dsh --profile web --tls-cert ./server-chain.pem --tls-key ./server-key.pem
                                             serve HTTPS with an existing certificate and key
`)
}

/**
 * Parse and provide the Web invocation as an ordinary Cordis service. The
 * command's action publishes the flags this invocation named. Invalid flags,
 * including an unpaired TLS certificate or key, are usage errors; rejection
 * and `--help` provide no service.
 * @param ctx - plugin context carrying the command line.
 */
export function apply(ctx: Context): void {
  const program = webCommand()
  const extension = (ctx as Context & { webOpen: WebOpenExtension }).webOpen
  extension.extendCommand(program)
  program.action(() => {
    const options = program.opts<WebOptions>()
    for (const host of options.host ?? []) {
      if (isWildcardHost(host)) {
        program.error(`error: --host ${host} is an unspecified (wildcard) address, which is not supported: binding every interface would expose remote code execution to the network; bind one concrete IPv4 or IPv6 address instead`)
      }
    }
    if (options.port !== undefined && !/^\d+$/.test(options.port)) {
      program.error(`error: --port must be a number, got ${JSON.stringify(options.port)}`)
    }
    let tls: TlsConfig | undefined
    if (options.tlsCert !== undefined && options.tlsKey !== undefined) {
      tls = { certFile: options.tlsCert, keyFile: options.tlsKey }
    } else if (options.tlsCert !== undefined || options.tlsKey !== undefined) {
      program.error('error: --tls-cert and --tls-key must be supplied together')
    }
    if (options.publicUrl !== undefined) {
      try {
        parsePublicUrl(options.publicUrl, '--public-url')
      } catch (error) {
        program.error(`error: ${(error as Error).message}`)
      }
    }
    ctx.provide(WEB_STARTUP_SERVICE, extension.serveValues(program, tls))
  })
  const open = program.commands.find(command => command.name() === 'open')
  open?.action((dir: string | undefined) => {
    const values = extension.openValues(open, dir)
    ctx.provide(WEB_STARTUP_SERVICE, values)
    extension.startOpen(ctx, values)
  })
  parseCmdline(ctx, program)
}
