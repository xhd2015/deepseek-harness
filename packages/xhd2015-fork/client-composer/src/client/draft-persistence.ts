/**
 * Durable text-draft synchronization for one Session composer.
 *
 * The composer pushes every text it shows; this class decides what reaches the
 * Host, serializes the writes, and never lets a late read overwrite text the
 * person typed while that read was in flight.
 *
 * @module @deepseek-ai/dsh-client-composer/draft-persistence
 */

/** Editor and Host operations owned by one Session composer lifetime. */
export interface DraftPersistenceDeps {
  /** Browser-local text differs from the last text the Host acknowledged. */
  readonly hasLocalChanges: boolean
  /** Read the Host's stored draft. */
  read(): Promise<string>
  /** Store one text as the Host draft. */
  write(text: string): Promise<void>
  /** Replace the composer text with the Host draft. */
  adopt(text: string): void
  /** Record that the Host now holds this text. */
  acknowledge(text: string): void
  /** Report a failed read or write to the user. */
  failed(error: unknown): void
}

/** Serializes Host writes and coalesces edits while a write is in flight. */
export class DraftPersistence {
  private pending: string | undefined
  private readonly loaded: Promise<void>
  /** Settles after the initial Host draft read finishes. */
  readonly whenLoaded: Promise<void>
  private loading = true
  private writing: Promise<void> | undefined
  private disposed = false
  private text: string
  private changed = false

  /**
   * @param deps - composer and Host operations for one Session.
   * @param initial - text the composer shows when synchronization starts.
   */
  constructor(private readonly deps: DraftPersistenceDeps, initial: string) {
    this.text = initial
    this.loaded = this.load()
    this.whenLoaded = this.loaded
  }

  /**
   * Report the text the composer currently shows.
   * @param text - composer draft text after one edit.
   */
  push(text: string): void {
    if (this.disposed || text === this.text) return
    this.text = text
    this.changed = true
    this.pending = text
    this.flush()
  }

  private async load(): Promise<void> {
    try {
      const text = await this.deps.read()
      if (this.disposed) return
      if (!this.changed && !this.deps.hasLocalChanges) {
        this.text = text
        // Adopting replaces the composer text, which then arrives through push();
        // that echo is the Host's own text, so it must not be written back.
        this.deps.adopt(text)
        this.deps.acknowledge(text)
      } else if (this.text !== text) {
        this.pending = this.text
      } else {
        this.deps.acknowledge(text)
      }
    } catch (error) {
      if (!this.disposed) {
        this.deps.failed(error)
        // Unreachable Host, unsent local text: offer it once so the Host can catch up.
        if (this.deps.hasLocalChanges) this.pending = this.text
      }
    } finally {
      this.loading = false
      this.flush()
    }
  }

  private flush(): void {
    if (this.loading || this.writing !== undefined || this.pending === undefined) return
    this.writing = this.drain().finally(() => {
      this.writing = undefined
      if (this.pending !== undefined) this.flush()
    })
  }

  private async drain(): Promise<void> {
    while (this.pending !== undefined) {
      const text = this.pending
      this.pending = undefined
      try {
        await this.deps.write(text)
        if (!this.disposed) this.deps.acknowledge(text)
      } catch (error) {
        if (!this.disposed) this.deps.failed(error)
      }
    }
  }

  /** Stop accepting text and await writes already accepted. */
  async dispose(): Promise<void> {
    this.disposed = true
    await this.loaded
    this.flush()
    await this.writing
  }
}
