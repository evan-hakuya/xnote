import { addStyle, onPageChange, queuePageCheck } from './page.ts'
import { feedKind, type FeedKind } from './route.ts'
import type { Settings, Store } from './settings.ts'
import { ACTIONS, findVirtualizer, interceptOptions, TIMELINE, type Virtualizer, VIEWS } from './x.ts'

const switchFor = {
  home: 'masonryHome',
  profile: 'masonryProfile',
  search: 'masonrySearch',
} as const satisfies Record<FeedKind, keyof Settings>

// X's page is a centred box that sets the main column's width in a variable; the sidebar is an
// aside next to <main>. On a masonry page the main column takes the sidebar's place too.
const CSS = `
html.xnote-masonry body > div:has(main) { --x-main-column-width: 100% !important; }
html.xnote-masonry.xnote-wide body > div:has(main) { max-width: none !important; }
html.xnote-masonry :has(> main) > aside { display: none !important; }
html.xnote-masonry main { --x-timeline-max-width: none; }
/* A profile's banner is 3:1 of its width: keep the height it has at X's 600px. */
html.xnote-profile main a[href$="/header_photo"] > div { aspect-ratio: auto; height: 200px; }
html.xnote-masonry div:has(> ul.xnote-grid) { padding-inline: var(--xnote-gap); }
/* X places each item from its virtualizer's lane; xnote only gives the lane its left and width. */
ul.xnote-grid { --xnote-column: calc((100% - (var(--xnote-lanes) - 1) * var(--xnote-gap)) / var(--xnote-lanes)); margin-top: var(--xnote-gap) !important; }
ul.xnote-grid > li[data-index] { width: var(--xnote-column) !important; left: calc(var(--xnote-lane, 0) * (var(--xnote-column) + var(--xnote-gap))) !important; }
ul.xnote-grid > li > * { border: 1px solid rgb(128 128 128 / 0.28); border-radius: 16px; overflow: hidden; }
/* A card is narrow: each button takes the width its count needs instead of an equal share, and
   its hover pill is 6px from the icon instead of 10px. The row overhangs the text by the same 6px
   (X: 8px), so the first icon still lines up with the text. */
ul.xnote-grid ${ACTIONS} { margin-inline: -6px; width: calc(100% + 12px); }
ul.xnote-grid ${ACTIONS} > div { flex: 0 1 auto; }
ul.xnote-grid ${ACTIONS} :is(button, a) > span:has(> svg) { padding-inline: 6px; }
/* If it still runs out of room, drop the numbers that matter least: first the views, then the
   reposts. The icons always stay. Measured: every count fits in 310px, without the views in 275px. */
ul.xnote-grid ${ACTIONS} { container-type: inline-size; }
@container (width < 310px) { ul.xnote-grid ${ACTIONS} ${VIEWS} span[dir] { display: none; } }
@container (width < 275px) { ul.xnote-grid ${ACTIONS} [data-engagement-action="retweet"] span[dir] { display: none; } }
`

type Lanes = { lanes: number; gap: number } | null

/**
 * X makes a new virtualizer when the user comes back to a feed, with one lane and the sizes it
 * kept, which hold lanes. Turning the lanes on after that throws the sizes away and the page
 * drifts, so a list that comes back with lanes gets them from the start.
 */
export function restoredLanes(options: Virtualizer['options'], want: Lanes) {
  const cache = options.initialMeasurementsCache
  if (!want || options.lanes !== 1 || !Array.isArray(cache) || !cache.some((size) => size?.lane > 0)) return options
  return { ...options, ...want }
}

/** How many cards of at least `minWidth` px fit side by side in `width` px. */
export function columnsFor(width: number, minWidth: number, gap: number) {
  return Math.max(1, Math.floor((width + gap) / (minWidth + gap)))
}

/**
 * Keeps `lanes` and `gap` on X's virtualizer: X passes its own options on every render, so they
 * are added back each time. Returns the setter; null gives X its own options back.
 */
export function keepLanes(v: Virtualizer, changed: () => void) {
  let want: Lanes = null
  let own = v.options
  const set = v.setOptions.bind(v)
  v.setOptions = (options) => {
    own = options
    // X's own lane mode ("estimate"): "measured" lost the place on return, as X keeps only part of its sizes.
    set(want ? {
      ...options, ...want,
      onChange: (instance, sync) => { options.onChange?.(instance, sync); changed() },
    } : options)
  }
  return (next: Lanes) => {
    want = next
    v.setOptions(own)
    v.notify?.(false) // X renders again with the new options
  }
}

export function installMasonry(store: Store) {
  let broken = false
  let active: { ul: HTMLElement; set: (next: Lanes) => void; v: Virtualizer; lanes: number; gap: number; width: number } | null = null
  const setters = new WeakMap<Virtualizer, ReturnType<typeof keepLanes>>()
  let queued = false
  let last: Lanes = null // the lanes of the last feed, for the next list X makes

  // The lane of each item, from the virtualizer's measurements.
  const placeItems = () => {
    queued = false
    if (!active) return
    for (const li of active.ul.children as HTMLCollectionOf<HTMLElement>) {
      const lane = String(active.v.measurementsCache[Number(li.dataset.index)]?.lane ?? 0)
      if (li.style.getPropertyValue('--xnote-lane') !== lane) li.style.setProperty('--xnote-lane', lane)
    }
  }
  const queuePlace = () => {
    if (!queued) (queued = true), requestAnimationFrame(placeItems)
  }
  const items = new MutationObserver(queuePlace)

  const fit = () => {
    if (!active) return
    // Behind xnote's popup X keeps the feed outside <main>, in a box of its 600px: the feed keeps
    // its width, or X sizes every card again and loses the place when the popup closes.
    const pinned = active.width > 0 && document.documentElement.classList.contains('xnote-sheet')
    if (pinned !== !!active.ul.style.width) active.ul.style.width = pinned ? `${active.width}px` : ''
    if (pinned) return
    active.width = active.ul.clientWidth
    const { cardMinWidth, cardGap } = store.get()
    // The list's width comes from CSS alone, so this does not change it.
    const lanes = columnsFor(active.ul.clientWidth, cardMinWidth, cardGap)
    active.ul.style.setProperty('--xnote-lanes', String(lanes))
    if (lanes === active.lanes && cardGap === active.gap) return
    Object.assign(active, { lanes, gap: cardGap })
    last = { lanes, gap: cardGap }
    active.set(last)
    queuePlace()
  }
  const resizes = new ResizeObserver(fit)

  const stop = () => {
    if (!active) return
    resizes.disconnect()
    items.disconnect()
    active.set(null)
    active.ul.classList.remove('xnote-grid')
    active.ul.style.width = ''
    for (const li of active.ul.children as HTMLCollectionOf<HTMLElement>) li.style.removeProperty('--xnote-lane')
    active = null
  }

  const masonryHere = () => {
    const kind = feedKind(location.pathname)
    const values = store.get()
    return values.enabled && kind !== null && kind !== 'keep' && values[switchFor[kind]]
  }

  const sync = () => {
    const kind = feedKind(location.pathname)
    const values = store.get()
    const root = document.documentElement
    root.classList.toggle('xnote-wide', values.enabled && values.wideLayout)
    // A layer above the feed, or xnote's popup of a post: X keeps the feed mounted behind it, so
    // its lanes stay; one lane meanwhile would size every card again and lose the place on return.
    if (kind === 'keep' || root.classList.contains('xnote-sheet')) return
    root.style.setProperty('--xnote-gap', `${values.cardGap}px`)
    const wanted = values.enabled && kind !== null && values[switchFor[kind]]
    const ul = wanted ? document.querySelector<HTMLElement>(TIMELINE) : null
    if (ul && ul === active?.ul) return fit()
    stop()
    const v = ul?.firstElementChild ? findVirtualizer(ul.firstElementChild) : null
    // X changed its internals: leave its single column (ADR-0004). Checked again on the next page.
    if (ul && !v && !broken) console.warn('[xnote] masonry is off: the timeline virtualizer was not found')
    broken = !!ul && !v
    // Wide before the list arrives, so the page does not jump.
    root.classList.toggle('xnote-masonry', wanted && !broken)
    root.classList.toggle('xnote-profile', wanted && !broken && kind === 'profile')
    if (!ul || !v) return
    interceptOptions(v, (options) => (masonryHere() ? restoredLanes(options, last) : options))
    if (!setters.has(v)) setters.set(v, keepLanes(v, queuePlace))
    active = { ul, v, set: setters.get(v)!, lanes: 0, gap: -1, width: 0 }
    ul.classList.add('xnote-grid')
    items.observe(ul, { childList: true, subtree: true, attributeFilter: ['data-index'] })
    resizes.observe(ul)
    fit()
  }

  addStyle(CSS)
  onPageChange(sync)
  store.subscribe(queuePageCheck)

  // X restores the feed's position itself; a popup can close once the page is back there.
  const isReadingPositionReady = (top: number) => !!active?.ul.isConnected && Math.abs(scrollY - top) < 4
  return { isBroken: () => broken, isReadingPositionReady }
}
