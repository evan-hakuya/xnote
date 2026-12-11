import { t, type MessageKey } from './i18n.ts'
import { feedKind } from './route.ts'
import type { Settings, Store } from './settings.ts'
import { ACTIONS, action, COMPOSE, DOCK, NAV, POST, RAIL, TIMELINE, TIMELINE_ITEM, VIEWS } from './x.ts'

declare const GM_registerMenuCommand: ((name: string, run: () => void) => unknown) | undefined
declare const unsafeWindow: (Window & { xnoteSelfTest?: () => Result[] }) | undefined

/** A check: what it needs (a page, a switch) and what it finds. `run` returns null when all is well, or why not. */
export type Check = {
  name: string
  when?: (values: Settings, path: string) => boolean
  run: () => string | null | 'skip'
}
export type Result = { name: string; result: 'pass' | 'fail' | 'skip'; note: string }

/** Runs every check: skipped when it does not apply here, failed with its reason, or on a throw. */
export function runChecks(checks: Check[], values: Settings, path: string): Result[] {
  return checks.map(({ name, when, run }) => {
    if (when && !when(values, path)) return { name, result: 'skip', note: '' }
    try {
      const note = run()
      return note === 'skip' ? { name, result: 'skip', note: '' } : { name, result: note ? 'fail' : 'pass', note: note ?? '' }
    } catch (error) {
      return { name, result: 'fail', note: String(error) }
    }
  })
}

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
const shown = (element: Element) => element.checkVisibility({ visibilityProperty: true })
/** X's mark is still on the page: the selector finds something. */
const found = (selector: string) => (all(selector).length ? null : `not found: ${selector}`)
/** A switch that hides something: none of it shows; skipped where there is none. */
const hidden = (selector: string) => () => {
  const elements = all(selector)
  if (!elements.length) return 'skip'
  const visible = elements.filter(shown).length
  return visible ? `${visible} of ${elements.length} still shown: ${selector}` : null
}
const on = (key: keyof Settings) => (values: Settings) => values.enabled && values[key] === true
const onFeed = (_: Settings, path: string) => feedKind(path) !== null && feedKind(path) !== 'keep'
// The colour X's brand blue resolves to here, as an element would paint it.
const brandBlue = () => {
  const probe = document.body.appendChild(document.createElement('i'))
  probe.style.color = 'var(--x-btn-brand, #1d9bf0)'
  const color = getComputedStyle(probe).color
  probe.remove()
  return color
}
const label = (key: MessageKey) => t(key)

export function checksFor(isBroken: () => boolean): Check[] {
  // The cards of the timeline on screen that hold anything.
  const cards = () => all(`${TIMELINE_ITEM}`).filter((li) => li.offsetHeight > 0)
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

    // What the switches that are on do on this page.
    {
      name: 'masonry',
      when: (values, path) => values.enabled && feedKind(path) !== null && feedKind(path) !== 'keep',
      run: () => {
        if (isBroken()) return 'the timeline virtualizer was not found'
        if (!document.documentElement.classList.contains('xnote-masonry')) return 'skip' // off for this kind of page
        const grid = document.querySelector<HTMLElement>('ul.xnote-grid')
        if (!grid) return 'no ul.xnote-grid'
        const lanes = Number(grid.style.getPropertyValue('--xnote-lanes'))
        return lanes >= 1 ? null : 'no lanes on the list'
      },
    },
    {
      name: `${label('birdLogo')}: logo`,
      when: on('birdLogo'),
      run: () => {
        const logo = document.querySelector(`${RAIL} a[href="/home"]:not(${NAV} a) svg`)
        if (!logo) return 'no logo in the navigation'
        const style = getComputedStyle(logo)
        const path = logo.querySelector('path')
        const bird = style.maskImage !== 'none' || (path !== null && getComputedStyle(path).getPropertyValue('d').includes('23.643'))
        return bird ? null : 'the logo is not the bird'
      },
    },
    {
      name: `${label('birdLogo')}: tab`,
      when: on('birdLogo'),
      run: () => {
        const bar = all('[data-tab-underline]').find(shown)
        if (!bar) return 'skip'
        return getComputedStyle(bar).backgroundColor === brandBlue() ? null : `tab underline is ${getComputedStyle(bar).backgroundColor}`
      },
    },
    { name: label('hideViews'), when: on('hideViews'), run: hidden(`[role="group"] ${VIEWS}`) },
    { name: label('hideGrok'), when: on('hideGrok'), run: hidden(`${NAV} a[href="/i/grok"]`) },
    { name: label('hideReplyButton'), when: on('hideReplyButton'), run: hidden(`[role="group"] ${action('reply')}`) },
    { name: label('hideRetweetButton'), when: on('hideRetweetButton'), run: hidden(`[role="group"] ${action('retweet')}`) },
    { name: label('hideLikeButton'), when: on('hideLikeButton'), run: hidden(`[role="group"] ${action('like')}`) },
    { name: label('hideBookmarkButton'), when: on('hideBookmarkButton'), run: hidden(`[role="group"] ${action('bookmark')}`) },
    { name: label('hideShareButton'), when: on('hideShareButton'), run: hidden(`[role="group"] ${action('share')}`) },
  ]
}

const CSS = `
dialog.xnote-selftest { max-width: min(720px, 92vw); max-height: 80vh; padding: 16px 20px; border: 0; border-radius: 16px; background: Canvas; color: CanvasText; font: 14px/1.5 system-ui, sans-serif; }
dialog.xnote-selftest::backdrop { background: rgb(0 0 0 / 0.4); }
.xnote-selftest table { border-collapse: collapse; width: 100%; }
.xnote-selftest td { padding: 4px 8px; border-top: 1px solid color-mix(in srgb, CanvasText 12%, transparent); vertical-align: top; }
.xnote-selftest td:last-child { opacity: 0.7; word-break: break-all; }
`
const MARK = { pass: '✅', fail: '❌', skip: '⏭️' }

/** "xnote self-check" in the userscript manager's menu; also window.xnoteSelfTest() for scripted runs. */
export function installSelfTest(store: Store, isBroken: () => boolean) {
  const run = () => runChecks(checksFor(isBroken), store.get(), location.pathname)
  const show = () => {
    const results = run()
    const dialog = document.createElement('dialog')
    dialog.className = 'xnote-selftest'
    const style = document.createElement('style')
    style.textContent = CSS
    const failed = results.filter((r) => r.result === 'fail').length
    const title = document.createElement('h2')
    title.textContent = `${t('selfTest')} · ${location.pathname} · ❌ ${failed}`
    const table = document.createElement('table')
    for (const r of results) {
      const row = table.insertRow()
      for (const text of [MARK[r.result], r.name, r.note]) row.insertCell().textContent = text
    }
    dialog.append(style, title, table)
    dialog.addEventListener('close', () => dialog.remove())
    dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
    document.body.append(dialog)
    dialog.showModal()
  }
  if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand(t('selfTest'), show)
  const page = typeof unsafeWindow === 'object' ? unsafeWindow : window
  ;(page as Window & { xnoteSelfTest?: () => Result[] }).xnoteSelfTest = run
}
