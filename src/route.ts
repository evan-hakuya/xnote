export type FeedKind = 'home' | 'profile' | 'search' | 'history' | 'list'

// First path segments that are X pages, not user names.
const RESERVED = new Set([
  'home', 'explore', 'search', 'hashtag', 'notifications', 'messages', 'compose', 'settings', 'i',
  'jobs', 'communities', 'intent', 'share', 'login', 'logout', 'signup', 'account', 'tos', 'privacy',
])
const PROFILE_TABS = new Set(['with_replies', 'highlights', 'articles', 'likes'])
// Routes that X shows as a layer above the page the user came from.
const LAYER = /^\/(compose\/|intent\/|i\/keyboard_shortcuts|i\/display|[^/]+\/(photo|header_photo)$|.+\/status\/\d+\/(photo|video)\/)/

/** X's media viewer: a layer above the page, at `/<user>/status/<id>/photo/<n>` or `.../video/<n>`. */
export function isMediaLayer(pathname: string) {
  return /\/status\/\d+\/(photo|video)\/\d+$/.test(pathname)
}

/** X's focus page of a long-form article, at `/<user>/article/<id>`. */
export function isArticlePage(pathname: string) {
  return /^\/[^/]+\/article\/\d+$/.test(pathname)
}

/**
 * Says which kind of feed a path shows. `'keep'` means a layer route: the page below it is
 * unknown from the path alone, so the caller must leave its current state as it is.
 */
export function feedKind(pathname: string): FeedKind | 'keep' | null {
  if (LAYER.test(pathname)) return 'keep'
  const [first, second, ...rest] = pathname.split('/').filter(Boolean)
  if (first === 'home' && !second) return 'home'
  if (first === 'search' || first === 'hashtag') return 'search'
  // Bookmarks and likes; and the posts of a list, not its members or the page of all lists.
  if (first === 'i' && (second === 'history' || second === 'bookmarks')) return 'history'
  if (first === 'i' && second === 'lists' && rest.length === 1 && /^\d+$/.test(rest[0]!)) return 'list'
  if (!first || RESERVED.has(first) || rest.length) return null
  return !second || PROFILE_TABS.has(second) ? 'profile' : null
}

/**
 * The path of the page on screen. X's windows above a page, such as "Add to list", have an address
 * of their own in the address bar (a route mask); the page below is in the history state. The
 * layers that feedKind() knows keep their own path, for the code that looks for them.
 */
export function pagePath(path = location.pathname, state: unknown = history.state) {
  const below = (state as { __tempLocation?: { pathname?: string } } | null)?.__tempLocation?.pathname
  return below && feedKind(path) !== 'keep' ? below : path
}
