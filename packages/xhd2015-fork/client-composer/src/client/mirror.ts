/**
 * Per-Session composer mirroring between this browser and the Host draft API.
 *
 * One mirror runs per mounted composer; a remount reuses the running one so two
 * writers never race over the same Session.
 *
 * @module @deepseek-ai/dsh-client-composer/mirror
 */

import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { joinDraft } from './append-draft-query.ts'
import { hasLocalChanges, writeAcknowledged } from './draft-acknowledgement.ts'
import { DraftPersistence } from './draft-persistence.ts'

/** Host draft transport, as the generated `session` namespace exposes it. */
export interface HostDraftTransport {
  getDraft(request: { readonly sessionId: SessionId }): Promise<
    { readonly ok: true; readonly value: { readonly text: string } } | { readonly ok: false; readonly error: { readonly message: string } }
  >
  setDraft(request: { readonly sessionId: SessionId; readonly text: string }): Promise<
    { readonly ok: true } | { readonly ok: false; readonly error: { readonly message: string } }
  >
}

/** Composer operations one mounted composer exposes to the mirror. */
export interface ComposerPort {
  /** Text the composer shows now. */
  currentText(): string
  /** Replace the composer text without submitting it. */
  setDraft(text: string): void
  /** Persist the composer text through its browser-local writer. */
  persist(): void
  /** Report a failed Host read or write. */
  notifyFailure(): void
}

/** One running mirror and the Session it belongs to. */
interface MirrorEntry {
  readonly persistence: DraftPersistence
}

/**
 * Mirrors mounted composer drafts to the Host and back.
 *
 * It owns the acknowledgement record, so a reload adopts the Host draft only
 * when this browser holds no unsent text of its own.
 */
export class DraftMirror {
  private readonly entries = new Map<SessionId, MirrorEntry>()

  /**
   * @param remote - Host draft transport.
   * @param append - captured `?appendDraft=` payloads, consumed after the Host read.
   */
  constructor(
    private readonly remote: HostDraftTransport,
    private readonly append: { take(sessionId: SessionId): string | undefined },
  ) {}

  /**
   * Start synchronization for one mounted composer.
   * @param sessionId - Session whose composer mounted.
   * @param port - composer operations the mirror reads and writes through.
   * @returns release for the mounted composer; unresolved writes still settle.
   */
  attach(sessionId: SessionId, port: ComposerPort): () => void {
    if (!this.entries.has(sessionId)) {
      const initial = port.currentText()
      const persistence = new DraftPersistence({
        hasLocalChanges: hasLocalChanges(sessionId, initial),
        read: async () => {
          const result = await this.remote.getDraft({ sessionId })
          if (!result.ok) throw new Error(result.error.message)
          return result.value.text
        },
        write: async (text) => {
          const result = await this.remote.setDraft({ sessionId, text })
          if (!result.ok) throw new Error(result.error.message)
        },
        adopt: (text) => { port.setDraft(text) },
        acknowledge: (text) => { writeAcknowledged(sessionId, text) },
        failed: () => { port.notifyFailure() },
      }, initial)
      this.entries.set(sessionId, { persistence })
      // The composer pushes the adopted text back through `push`; that echo is
      // the Host's own text, so the loop stops once both sides carry it.
      void persistence.whenLoaded.then(() => {
        if (!this.entries.has(sessionId)) return
        const extra = this.append.take(sessionId)
        if (extra === undefined) return
        port.setDraft(joinDraft(port.currentText(), extra))
        port.persist()
      })
    } else {
      this.push(sessionId, port.currentText())
    }
    return () => { void this.entries.get(sessionId)?.persistence.dispose() }
  }

  /**
   * Report composer text after one edit.
   * @param sessionId - Session whose composer changed.
   * @param text - composer text now shown.
   */
  push(sessionId: SessionId, text: string): void {
    this.entries.get(sessionId)?.persistence.push(text)
  }

  /**
   * Settlement of one Session's initial Host read.
   * @param sessionId - Session whose composer mounted.
   * @returns the read's settlement, or undefined before mounting.
   */
  loaded(sessionId: SessionId): Promise<void> | undefined {
    return this.entries.get(sessionId)?.persistence.whenLoaded
  }
}
