/**
 * Plan the fork's rebuilt history as a linear sequence of file-disjoint commits.
 *
 * Every commit of the sequence materialises one tier's paths out of the frozen tree, so each
 * upstream file appears exactly once in the rebuilt history. A later rebase then replays that
 * file once, instead of once per intermediate state the current 95-commit history carries.
 *
 * `--check` validates the partition without writing to git: every changed path belongs to exactly
 * one tier, every path exists in the frozen tree, and the upstream predicate agrees with the
 * commit subjects. `--build` is not part of this step.
 *
 * @module scripts/fork-rebuild-history
 */

import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The released upstream this fork rebases onto. Also the predicate's reference tree. */
const UPSTREAM_REF = 'origin_official/master'

/** The tag holding the tree the rebuilt history must reproduce byte for byte. */
const FROZEN_REF = 'fork-tree-2026-12-09'

/** The local branch that receives the rebuilt commits. Never pushed by this script. */
const BRANCH_REF = 'fork-rebuild-2026-12-09'

/**
 * Files the fork edits in place to wire its own packages into upstream aggregates.
 *
 * These merge three ways during a rebase: both sides' dependencies and mount points survive.
 * They are excluded from every directory tier so that a package.json or patch.yml is never
 * owned twice.
 */
const GLUE_FILES = [
  'tsconfig.base.json',
  'tsconfig.host.json',
  'tsconfig.client.json',
  'tsdown.config.ts',
  'packages/api/gateway/package.json',
  'packages/api/remotes/package.json',
  'packages/api/session-controller/package.json',
  'packages/bundle/base/package.json',
  'packages/bundle/sdk-minimal/package.json',
  'packages/bundle/web-app/package.json',
  'packages/bundle/base/cordis.patch.yml',
  'packages/bundle/sdk-minimal/cordis.patch.yml',
  'packages/bundle/web-app/cordis.patch.yml',
  'packages/api/remotes/src/client/index.ts',
] as const

/**
 * Generated products: catalogs, generated documentation, and the event-type register.
 *
 * The frozen content is dropped from a rebase and recreated by `fork-post-rebase.ts`, so these
 * files never appear in a conflict.
 */
const GENERATED_FILES = [
  'packages/extensions/cordis-host-runner/src/api-catalog.ts',
  'packages/extensions/cordis-client-runner/src/client/api-catalog.ts',
  'packages/extensions/cordis-client-runner/src/client/slot-catalog.ts',
  'docs/cli-help.md',
  'docs/cli-help.zh.md',
  'docs/cli-help.i18n.yaml',
  'docs/config-catalog.md',
  'docs/config-catalog.zh.md',
  'docs/persistence-catalog.md',
  'docs/persistence-catalog.zh.md',
  'docs/persistence-catalog.i18n.yaml',
  'docs/persistence-schema.json',
  'docs/tool-catalog.md',
  'docs/tool-catalog.zh.md',
  'packages/core/session/src/known-event-types.ts',
  'packages/preset/agent-preset/skills/dsh-doc/references/packages.md',
] as const

/**
 * Upstream agent notes this fork amends.
 *
 * The surrounding `.agents/` tree is fork-owned, but these six files exist upstream and change
 * three ways, so they belong to the documentation tier rather than the fork-private tier.
 */
const UPSTREAM_NOTES = [
  '.agents/notes/implemented/architecture/2026-08-02-typert-remote-method-calls.md',
  '.agents/notes/implemented/architecture/2026-08-02-typert-remote-method-calls.zh.md',
  '.agents/notes/implemented/architecture/2026-08-02-typert-remote-method-calls.i18n.yaml',
  '.agents/notes/implemented/architecture/2026-09-19-concrete-web-bind-address.md',
  '.agents/notes/implemented/architecture/2026-09-19-concrete-web-bind-address.zh.md',
  '.agents/notes/implemented/architecture/2026-09-19-concrete-web-bind-address.i18n.yaml',
] as const

/** Paths owned by a tier other than a directory tier, so directory tiers never claim them. */
const NOT_PATCH = [...GLUE_FILES, ...GENERATED_FILES] as const

/** One commit of the rebuilt sequence. */
interface Tier {
  /** Commit subject. Its prefix states how a rebase treats the commit. */
  readonly subject: string
  /** Globs whose files this tier owns. */
  readonly include: readonly string[]
  /** Globs carved out of `include`; used to keep glue and generated files out of directory tiers. */
  readonly exclude?: readonly string[]
  /**
   * When true the tier receives paths no earlier tier claimed, filtered by `include`, instead of
   * competing for matches. Residual tiers are tried in order after every exact tier.
   */
  readonly residual?: boolean
}

/**
 * The 26 commits, in replay order.
 *
 * T1 and T2 come first because they never conflict or conflict trivially; T4 is last so a rebase
 * can drop the generated commit and rewrite the recorded fixtures without replaying conflicts.
 */
const TIERS: readonly Tier[] = [
  { subject: 'fork:code(models-rpc)', include: ['packages/xhd2015-fork/models-rpc/**'] },
  { subject: 'fork:code(auto-continue)', include: ['packages/xhd2015-fork/auto-continue/**'] },
  { subject: 'fork:code(client-composer)', include: ['packages/xhd2015-fork/client-composer/**'] },
  { subject: 'fork:code(web-open)', include: ['packages/xhd2015-fork/web-open/**'] },
  { subject: 'fork:code: group README', include: ['packages/xhd2015-fork/README*'] },
  { subject: 'fork:specs', include: ['.specs/**'] },
  {
    subject: 'fork:process',
    include: ['.agents/**', 'scripts/fork-post-rebase.ts', 'scripts/fork-rebuild-history.ts'],
    exclude: UPSTREAM_NOTES,
  },

  { subject: 'fork:glue: build graph', include: ['tsconfig.base.json', 'tsconfig.host.json', 'tsconfig.client.json', 'tsdown.config.ts'] },
  {
    subject: 'fork:glue: workspace wiring',
    include: [
      'packages/api/gateway/package.json',
      'packages/api/remotes/package.json',
      'packages/api/session-controller/package.json',
      'packages/bundle/base/package.json',
      'packages/bundle/sdk-minimal/package.json',
      'packages/bundle/web-app/package.json',
    ],
  },
  {
    subject: 'fork:glue: bundle mount',
    include: ['packages/bundle/*/cordis.patch.yml', 'packages/api/remotes/src/client/index.ts'],
  },

  {
    subject: 'fork:patch(session-api)',
    include: [
      'packages/api/session-controller/**',
      'packages/api/settings-controller/**',
      'packages/api/job-controller/**',
      'packages/core/session/**',
      'packages/core/session-store/**',
    ],
    exclude: NOT_PATCH,
  },
  {
    subject: 'fork:patch(gateway-transport)',
    include: [
      'packages/api/gateway/**',
      'packages/client/connection/**',
      'packages/experimental/liveshare/**',
      'packages/host/authentication-token/**',
    ],
    exclude: NOT_PATCH,
  },
  {
    subject: 'fork:patch(web-bundle)',
    include: ['packages/bundle/**', 'packages/client/web/**', 'apps/**'],
    exclude: NOT_PATCH,
  },
  {
    subject: 'fork:patch(ui-workspace)',
    include: [
      'packages/client/ui-workspace/**',
      'packages/client/ui-layout/**',
      'packages/client/ui-primitives/**',
      'packages/client/ui-deliverables/**',
      'packages/client/ui-trajectory/**',
      'packages/client/ui-tool/**',
    ],
    exclude: NOT_PATCH,
  },
  {
    subject: 'fork:patch(ui-chat-settings)',
    include: [
      'packages/client/ui-chat/**',
      'packages/client/ui-model-selection/**',
      'packages/client/ui-settings-models/**',
    ],
    exclude: NOT_PATCH,
  },
  { subject: 'fork:patch(llm-models)', include: ['packages/llm/**'], exclude: NOT_PATCH },
  {
    subject: 'fork:patch(agent-compaction)',
    include: ['packages/core/agent-loop/**', 'packages/compaction/**', 'packages/subagent/**'],
    exclude: NOT_PATCH,
  },
  {
    subject: 'fork:patch(shell-sandbox)',
    include: [
      'packages/shell/**',
      'packages/sandbox/**',
      'packages/ssh/**',
      'packages/subprocess/**',
      'packages/terminal/**',
      'packages/fs/**',
    ],
    exclude: NOT_PATCH,
  },
  { subject: 'fork:patch(session-export)', include: ['packages/session-query/**'], exclude: NOT_PATCH },
  {
    subject: 'fork:patch(docs-notes)',
    include: ['docs/**', 'README*', 'packages/README*', ...UPSTREAM_NOTES],
    exclude: GENERATED_FILES,
  },
  {
    subject: 'fork:patch(generators)',
    include: ['scripts/**'],
    exclude: ['scripts/fork-post-rebase.ts', 'scripts/fork-rebuild-history.ts'],
  },
  {
    subject: 'fork:patch(experimental)',
    include: ['packages/experimental/**'],
    exclude: [...NOT_PATCH, 'packages/experimental/liveshare/**'],
  },
  {
    subject: 'fork:patch(tests-alignment)',
    include: ['**/tests/**', '**/*.spec.ts', '**/*.spec.tsx', '**/*.e2e.ts'],
    residual: true,
  },
  { subject: 'fork:patch(runtime-one-offs)', include: ['**'], residual: true },

  {
    subject: 'fork:generated',
    include: [...GENERATED_FILES, 'pnpm-lock.yaml'],
  },
  { subject: 'fork:snapshots', include: ['snapshots/**'] },
]

/** Paths that must classify as upstream in the predicate self-test. */
const UPSTREAM_CONTROL = 'docs/architecture.md'

/** Paths that must classify as fork-only in the predicate self-test. */
const FORK_CONTROL = 'packages/xhd2015-fork/README.md'

/**
 * Run one git command and return its trimmed stdout.
 *
 * @param args - Arguments after `git`.
 * @returns Standard output without the trailing newline.
 */
function git(args: readonly string[], env?: NodeJS.ProcessEnv): string {
  const result = spawnSync('git', [...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: env === undefined ? process.env : { ...process.env, ...env },
  })
  if (result.error !== undefined) {
    throw new Error(`git ${args.join(' ')}: ${result.error.message}`)
  }
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} exited ${String(result.status)}: ${result.stderr.trim()}`)
  }
  return result.stdout.replace(/\n$/, '')
}

/**
 * Compile a glob into an anchored regular expression.
 *
 * Supports `*` within a segment, `**` across segments, `?` for one character, and `{a,b}`
 * alternatives. Every other character is literal.
 *
 * @param pattern - Glob to compile.
 * @returns A matcher for repository-relative paths.
 */
function compileGlob(pattern: string): RegExp {
  return new RegExp(`^${translate(pattern)}$`)
}

/**
 * Translate a glob body to a regular expression source string.
 *
 * @param pattern - Glob body, without anchors.
 * @returns Regular expression source matching the same paths.
 */
function translate(pattern: string): string {
  let source = ''
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index] ?? ''
    if (character === '*') {
      if (pattern[index + 1] === '*') {
        index += 1
        if (pattern[index + 1] === '/') {
          index += 1
          source += '(?:[^/]+/)*'
        } else {
          source += '.*'
        }
      } else {
        source += '[^/]*'
      }
    } else if (character === '?') {
      source += '[^/]'
    } else if (character === '{') {
      const close = pattern.indexOf('}', index)
      if (close === -1) throw new Error(`unclosed brace in glob: ${pattern}`)
      const alternatives = pattern.slice(index + 1, close).split(',')
      source += `(?:${alternatives.map(translate).join('|')})`
      index = close
    } else {
      source += character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    }
  }
  return source
}

/**
 * Report whether a path matches a glob.
 *
 * @param pattern - Glob to match against.
 * @param path - Repository-relative path.
 * @returns True when the glob covers the path.
 */
function matches(pattern: string, path: string): boolean {
  return compileGlob(pattern).test(path)
}

/**
 * Report whether any glob in the list covers the path.
 *
 * @param patterns - Globs to test.
 * @param path - Repository-relative path.
 * @returns True when at least one glob covers the path.
 */
function matchesAny(patterns: readonly string[], path: string): boolean {
  return patterns.some(pattern => matches(pattern, path))
}

/**
 * Report whether a tier owns a path, honouring its exclusions.
 *
 * @param tier - Tier to test.
 * @param path - Repository-relative path.
 * @returns True when the tier includes the path and does not exclude it.
 */
function claims(tier: Tier, path: string): boolean {
  if (!matchesAny(tier.include, path)) return false
  return tier.exclude === undefined || !matchesAny(tier.exclude, path)
}

/** The classified sequence: each tier with the paths it owns. */
interface Partition {
  /** Tier subjects in replay order, paired with owned paths. */
  readonly owned: readonly { readonly tier: Tier; readonly paths: readonly string[] }[]
  /** Paths no tier claimed. */
  readonly gaps: readonly string[]
  /** Paths claimed by more than one exact tier. */
  readonly overlaps: readonly { readonly path: string; readonly subject: string }[]
  /** Paths a residual tier collected that an exact tier's globs also cover. */
  readonly suspicious: readonly { readonly path: string; readonly subject: string }[]
}

/**
 * Assign every path to exactly one tier.
 *
 * Exact tiers run first and must agree on ownership; residual tiers then take what is left, in the
 * order they are declared.
 *
 * @param paths - Every path the rebuilt history must place.
 * @returns The partition, including any gaps and overlaps.
 */
function partition(paths: readonly string[]): Partition {
  const exact = TIERS.filter(tier => tier.residual !== true)
  const residual = TIERS.filter(tier => tier.residual === true)
  const owners = new Map<string, string[]>()
  for (const path of paths) {
    const subjects = exact.filter(tier => claims(tier, path)).map(tier => tier.subject)
    if (subjects.length > 0) owners.set(path, subjects)
  }

  const overlaps = [...owners]
    .filter(([, subjects]) => subjects.length > 1)
    .map(([path, subjects]) => ({ path, subject: subjects.join(' + ') }))

  const claimed = new Set(owners.keys())
  const leftovers = paths.filter(path => !claimed.has(path))
  const assigned = new Map<string, string[]>(residual.map(tier => [tier.subject, []]))
  const unclaimed: string[] = []
  const suspicious: { path: string; subject: string }[] = []
  for (const path of leftovers) {
    const tier = residual.find(candidate => matchesAny(candidate.include, path))
    if (tier === undefined) {
      unclaimed.push(path)
      continue
    }
    assigned.get(tier.subject)?.push(path)
    if (exact.some(candidate => matchesAny(candidate.include, path))) {
      suspicious.push({ path, subject: tier.subject })
    }
  }

  const owned = TIERS.map(tier => ({
    tier,
    paths: tier.residual === true
      ? (assigned.get(tier.subject) ?? [])
      : (paths.filter(path => owners.get(path)?.length === 1 && owners.get(path)?.[0] === tier.subject)),
  }))
  return { owned, gaps: unclaimed, overlaps, suspicious }
}

/**
 * Read a ref's tree entries once: path to `mode,sha`, the form `update-index --cacheinfo` takes.
 *
 * @param ref - Ref or tag whose tree to read.
 * @returns Every path in that tree with its blob.
 */
function treeEntries(ref: string): Map<string, string> {
  const entries = new Map<string, string>()
  for (const line of git(['ls-tree', '-r', ref]).split('\n')) {
    if (line === '') continue
    const tab = line.indexOf('\t')
    if (tab === -1) throw new Error(`unexpected ls-tree line: ${line}`)
    const [mode, , sha] = line.slice(0, tab).split(' ')
    if (mode === undefined || sha === undefined) throw new Error(`unexpected ls-tree line: ${line}`)
    entries.set(line.slice(tab + 1), `${mode},${sha}`)
  }
  return entries
}

/**
 * Read a ref's tree once, so presence checks cost one git call instead of one per path.
 *
 * @param ref - Ref or tag whose tree to read.
 * @returns Every path in that tree.
 */
function treePaths(ref: string): Set<string> {
  return new Set(git(['ls-tree', '-r', '--name-only', ref]).split('\n').filter(Boolean))
}

/**
 * Pad a value to a fixed width.
 *
 * @param value - Text or number to pad.
 * @param width - Target width in characters.
 * @returns The value, left-aligned.
 */
function pad(value: string | number, width: number): string {
  return String(value).padEnd(width)
}

/** One path operation the rebuilt sequence must reproduce. */
interface PathChange {
  /** `A` adds a fork-only path, `M` modifies an upstream path, `D` deletes an upstream path. */
  readonly status: 'A' | 'M' | 'D'
  /** Repository-relative path. */
  readonly path: string
}

/**
 * Read the path operations between the upstream tree and the frozen tree.
 *
 * Rename detection stays off: a renamed file is a deletion at the old path plus an addition at the
 * new one, and the rebuilt history has to reproduce both halves to match the frozen tree.
 *
 * @returns Every path operation in the frozen tree's diff against upstream.
 */
function changes(): PathChange[] {
  return git(['diff', '--name-status', '--no-renames', UPSTREAM_REF, FROZEN_REF])
    .split('\n')
    .filter(Boolean)
    .map((line): PathChange => {
      const [status, path] = line.split('\t')
      if (path !== undefined && (status === 'A' || status === 'M' || status === 'D')) {
        return { status, path }
      }
      throw new Error(`unexpected diff line from git: ${line}`)
    })
    .sort((left, right) => (left.path < right.path ? -1 : 1))
}

/**
 * Emit the partition as JSON so reports can quote the check instead of copying numbers by hand.
 *
 * @returns The process exit code: 0 when the partition is usable, 1 when it is not.
 */
function reportJson(): number {
  const entries = changes()
  const upstream = treePaths(UPSTREAM_REF)
  const result = partition(entries.map(entry => entry.path))
  const changeOf = new Map(entries.map(entry => [entry.path, entry.status]))
  const tiers = result.owned.map(entry => ({
    subject: entry.tier.subject,
    residual: entry.tier.residual === true,
    files: entry.paths.length,
    added: entry.paths.filter(path => changeOf.get(path) === 'A').length,
    deleted: entry.paths.filter(path => changeOf.get(path) === 'D').length,
    upstream: entry.paths.filter(path => upstream.has(path)).length,
    paths: entry.paths,
  }))
  console.log(JSON.stringify({
    upstream: { ref: UPSTREAM_REF, sha: git(['rev-parse', UPSTREAM_REF]) },
    frozen: { ref: FROZEN_REF, sha: git(['rev-parse', `${FROZEN_REF}^{commit}`]) },
    operations: entries.length,
    tiers,
    gaps: result.gaps,
    overlaps: result.overlaps,
    suspicious: result.suspicious,
  }, null, 2))
  const clean = result.gaps.length === 0 && result.overlaps.length === 0 && result.suspicious.length === 0
  return clean ? 0 : 1
}


/**
 * Build the 26 commits on the rebuild branch without touching the working tree or its index.
 *
 * Each commit materialises one tier out of the frozen tree into a temporary index, so untracked
 * files, the current branch, and every other worktree stay untouched. The branch ref moves only
 * after the rebuilt tree matches the frozen tree.
 *
 * @returns The process exit code: 0 when the branch now carries the frozen tree, else 1 or 2.
 */
function build(): number {
  const upstreamSha = git(['rev-parse', UPSTREAM_REF])
  const frozenSha = git(['rev-parse', `${FROZEN_REF}^{commit}`])
  const frozenTree = git(['rev-parse', `${FROZEN_REF}^{tree}`])
  const entries = changes()
  const changeOf = new Map(entries.map(entry => [entry.path, entry.status]))
  const result = partition(entries.map(entry => entry.path))
  if (result.gaps.length > 0 || result.overlaps.length > 0) {
    console.error(`fork-rebuild: partition unusable: ${String(result.gaps.length)} gap(s), ${String(result.overlaps.length)} overlap(s); run --check`)
    return 1
  }

  const branchRef = `refs/heads/${BRANCH_REF}`
  const probe = spawnSync('git', ['rev-parse', '--verify', '--quiet', branchRef], { encoding: 'utf8' })
  const currentTip = probe.status === 0 ? probe.stdout.trim() : ''
  if (currentTip !== upstreamSha) {
    console.error(`fork-rebuild: ${BRANCH_REF} is at ${currentTip === '' ? '<missing>' : currentTip.slice(0, 12)}, expected the upstream tip ${upstreamSha.slice(0, 12)}`)
    console.error('fork-rebuild: delete the branch first to rebuild it from the upstream tip')
    return 2
  }

  const blobs = treeEntries(FROZEN_REF)
  const indexPath = join(tmpdir(), `fork-rebuild-${String(process.pid)}.index`)
  const env = { GIT_INDEX_FILE: indexPath }
  try {
    git(['read-tree', `${upstreamSha}^{tree}`], env)
    let parent = upstreamSha
    let index = 0
    for (const owned of result.owned) {
      index += 1
      for (const path of owned.paths) {
        if (changeOf.get(path) === 'D') {
          git(['update-index', '--force-remove', '--', path], env)
          continue
        }
        const blob = blobs.get(path)
        if (blob === undefined) throw new Error(`frozen tree carries no entry for ${path}`)
        git(['update-index', '--add', '--cacheinfo', `${blob},${path}`], env)
      }
      const tree = git(['write-tree'], env)
      const body = `${String(owned.paths.length)} path(s) taken from ${FROZEN_REF} (${frozenSha.slice(0, 12)}); ${shapeOf(owned.tier.subject).strategy}.`
      parent = git(['commit-tree', tree, '-p', parent, '-m', owned.tier.subject, '-m', body])
      console.log(`built ${String(index).padStart(2)}/${String(TIERS.length)}  ${owned.tier.subject}  ${String(owned.paths.length)} path(s)`)
    }
    const builtTree = git(['rev-parse', `${parent}^{tree}`])
    if (builtTree !== frozenTree) {
      console.error(`fork-rebuild: tree mismatch: rebuilt ${builtTree} != frozen ${frozenTree}`)
      console.error(`fork-rebuild: commits left dangling at ${parent}; ${BRANCH_REF} not moved`)
      return 1
    }
    git(['update-ref', branchRef, parent, currentTip])
    console.log('')
    console.log(`built    ${BRANCH_REF} -> ${parent.slice(0, 12)} (${String(TIERS.length)} commits)`)
    console.log(`tree     ${builtTree} == ${FROZEN_REF}^{tree}`)
    return 0
  } finally {
    rmSync(indexPath, { force: true })
  }
}

/**
 * Validate the tier partition and print the table `--check` reports.
 *
 * @returns The process exit code: 0 when the partition is usable, 1 when it is not.
 */
function check(): number {
  const frozen = git(['rev-parse', '--short', `${FROZEN_REF}^{commit}`])
  const upstreamSha = git(['rev-parse', '--short', UPSTREAM_REF])
  const entries = changes()
  const paths = entries.map(entry => entry.path)
  const changeOf = new Map(entries.map(entry => [entry.path, entry]))
  const upstream = treePaths(UPSTREAM_REF)

  const upstreamControl = upstream.has(UPSTREAM_CONTROL)
  const forkControl = !upstream.has(FORK_CONTROL)
  const predicateOk = upstreamControl && forkControl

  console.log(`refs     upstream ${UPSTREAM_REF} @ ${upstreamSha}`)
  console.log(`         frozen   ${FROZEN_REF} @ ${frozen}`)
  console.log(`predicate self-test  ${UPSTREAM_CONTROL}=${upstreamControl ? 'upstream' : 'WRONG'}  ${FORK_CONTROL}=${forkControl ? 'fork-only' : 'WRONG'}`)
  const counts = { A: 0, M: 0, D: 0 }
  for (const entry of entries) counts[entry.status] += 1
  console.log(`scope    ${String(entries.length)} path operations: ${String(counts.M)} modified upstream, ${String(counts.D)} deleted upstream, ${String(counts.A)} added fork-side`)
  console.log('')

  const result = partition(paths)
  const width = Math.max(...TIERS.map(tier => tier.subject.length)) + 2
  console.log(`${pad('#', 3)}${pad('T', 3)}${pad('files', 7)}${pad('add', 5)}${pad('del', 5)}${pad('upstream', 10)}${pad('subject', width)}strategy`)
  let index = 0
  let fileTotal = 0
  let upstreamTotal = 0
  for (const entry of result.owned) {
    index += 1
    const tierFiles = entry.paths
    const added = tierFiles.filter(path => changeOf.get(path)?.status === 'A').length
    const deleted = tierFiles.filter(path => changeOf.get(path)?.status === 'D').length
    const tierUpstream = tierFiles.filter(path => upstream.has(path)).length
    fileTotal += tierFiles.length
    upstreamTotal += tierUpstream
    const shape = shapeOf(entry.tier.subject)
    console.log(`${pad(index, 3)}${pad(shape.tier, 3)}${pad(tierFiles.length, 7)}${pad(added, 5)}${pad(deleted, 5)}${pad(tierUpstream, 10)}${pad(entry.tier.subject, width)}${shape.strategy}`)
  }
  console.log('')
  console.log(`totals   ${String(fileTotal)} paths (${String(paths.length)} in the diff), ${String(upstreamTotal)} touch upstream, ${String(fileTotal - upstreamTotal)} fork-only`)

  const frozenPaths = treePaths(FROZEN_REF)
  const missingInFrozen = entries.filter(entry => entry.status !== 'D' && !frozenPaths.has(entry.path)).map(entry => entry.path)
  const unexpectedInFrozen = entries.filter(entry => entry.status === 'D' && frozenPaths.has(entry.path)).map(entry => entry.path)

  const forkPrivate = TIERS[0]
  if (forkPrivate !== undefined) {
    const t1Upstream = result.owned
      .filter(entry => entry.tier.subject.startsWith('fork:code') || entry.tier.subject === 'fork:specs' || entry.tier.subject === 'fork:process')
      .flatMap(entry => entry.paths)
      .filter(path => upstream.has(path))
    if (t1Upstream.length > 0) {
      console.log(`\nproblems T1 owns ${String(t1Upstream.length)} upstream path(s): ${t1Upstream.slice(0, 5).join(', ')}`)
    }
  }

  const problems: string[] = []
  if (!predicateOk) problems.push('upstream predicate disagrees with its control paths')
  if (result.overlaps.length > 0) {
    problems.push(`${String(result.overlaps.length)} path(s) claimed by more than one tier`)
    for (const overlap of result.overlaps) console.log(`overlap  ${overlap.path}  <- ${overlap.subject}`)
  }
  if (result.gaps.length > 0) {
    problems.push(`${String(result.gaps.length)} path(s) claimed by no tier`)
    for (const gap of result.gaps) console.log(`gap      ${gap}`)
  }
  if (result.suspicious.length > 0) {
    problems.push(`${String(result.suspicious.length)} path(s) fell through to a residual tier that an exact tier's glob also covers`)
    for (const item of result.suspicious) console.log(`suspicious  ${item.path}  -> ${item.subject}`)
  }
  if (missingInFrozen.length > 0) {
    problems.push(`${String(missingInFrozen.length)} path(s) absent from ${FROZEN_REF}`)
    for (const path of missingInFrozen) console.log(`unfrozen ${path}`)
  }
  if (unexpectedInFrozen.length > 0) {
    problems.push(`${String(unexpectedInFrozen.length)} path(s) still present in ${FROZEN_REF} but marked deleted`)
    for (const path of unexpectedInFrozen) console.log(`still-present ${path}`)
  }
  if (fileTotal !== paths.length) {
    problems.push(`tier total ${String(fileTotal)} != path operations ${String(paths.length)}`)
  }

  const empty = result.owned.filter(entry => entry.paths.length === 0).map(entry => entry.tier.subject)
  if (empty.length > 0) console.log(`\nempty    ${empty.join(', ')}`)

  const deletions = result.owned.flatMap(entry => entry.paths
    .filter(path => changeOf.get(path)?.status === 'D')
    .map(path => `${path}  -> ${entry.tier.subject}`))
  if (deletions.length > 0) {
    console.log('')
    for (const deletion of deletions) console.log(`deletes  ${deletion}`)
  }

  console.log('')
  console.log('residual assignments: paths no exact tier claims')
  for (const entry of result.owned.filter(owned => owned.tier.residual === true)) {
    console.log(`  ${entry.tier.subject} (${String(entry.paths.length)})`)
    for (const path of entry.paths) console.log(`    ${path}`)
  }

  console.log('')
  if (problems.length === 0) {
    console.log(`check    OK: ${String(TIERS.length)} commits, partition complete, frozen tree matches every path operation`)
    return 0
  }
  console.log('check    FAILED')
  for (const problem of problems) console.log(`         ${problem}`)
  return 1
}

/**
 * Describe how a rebase treats the tier a subject belongs to.
 *
 * @param subject - Commit subject carrying a `fork:` prefix.
 * @returns Short tier label and the strategy a rebase applies.
 */
function shapeOf(subject: string): { tier: string; strategy: string } {
  if (subject.startsWith('fork:code') || subject.startsWith('fork:specs') || subject.startsWith('fork:process')) {
    return { tier: 'T1', strategy: 'no upstream path' }
  }
  if (subject.startsWith('fork:glue')) return { tier: 'T2', strategy: 'three-way merge, keep both sides' }
  if (subject === 'fork:patch(generators)') return { tier: 'T3', strategy: 'take frozen on conflict' }
  if (subject.startsWith('fork:patch')) return { tier: 'T3', strategy: 'three-way merge to frozen content' }
  if (subject === 'fork:generated') return { tier: 'T4a', strategy: 'skip and regenerate' }
  if (subject === 'fork:snapshots') return { tier: 'T4b', strategy: 'take frozen, never skip' }
  return { tier: '?', strategy: 'unknown prefix' }
}

/**
 * Print usage.
 *
 * @returns The exit code for an unhandled invocation.
 */
function usage(): number {
  console.log('usage: pnpm exec tsx scripts/fork-rebuild-history.ts --check|--json|--build')
  console.log('')
  console.log('  --check   validate the tier partition against the frozen tree (read-only)')
  console.log('  --json    same validation, partition printed as JSON for reports')
  console.log(`  --build   materialise ${BRANCH_REF} from the frozen tree; never pushes`)
  console.log('')
  console.log('--build writes into a temporary index, so the working tree and its untracked files')
  console.log('are untouched.')
  return 2
}

const argument = process.argv[2]
if (argument === '--check' || argument === '--json' || argument === '--build') {
  try {
    process.exitCode = argument === '--json' ? reportJson() : argument === '--build' ? build() : check()
  } catch (error) {
    console.error(`fork-rebuild: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 2
  }
} else {
  process.exitCode = usage()
}
