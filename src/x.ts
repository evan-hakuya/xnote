// Everything xnote knows about X's new web front end (x-web) lives here: the page marks and how
// to read posts from its Relay store. docs/x-web.md lists where each one was found; ADR-0004 says why.
import { fibers } from './react.ts'

// The page
// The side navigation: the nav with Home in it, not the sidebar's footer.
export const NAV = 'nav:has(> a[href="/home"])'
export const MORE = `${NAV} > button[aria-haspopup="menu"]`
export const COMPOSE = '#sidebar-compose-post'
export const DOCK = '[data-slot="xds-dock"]'
export const SEARCH_INPUT = '[data-testid="SearchBox_Search_Input"]'
export const icon = (name: string) => `svg[data-icon="${name}"]`

// Posts
export const POST = '[role="link"][data-href*="/status/"]'
export type Action = 'reply' | 'retweet' | 'like' | 'bookmark' | 'share' | 'media'
export const action = (name: Action) => `[data-engagement-action="${name}"]`
export const VIEWS = 'a[href$="/analytics"]'

// Menus
export const MENU_TRIGGER = '[data-slot="xds-menu-trigger"][aria-haspopup="menu"]'
export const MENU = '[role="menu"][data-slot="xds-menu-content"]'
export const MENU_ITEM = '[role="menuitem"][data-slot="xds-menu-item"]'

// The timeline
export const TIMELINE_ITEM = 'main ul > li[data-index]'
export const TIMELINE = 'main ul:has(> li[data-index])'
export const MEDIA_VIEWER = '[role="dialog"][data-slot="xds-modal-surface"]'

/** The TanStack Virtual instance behind a timeline (private, checked). */
export type Virtualizer = {
  options: { lanes?: number; gap?: number; onChange?: (instance: Virtualizer, sync: boolean) => void; [name: string]: unknown }
  setOptions(options: Virtualizer['options']): void
  measurementsCache: ({ lane: number } | undefined)[]
  notify?(sync: boolean): void
}

/** The Virtualizer of the list an item is in: the state of a hook a few components up. */
export function findVirtualizer(item: Element): Virtualizer | null {
  for (const fiber of fibers(item).slice(0, 20)) {
    for (let hook = fiber.memoizedState, i = 0; hook && typeof hook === 'object' && i < 200; hook = hook.next, i++) {
      const state = hook.memoizedState
      if (typeof state?.setOptions === 'function' && typeof state.getVirtualItems === 'function' &&
          Array.isArray(state.measurementsCache) && state.options) return state
    }
  }
  return null
}

/** Records of X's Relay store, by id. `__ref` / `__refs` point at other records. */
export type Source = { get(id: string): Record<string, unknown> | null | undefined }

/** The store's records, from the Relay environment that X hands down from its root (private, checked). */
export function relaySource(root: Element | null = document.getElementById('root') ?? document.body.firstElementChild): Source | null {
  const key = root && Object.keys(root).find((name) => name.startsWith('__reactContainer$'))
  let fiber = key ? (root as any)[key] : null
  for (let i = 0; fiber && i < 50; i++, fiber = fiber.child) {
    const store = fiber.memoizedProps?.environment?.getStore?.()
    if (typeof store?.getSource === 'function') return store.getSource()
  }
  return null
}

/** A record with its links followed, `depth` levels down. Resolver records are skipped: they are huge. */
export function resolve(source: Source, id: string, depth = 8): any {
  const record = source.get(id)
  if (!record || depth < 0) return null
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record)) {
    if (key.startsWith('$r:') || key === '__RELAY_RESOLVER__') continue
    const link = value as { __ref?: string; __refs?: string[] } | null
    out[key] = typeof link?.__ref === 'string' ? resolve(source, link.__ref, depth - 1)
      : Array.isArray(link?.__refs) ? link.__refs.map((ref) => resolve(source, ref, depth - 1))
      : value
  }
  return out
}

/** Relay's id of a post: base64 of "Tweet:<rest_id>". */
export const tweetRecordId = (restId: string) => btoa(`Tweet:${restId}`)

export type Post = { id: string; screenName: string; name: string; text: string; media: any[]; quoted: string | null }

/** A post as xnote needs it, or null when the store does not have it. */
export function readPost(source: Source, restId: string): Post | null {
  const tweet = resolve(source, tweetRecordId(restId))
  if (tweet?.__typename !== 'Tweet') return null
  const user = tweet.core?.user_results?.result?.core
  const media = tweet.media_entities2 ?? tweet.legacy?.entities?.media ?? []
  return {
    id: tweet.rest_id,
    screenName: user?.screen_name ?? '',
    name: user?.name ?? '',
    text: tweet.note_tweet?.note_tweet_results?.result?.text ?? tweet.details?.full_text ?? '',
    media: media.filter(Boolean), // ApiMediaEntity, the old API's shape: entityMedia reads it
    quoted: tweet.quoted_tweet_results?.rest_id ?? null,
  }
}

/** The rest_id of the post an element is in, from its link. */
export function postId(element: Element) {
  return element.closest(POST)?.getAttribute('data-href')?.match(/\/status\/(\d+)/)?.[1] ?? null
}

/** The timeline entry behind a list item: X's `item` prop, one fiber up. */
export function timelineEntry(li: Element): { entry_id?: string; content?: { __typename?: string } } | null {
  return fibers(li).map((fiber) => fiber.memoizedProps?.item).find((item) => typeof item?.entry_id === 'string') ?? null
}
