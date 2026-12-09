/**
 * Fork-only `dsh web` behaviour, mounted as its own plugin: the extra CLI surface,
 * the `open` client that talks to a running GUI, the platform browser opener, and
 * the listen record a second process reads.
 *
 * It provides the `webOpen` service. `@deepseek-ai/dsh-web-app/startup` reads that
 * service through the cordis store and asks it to extend the command, so the
 * upstream package never imports this one.
 *
 * @module @deepseek-ai/dsh-web-open
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Command } from 'commander'
import type { WebStartupValues } from '@deepseek-ai/dsh-web-app/startup'
import type { TlsConfig } from '@deepseek-ai/dsh-host-webserver'
import { extendWebCommand, readOpenValues, readServeValues, type WebOpenValues } from './cli.ts'
import { clearWebListenFile, writeWebListenFile } from './listen-file.ts'
import { applyOpenMode } from './open.ts'
import { openerInternals } from './opener.ts'

export { readWebListenFile } from './listen-file.ts'
export type { WebOpenValues } from './cli.ts'

/** Stable Cordis plugin name. */
export const name = 'web-open'

/**
 * What `dsh web`'s startup module may ask of this plugin.
 *
 * The caller declares this structurally, so the upstream package needs no import
 * from here.
 */
export interface WebOpenExtension {
  /** Append this fork's flags and its `open` subcommand. */
  extendCommand(program: Command): void
  /** Validate and read the fork's serve values. */
  serveValues(program: Command, tls: TlsConfig | undefined): WebOpenValues
  /** Read one `open` invocation's values. */
  openValues(command: Command, dir: string | undefined): WebOpenValues
  /** Hand one URL to the named browser, or the platform default. */
  openBrowser(url: string, signal?: AbortSignal, browser?: string): Promise<void>
  /** Record the bind origin and launch token for `dsh web open`. */
  publishListenRecord(authenticatedUrl: string, origin: string): void
  /** Drop this process's listen record. */
  clearListenRecord(pid: number): void
  /** Run the `open` request for a published open-mode invocation. */
  startOpen(ctx: Context, values: WebStartupValues): void
}

/**
 * Install the extension service and run `open` mode once the flags are parsed.
 * @param ctx - plugin context.
 */
export function apply(ctx: Context): void {
  ctx.provide('webOpen', {
    extendCommand: (program: Command) => { extendWebCommand(program) },
    serveValues: (program: Command, tls: TlsConfig | undefined) => readServeValues(program, tls),
    openValues: (command: Command, dir: string | undefined) => readOpenValues(command, dir),
    openBrowser: (url: string, signal?: AbortSignal, browser?: string) => openerInternals.openBrowser(url, signal, browser),
    publishListenRecord: (authenticatedUrl: string, origin: string) => {
      const token = new URL(authenticatedUrl).searchParams.get('token')
      writeWebListenFile({
        pid: process.pid,
        origin,
        ...token === null ? {} : { token },
      })
    },
    clearListenRecord: (pid: number) => { clearWebListenFile(pid) },
    startOpen: (scope: Context, values: WebStartupValues) => { applyOpenMode(scope, values) },
  } satisfies WebOpenExtension)
}
