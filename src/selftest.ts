import { t, type MessageKey } from './i18n.ts'
import { feedKind, type FeedKind } from './route.ts'
import { defaults, type Settings, type Store } from './settings.ts'
import { CAROUSEL, hideSelectors } from './tweaks.ts'
import { ACTIONS, COMPOSE, DOCK, NAV, POST, RAIL, TIMELINE, TIMELINE_ITEM, VIEWS } from './x.ts'

declare const GM_registerMenuCommand: ((name: string, run: () => void) => unknown) | undefined
declare const unsafeWindow: Window | undefined

type Switch = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]
type Outcome = string | null // null: as it should be; 'skip' or 'skip: why': cannot tell here; another string: what is wrong
/**
 * A check. One of X's marks, run as the page is; or what a switch does, run with the switch off
 * and then on, whatever the user set, and set back after. `slow` waits for xnote's next page check.
 */
export type Check =
  | { name: string; when?: (path: string) => boolean; run: () => Outcome }
  | { name: string; when?: (path: string) => boolean; switch: Switch; slow?: boolean; run: (on: boolean) => Outcome }
export type Result = { name: string; result: 'pass' | 'fail' | 'skip'; note: string }
type Trial = Pick<Store, 'trial'>

// The switches that need clicks, hovers or another window: docs/testing.md, the playbook, has them.
export const PLAYBOOK: Switch[] = [
  'detailOverlay', 'sheetCollapse', 'mediaCtrlPreview', 'resumeForYou', 'resumeFollowing', 'resumeLists',
  'shareImage', 'downloadExternal', 'articleTocPinned', 'menuNormalFont', 'monochromeFollow',
  'shareReply', 'shareRetweet', 'shareLike', 'shareViews', 'shareBookmark', 'shareShare', 'shareAllImages', 'shareAllColumn',
]

const settle = (slow: boolean | undefined) =>
  slow ? new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 300)))) : Promise.resolve()

const skipped = (note: Outcome) => note !== null && /^skip(: |$)/.test(note)
const outcome = (name: string, note: Outcome): Result =>
  skipped(note) ? { name, result: 'skip', note: note!.replace(/^skip(: )?/, '') } : { name, result: note ? 'fail' : 'pass', note: note ?? '' }
const attempt = (run: () => Outcome): Outcome => {
  try {
    return run()
  } catch (error) {
    return String(error)
  }
}

/**
 * Runs every check; a switch's check runs off, then on, in a trial the store does not save. It
 * fails if either fails, and passes only if both pass: half a check would prove nothing.
 * The last row lists the switches that no check and no playbook step covers.
 */
export async function runChecks(checks: Check[], store: Trial, path: string): Promise<Result[]> {
  const results: Result[] = []
  for (const check of checks) {
    if (check.when && !check.when(path)) {
      results.push({ name: check.name, result: 'skip', note: '' })
      continue
    }
    if (!('switch' in check)) {
      results.push(outcome(check.name, attempt(check.run)))
      continue
    }
    const notes: Outcome[] = []
    for (const on of [false, true]) {
      const undo = store.trial({ enabled: true, [check.switch]: on })
      await settle(check.slow)
      notes.push(attempt(() => check.run(on)))
      undo()
      await settle(check.slow)
    }
    const [off, on] = notes
    const failed = [off && !skipped(off) ? `off: ${off}` : '', on && !skipped(on) ? `on: ${on}` : ''].filter(Boolean).join(' · ')
    results.push(outcome(check.name, failed || off || on || null))
  }
  const covered = new Set<string>([...PLAYBOOK, ...checks.flatMap((check) => ('switch' in check ? [check.switch] : []))])
  const missing = Object.keys(defaults).filter((key) => key !== 'enabled' && typeof defaults[key as keyof Settings] === 'boolean' && !covered.has(key))
  results.push(outcome('coverage', missing.length ? `no check: ${missing.join(', ')}` : null))
  return results
}

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
const shown = (element: Element) => element.checkVisibility({ visibilityProperty: true })
const found = (selector: string): Outcome => (all(selector).length ? null : `not found: ${selector}`)
const onFeed = (path: string) => feedKind(path) !== null && feedKind(path) !== 'keep'
// The colour X's brand blue resolves to here, as an element would paint it.
const brandBlue = () => {
  const probe = document.body.appendChild(document.createElement('i'))
  probe.style.color = 'var(--x-btn-brand, #1d9bf0)'
  const color = getComputedStyle(probe).color
  probe.remove()
  return color
}
// The key tells apart switches whose labels are the same.
const label = (key: MessageKey) => `${t(key)} (${key})`

/** A switch that hides things: some show while it is off, none while it is on. */
const hides = (key: Switch, selectors: string[]): Check => ({
  name: label(key as MessageKey),
  switch: key,
  run: (on) => {
    const elements = all(selectors.join(','))
    if (!elements.length) return 'skip' // nothing of it on this page
    const visible = elements.filter(shown).length
    if (on) return visible ? `${visible} of ${elements.length} still shown` : null
    return visible ? null : 'skip: hidden here by something else'
  },
})

export function checksFor(isBroken: () => boolean): Check[] {
  const cards = () => all(TIMELINE_ITEM).filter((li) => li.offsetHeight > 0)
  const masonry = (key: Switch, kind: FeedKind): Check => ({
    name: label(key as MessageKey),
    when: (path) => feedKind(path) === kind,
    switch: key,
    slow: true,
    run: (on) => {
      if (on && isBroken()) return 'the timeline virtualizer was not found'
      const active = document.documentElement.classList.contains('xnote-masonry')
      if (active !== on) return `masonry is ${active ? 'on' : 'off'}`
      if (!on) return null
      const lanes = Number(document.querySelector<HTMLElement>('ul.xnote-grid')?.style.getPropertyValue('--xnote-lanes'))
      return lanes >= 1 ? null : 'no lanes on the list'
    },
  })
  // The dock's buttons, in their order: search, back to top, refresh.
  const dockButton = (key: Switch, index: number): Check => ({
    name: label(key as MessageKey),
    when: onFeed,
    switch: key,
    run: (on) => {
      const button = document.querySelectorAll('#xnote-dock > *')[index]
      if (!button) return 'not found: #xnote-dock button'
      return shown(button) === on ? null : `shown: ${shown(button)}`
    },
  })
  return [
    // X's marks that xnote finds its way by. One gone means X changed and xnote needs an update.
    { name: 'NAV', run: () => found(NAV) },
    { name: 'RAIL', run: () => found(RAIL) },
    { name: 'COMPOSE', run: () => found(COMPOSE) },
    { name: 'DOCK', run: () => found(DOCK) },
    { name: 'TIMELINE', when: onFeed, run: () => found(TIMELINE) },
    {
      name: 'POST',
      when: onFeed,
      run: () => {
        const list = cards()
        if (list.length < 3) return 'skip' // still loading
        const posts = list.filter((li) => li.querySelector(POST)).length
        return posts * 2 >= list.length ? null : `${posts} of ${list.length} cards hold ${POST}`
      },
    },
    { name: 'ACTIONS', when: onFeed, run: () => (all(POST).length ? found(`${POST} ${ACTIONS}`) : 'skip') },
    { name: 'VIEWS', when: onFeed, run: () => (all(ACTIONS).length ? found(`${ACTIONS} ${VIEWS}`) : 'skip') },
    { name: 'xnote entry', run: () => found('#xnote-entry') },
    { name: 'nav toggle', run: () => found('.xnote-nav-toggle') },
    { name: 'xnote dock', when: onFeed, run: () => found('#xnote-dock') },

    // What each switch does on this page.
    masonry('masonryHome', 'home'),
    masonry('masonryProfile', 'profile'),
    masonry('masonrySearch', 'search'),
    {
      name: label('wideLayout'),
      when: onFeed,
      switch: 'wideLayout',
      slow: true,
      run: (on) => (document.documentElement.classList.contains('xnote-wide') === on ? null : 'the page did not follow'),
    },
    {
      name: label('navNarrow'),
      switch: 'navNarrow',
      slow: true,
      run: (on) => {
        const rail = document.querySelector(RAIL)
        if (!rail) return `not found: ${RAIL}`
        const narrow = getComputedStyle(rail).getPropertyValue('--x-sidebar-expanded').trim() === '0'
        if (!on && narrow) return 'skip' // X itself draws it narrow in a small window
        return narrow === on ? null : `narrow: ${narrow}`
      },
    },
    dockButton('dockSearch', 0),
    dockButton('dockTop', 1),
    dockButton('dockRefresh', 2),
    {
      name: `${label('birdLogo')}: logo`,
      switch: 'birdLogo',
      run: (on) => {
        const logo = document.querySelector(`${RAIL} a[href="/home"]:not(${NAV} a) svg`)
        if (!logo) return 'no logo in the navigation'
        const path = logo.querySelector('path')
        const bird = getComputedStyle(logo).maskImage !== 'none' || (path !== null && getComputedStyle(path).getPropertyValue('d').includes('23.643'))
        return bird === on ? null : `the logo is ${bird ? 'the bird' : 'X'}`
      },
    },
    {
      name: `${label('birdLogo')}: tab`,
      switch: 'birdLogo',
      run: (on) => {
        const bar = all('[data-tab-underline]').find(shown)
        if (!bar) return 'skip'
        const blue = getComputedStyle(bar).backgroundColor === brandBlue()
        return blue === on ? null : `the tab bar is ${getComputedStyle(bar).backgroundColor}`
      },
    },
    {
      name: label('mediaGrid'),
      switch: 'mediaGrid',
      run: (on) => {
        const carousel = document.querySelector(CAROUSEL)
        if (!carousel) return 'skip'
        return (getComputedStyle(carousel).display === 'grid') === on ? null : `display: ${getComputedStyle(carousel).display}`
      },
    },
    {
      name: label('premiumCheck'),
      switch: 'premiumCheck',
      run: (on) => {
        const tick = document.querySelector('svg:has(> use[href="#icon-verified-premium-color"])')
        if (!tick) return 'skip'
        return (getComputedStyle(tick).maskImage !== 'none') === on ? null : 'the tick did not follow'
      },
    },
    {
      name: label('navNormalFont'),
      switch: 'navNormalFont',
      run: (on) => {
        const item = all(`${NAV} span[data-label]`).find(shown)
        if (!item) return 'skip'
        const normal = getComputedStyle(item).fontSize === getComputedStyle(document.documentElement).fontSize
        if (!on && normal) return 'skip' // X's own size is the same
        return normal === on ? null : `font-size: ${getComputedStyle(item).fontSize}`
      },
    },
    ...Object.entries(hideSelectors()).map(([key, selectors]) => hides(key as Switch, selectors)),
  ]
}

const CSS = `
dialog.xnote-selftest { max-width: min(760px, 92vw); max-height: 80vh; padding: 16px 20px; border: 0; border-radius: 16px; background: Canvas; color: CanvasText; font: 14px/1.5 system-ui, sans-serif; }
dialog.xnote-selftest::backdrop { background: rgb(0 0 0 / 0.4); }
.xnote-selftest table { border-collapse: collapse; width: 100%; }
.xnote-selftest td { padding: 4px 8px; border-top: 1px solid color-mix(in srgb, CanvasText 12%, transparent); vertical-align: top; }
.xnote-selftest td:last-child { opacity: 0.7; word-break: break-all; }
`
const MARK = { pass: '✅', fail: '❌', skip: '⏭️' }

/** "xnote self-check" in the userscript manager's menu; also window.xnoteSelfTest() for scripted runs. */
export function installSelfTest(store: Store, isBroken: () => boolean) {
  let running: Promise<Result[]> | null = null
  const run = () => (running ??= runChecks(checksFor(isBroken), store, location.pathname).finally(() => void (running = null)))
  const show = async () => {
    const dialog = document.createElement('dialog')
    dialog.className = 'xnote-selftest'
    const style = document.createElement('style')
    style.textContent = CSS
    const title = document.createElement('h2')
    title.textContent = `${t('selfTest')} · ${location.pathname} …`
    dialog.append(style, title)
    dialog.addEventListener('close', () => dialog.remove())
    dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
    document.body.append(dialog)
    dialog.showModal()
    const results = await run()
    const count = (result: Result['result']) => results.filter((r) => r.result === result).length
    title.textContent = `${t('selfTest')} · ${location.pathname} · ✅ ${count('pass')} ❌ ${count('fail')} ⏭️ ${count('skip')}`
    const table = document.createElement('table')
    // Failures first, then passes, then skips.
    for (const r of [...results].sort((a, b) => 'fps'.indexOf(a.result[0]!) - 'fps'.indexOf(b.result[0]!))) {
      const row = table.insertRow()
      for (const text of [MARK[r.result], r.name, r.note]) row.insertCell().textContent = text
    }
    dialog.append(table)
  }
  if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand(t('selfTest'), () => void show())
  const page = typeof unsafeWindow === 'object' ? unsafeWindow : window
  ;(page as Window & { xnoteSelfTest?: typeof run }).xnoteSelfTest = run
}
