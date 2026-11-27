/**
 * The router's current route is a live object. Save a shallow copy before
 * navigating so a later route change cannot rewrite the value we intend to
 * return to.
 */
export function copyRoute<T extends object>(route: T): T {
  return { ...route }
}
