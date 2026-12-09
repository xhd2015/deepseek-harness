/**
 * Regenerate the artifacts this fork treats as products after a rebase.
 *
 * Every listed generator reads workspace source, so running this on a rebased tree restores
 * this fork's generated output without merging a single conflict by hand. Run it from the
 * repository root once a rebase finishes: `pnpm exec tsx scripts/fork-post-rebase.ts`.
 * Exit status 0 means every generator succeeded; the first failure stops the run with exit 1,
 * leaving later products at their previous content.
 */

import { spawnSync } from 'node:child_process'

/**
 * Generators in the order their products depend on each other.
 *
 * Package aliases come first because later generators resolve workspace imports through them,
 * and the subsystem surface precedes the catalogs that quote it.
 */
const GENERATORS = [
  'gen-tsconfig-paths',
  'gen-cordis-catalog',
  'gen-cordis-api',
  'gen-cordis-inspect-catalog',
  'gen-client-catalog',
  'gen-plugin-packages',
  'gen-cli-help',
  'gen-config-catalog',
  'gen-persistence-catalog',
  'gen-tool-catalog',
] as const

for (const generator of GENERATORS) {
  console.log(`fork-post-rebase: ${generator}`)
  const result = spawnSync('pnpm', ['run', generator], { stdio: 'inherit' })
  if (result.error !== undefined) {
    console.error(`fork-post-rebase: cannot start ${generator}: ${result.error.message}`)
    process.exit(1)
  }
  if (result.status !== 0) {
    console.error(`fork-post-rebase: ${generator} exited ${String(result.status)}; later products keep their previous content`)
    process.exit(1)
  }
}

console.log(`fork-post-rebase: regenerated ${String(GENERATORS.length)} product families`)
