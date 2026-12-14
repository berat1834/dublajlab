import type { PublicDub } from '@/types';

/** Page size of the public feed; the backend default is the same. */
export const PUBLIC_DUBS_PAGE_SIZE = 24;

/** Refreshes counts of dubs already listed, keeping their order and the scroll position. */
export function refreshDubs(current: PublicDub[], fresh: PublicDub[]): PublicDub[] {
  const byId = new Map(fresh.map((dub) => [dub.project_id, dub]));
  return current.map((dub) => byId.get(dub.project_id) ?? dub);
}

/**
 * Appends a feed page, skipping dubs already shown. A dub published while the
 * user scrolls shifts later pages by one, so a page can repeat an item.
 */
export function appendUniqueDubs(current: PublicDub[], page: PublicDub[]): PublicDub[] {
  const seen = new Set(current.map((dub) => dub.project_id));
  return [...current, ...page.filter((dub) => !seen.has(dub.project_id))];
}
