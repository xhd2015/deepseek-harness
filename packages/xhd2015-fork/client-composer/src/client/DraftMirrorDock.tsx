/**
 * Headless composer entry: mirrors this Session's draft to the Host and applies
 * a captured `?appendDraft=` payload once that draft has loaded.
 *
 * It renders nothing while synchronization is healthy; a failed Host read or
 * write surfaces one localized row in the composer dock, because the editor
 * still holds the person's text and that gap must be visible.
 *
 * @module @deepseek-ai/dsh-client-composer/DraftMirrorDock
 */

import { useEffect, useRef, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { DraftMirror } from './mirror.ts'
import { NS } from './locale.ts'
import css from './DraftMirror.module.css'

/** Values the conversation client injects into this entry. */
export interface DraftMirrorInjected {
  /** Attribute one composer to the transport, independent of the Session UI. */
  readonly mirror: DraftMirror
}

/** Props of the headless composer entry. */
export type DraftMirrorDockProps =
  & PropsRuntime<'conversation.input.dock'>
  & PropsLocale<typeof NS>
  & DraftMirrorInjected
  & {
    /** Session whose composer this entry owns; supplied by the slot injector. */
    readonly sessionId: SessionId
  }

/**
 * Keep one Session's composer draft synchronized with the Host.
 * @param props - Session identity, composer input state and actions, and the mirror.
 * @returns the failure row, or null while synchronization is healthy.
 */
export function DraftMirrorDock({ sessionId, useInput, inputActions, mirror, t }: DraftMirrorDockProps) {
  const draft = useInput(state => state.draft)
  const [failed, setFailed] = useState(false)
  // The mirror reads the composer through this ref so its initial Host read sees
  // the text mounted now, not the text of an earlier render.
  const latest = useRef(draft)
  latest.current = draft

  useEffect(() => {
    setFailed(false)
    const release = mirror.attach(sessionId, {
      currentText: () => latest.current,
      setDraft: (text) => { inputActions.setDraft(text) },
      persist: () => { inputActions.persistDraft() },
      notifyFailure: () => { setFailed(true) },
    })
    return release
  }, [sessionId, mirror, inputActions])

  useEffect(() => {
    mirror.push(sessionId, draft)
  }, [sessionId, mirror, draft])

  if (!failed) return null
  return (
    <div className={css.failure} role="alert">
      {t('draft.persistenceFailed')}
    </div>
  )
}
