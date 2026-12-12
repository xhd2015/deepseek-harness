/**
 * Composer draft mirroring, node half. The browser half ships through
 * `exports["./client"]` and is discovered from the `dsh.client` declaration.
 */

/** Host plugin body — a pure UI plugin has no host-side behavior. */
export function apply(): void {}
