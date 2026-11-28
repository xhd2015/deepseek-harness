import * as ClientStore from '@deepseek-ai/dsh-client-store'
import type { ClientBundleRequire } from '@deepseek-ai/dsh-package-manifest'
import { describe, expect, it } from 'vitest'
import { PLATFORM_MODULES } from '../src/platform.ts'
import { getSourceStaticModules } from '../src/seed.ts'

/** Source registrations are already materialized, so their factories resolve nothing. */
const unusedRequire: ClientBundleRequire = Object.assign(
  () => { throw new Error('seed: a source registration resolves no dependencies') },
  {
    async: async () => { throw new Error('seed: a source registration loads no dependencies') },
    asset: (reference: string) => reference,
  },
)

/** Baseline entries the module table resolves through their own `immediately` rows. */
const MODULE_TABLE_LIBRARIES = new Set<string>([
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
])

describe('getSourceStaticModules', () => {
  it('seeds every statically linked platform module once, in baseline order', () => {
    // `ui-slots`, `ui-primitives`, and `ui-dockkit` are `immediately` dynamic
    // plugins: the module table resolves their rows by package name, so the
    // shell seeds every other baseline entry and nothing twice.
    const seeded = getSourceStaticModules().map(row => row.id)
    expect(seeded).toEqual(PLATFORM_MODULES.filter(id => !MODULE_TABLE_LIBRARIES.has(id)))
    expect(new Set(seeded).size).toBe(seeded.length)
  })

  it('hands the loader the imported source namespace itself', () => {
    const store = getSourceStaticModules().find(row => row.id === '@deepseek-ai/dsh-client-store')
    expect(store?.factory(unusedRequire)).toBe(ClientStore)
  })

  it('carries no compiled stylesheet metadata', () => {
    for (const row of getSourceStaticModules()) expect(row.meta).toBeUndefined()
  })
})
