import * as NativeToolExecutor from '@deepseek-ai/dsh-tool-registry-native'
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry, { type Agent } from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { createTestAgent } from '@deepseek-ai/dsh-agent-loop-testkit'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { MockAdapter, textResponse } from './mock-adapter.ts'
import { brandString } from '@deepseek-ai/dsh-brand'

async function freshAgent(adapter: MockAdapter): Promise<Agent> {
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SessionStore)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolExecutor)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(AgentLoop, {})
  ctx.llm.registerAdapter(['mock'], adapter)
  return createTestAgent(ctx, brandString<SessionId>('a1'), { provider: 'mock', model: 'mock' })
}

/** Event types this session recorded, in order. */
function types(agent: Agent): string[] {
  return agent.session.snapshotEvents().map(event => event.type)
}

/** Whether the model-visible history still carries this text. */
function visible(agent: Agent, text: string): boolean {
  return agent.session.deriveMessages().some(message => message.content.some(
    block => block.type === 'text' && block.text.includes(text),
  ))
}

describe('editBatch', () => {
  it('commits the removal and does not open a turn when woken is declined', async () => {
    const subject = await freshAgent(new MockAdapter([textResponse('answered')]))
    const question = subject.injectBatch!([{ kind: 'user', text: 'withdraw me' }]).seqs[0]!
    await subject.whenIdle()
    const turnsBefore = types(subject).filter(type => type === 'turn/start').length
    expect(visible(subject, 'withdraw me')).toBe(true)

    const result = subject.editBatch!([{ seq: question, deleted: true }], { wake: false })

    expect(result.started).toBe(false)
    expect(types(subject)).toContain('message/edit')
    // The event is durable; the withdrawal is what the next request reads.
    expect(visible(subject, 'withdraw me')).toBe(false)
    // No turn opened on the remainder: withdrawal is a history change only.
    expect(types(subject).filter(type => type === 'turn/start')).toHaveLength(turnsBefore)
    await subject.whenIdle()
    expect(types(subject).filter(type => type === 'turn/start')).toHaveLength(turnsBefore)
  })

  it('wakes an idle driver by default, so an edit is followed by a reply', async () => {
    const subject = await freshAgent(new MockAdapter([textResponse('first'), textResponse('second')]))
    const question = subject.injectBatch!([{ kind: 'user', text: 'rewrite me' }]).seqs[0]!
    await subject.whenIdle()
    const turnsBefore = types(subject).filter(type => type === 'turn/start').length

    const result = subject.editBatch!([{ seq: question, text: 'rewritten question' }])

    expect(result.started).toBe(true)
    await subject.whenIdle()
    expect(types(subject).filter(type => type === 'turn/start').length).toBe(turnsBefore + 1)
    expect(visible(subject, 'rewritten question')).toBe(true)
  })

  it('refuses a seq that is not a current message and writes nothing', async () => {
    const subject = await freshAgent(new MockAdapter([textResponse('ok')]))
    const before = subject.session.seq

    expect(() => subject.editBatch!([{ seq: 0 as never, deleted: true }], { wake: false }))
      .toThrow(/not a current message/)
    expect(subject.session.seq).toBe(before)
    await subject.whenIdle()
  })
})
