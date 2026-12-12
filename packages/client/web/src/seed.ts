/** Initial module manifests; owned Client libraries are compiled before shell assembly. */
import * as Cordis from '@deepseek-ai/cordis'
import * as Zod from 'zod'
import * as ClientStore from '@deepseek-ai/dsh-client-store'
import type { DshClientModuleManifest } from '@deepseek-ai/dsh-package-manifest'
import { STATIC_MODULE_MANIFEST_EXPORT, type PlatformModule } from './platform.ts'

/** Read the manifest a `staticLinked` library exports beside its ordinary exports. */
function compiledModule(id: string, namespace: object): DshClientModuleManifest {
  const manifest: unknown = Reflect.get(namespace, STATIC_MODULE_MANIFEST_EXPORT)
  if (typeof manifest !== 'object' || manifest === null
    || !('id' in manifest) || manifest.id !== id
    || !('factory' in manifest) || typeof manifest.factory !== 'function'
    || ('meta' in manifest && manifest.meta !== undefined && typeof manifest.meta !== 'function')) {
    throw new Error(`web boot: ${id} must be built with staticLinked before shell assembly`)
  }
  return manifest as DshClientModuleManifest
}

function platform(id: string, exports: Record<string, unknown>): DshClientModuleManifest {
  return { id, factory: () => exports }
}

/**
 * Supply the shell-linked identities and package-generated manifests through one protocol: Cordis, Zod, and the
 * `staticLinked` client-store. Every other `PLATFORM_MODULES` entry is answered by a Client row of the composition,
 * and the shell imports no React.
 * @returns Initial module registrations; JavaScript and metadata factories are not evaluated here.
 */
export function getStaticModules(): readonly DshClientModuleManifest[] {
  return Object.values({
    '@deepseek-ai/cordis': platform('@deepseek-ai/cordis', Cordis),
    'zod': platform('zod', Zod),
    '@deepseek-ai/dsh-client-store': compiledModule('@deepseek-ai/dsh-client-store', ClientStore),
  } satisfies Partial<Record<PlatformModule, DshClientModuleManifest>>)
}

/**
 * Supply the same table to an in-process assembly that compiles the Client libraries from source.
 *
 * Such a shell bundles their JavaScript and styles in one build graph, so the client-store carries no
 * `staticLinked` manifest and {@link getStaticModules} refuses it. The ids and their order are the same,
 * because a module request names the same module either way.
 * @returns Registrations whose factories return the imported source namespaces unchanged.
 */
export function getSourceStaticModules(): readonly DshClientModuleManifest[] {
  return Object.values({
    '@deepseek-ai/cordis': platform('@deepseek-ai/cordis', Cordis),
    'zod': platform('zod', Zod),
    '@deepseek-ai/dsh-client-store': platform('@deepseek-ai/dsh-client-store', ClientStore),
  } satisfies Partial<Record<PlatformModule, DshClientModuleManifest>>)
}
