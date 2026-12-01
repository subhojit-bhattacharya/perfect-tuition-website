/**
 * Internal links have to survive being served from a sub-path.
 *
 * The apex build leaves `base` at `/`, so `path()` is the identity and the
 * emitted HTML is byte-identical to the hand-written root-absolute hrefs it
 * replaced. The github.io preview build sets `base` to `/perfect-tuition/`, and
 * every internal link has to carry that prefix: Astro rewrites the asset URLs
 * it generates itself, but never the ones written by hand.
 */

// Astro normalises `base` into `BASE_URL`, but whether it keeps the trailing
// slash follows `trailingSlash`. Pin it here so callers can just concatenate.
const BASE = import.meta.env.BASE_URL.endsWith("/")
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

/** `path("contact/")` — `/contact/` at the apex, `/perfect-tuition/contact/` on the preview. */
export function path(relative: string): string {
  return BASE + relative;
}

/** The site root as served, always trailing-slashed. `path("")` reads worse. */
export const ROOT = BASE;

/**
 * True when the site is being served from a sub-path — which, for this repo,
 * only ever happens on the github.io preview. Pages that assert an identity
 * (canonical, JSON-LD) and the crawler directives both key off it.
 */
export const IS_PREVIEW = BASE !== "/";
