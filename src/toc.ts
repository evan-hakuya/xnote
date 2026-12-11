import { t } from './i18n.ts'
import { addStyle, onPageChange } from './page.ts'
import { isArticlePage, pagePath } from './route.ts'
import type { Store } from './settings.ts'

/* The contents of an article, after Winc's: a dash per entry, dark for what was read, blue and
   longer for the heading being read. Under the pointer the names show on a card; pinned, they lie
   flat beside the article. The first entry is the title, with the pin. */
const CSS = `
.xnote-toc {
  position: absolute; left: 16px; top: 64px; z-index: 1; box-sizing: border-box; width: 52px; max-height: calc(100% - 128px);
  display: flex; flex-direction: column; padding: 6px; border-radius: 12px;
  background: transparent; box-shadow: transparent 0 0 15px, transparent 0 0 3px 1px;
  transition: width 0.25s ease, background-color 0.25s ease, box-shadow 0.25s ease;
}
/* On X's focus page the contents stay in the empty left of the window, beside the article. */
.xnote-toc.xnote-toc-page { position: fixed; top: 72px; z-index: 10; max-height: calc(100vh - 144px); }
.xnote-toc[hidden] { display: none; }
.xnote-toc-head { display: flex; align-items: center; }
.xnote-toc ol { list-style: none; margin: 0; padding: 0; overflow: auto; scrollbar-width: none; display: flex; flex-direction: column; gap: 8px; }
.xnote-toc-head { margin-bottom: 8px; }
.xnote-toc-entry {
  --dash: 14px; display: flex; align-items: center; flex: 1; min-width: 0; padding: 0 8px; border: 0; border-radius: 8px;
  background: none; color: inherit; font: inherit; font-size: 0; text-align: left; cursor: pointer;
}
.xnote-toc-entry::before { content: ''; flex: none; width: var(--dash); height: 2px; border-radius: 1px; background: color-mix(in srgb, currentColor 30%, transparent); }
.xnote-toc-head .xnote-toc-entry::before, .xnote-toc-read .xnote-toc-entry::before { background: color-mix(in srgb, currentColor 75%, transparent); }
.xnote-toc-on .xnote-toc-entry { --dash: 24px; }
.xnote-toc-on .xnote-toc-entry::before { background: rgb(29, 155, 240); }
.xnote-toc-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.xnote-toc-head > button:last-child { display: none; flex: none; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 9999px; background: none; color: color-mix(in srgb, currentColor 40%, transparent); cursor: pointer; }
.xnote-toc-head > button:last-child[aria-pressed="true"] { color: rgb(29, 155, 240); }
.xnote-toc-head svg { width: 16px; height: 16px; fill: currentColor; }
.xnote-toc:is(:hover, .xnote-toc-open) { width: 248px; }
.xnote-toc:hover:not(.xnote-toc-open) { background: var(--xnote-bg); box-shadow: rgba(101, 119, 134, 0.2) 0 0 15px, rgba(101, 119, 134, 0.15) 0 0 3px 1px; }
.xnote-toc:is(:hover, .xnote-toc-open) :is(ol, .xnote-toc-head) { gap: 0; margin: 0; }
.xnote-toc:is(:hover, .xnote-toc-open) .xnote-toc-head > button:last-child { display: grid; }
.xnote-toc:is(:hover, .xnote-toc-open) .xnote-toc-entry { padding: 4px 8px; font-size: 14px; line-height: 20px; }
.xnote-toc:is(:hover, .xnote-toc-open) .xnote-toc-entry::before { margin-right: calc(36px - var(--dash)); }
.xnote-toc:is(:hover, .xnote-toc-open) .xnote-toc-h2 .xnote-toc-name { padding-left: 24px; }
.xnote-toc:is(:hover, .xnote-toc-open) .xnote-toc-h3 .xnote-toc-name { padding-left: 48px; }
.xnote-toc:is(:hover, .xnote-toc-open) .xnote-toc-entry:hover { background: color-mix(in srgb, currentColor 6%, transparent); }
.xnote-toc-on .xnote-toc-name { font-weight: 700; }
`

const PIN_ICON = 'M7 4.5C7 3.12 8.12 2 9.5 2h5C15.88 2 17 3.12 17 4.5v5.26L20.12 16H13v5l-1 2-1-2v-5H3.88L7 9.76V4.5z'
// The article's own title is an h1 too, marked as its title part.
const HEADINGS = ':is(h1, h2, h3):not([data-article-part])'
const READ_VIEW = ':has(> [data-article-part="body"])'

/** The heading being read: the last one whose top is at or above the reading line. */
export function readingIndex(tops: number[], line: number) {
  let index = 0
  tops.forEach((top, at) => { if (top <= line) index = at })
  return index
}

/** An entry of the contents: a dash, then the name, which shows when the contents open. */
function entry(name: string) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'xnote-toc-entry'
  const text = document.createElement('span')
  text.className = 'xnote-toc-name'
  text.textContent = name
  button.append(text)
  return button
}

/**
 * The contents of the article in `scroller`, which scrolls it: an element, or the page itself.
 * `onPin` runs when the user pins or unpins them.
 */
export function createToc(store: Store, scroller: HTMLElement, onPin?: () => void) {
  addStyle(CSS)
  const page = scroller === document.scrollingElement
  let article: Element | null = null
  const element = document.createElement('nav')
  element.className = 'xnote-toc'
  element.hidden = true
  element.setAttribute('aria-label', t('toc'))
  const head = document.createElement('div')
  head.className = 'xnote-toc-head'
  const title = entry('')
  title.addEventListener('click', () => scroller.scrollTo({ top: 0, behavior: 'smooth' }))
  const pin = document.createElement('button')
  pin.type = 'button'
  pin.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${PIN_ICON}"/></svg>`
  const showPin = () => {
    const pinned = store.get().articleTocPinned
    element.classList.toggle('xnote-toc-open', pinned)
    pin.setAttribute('aria-pressed', String(pinned))
    for (const name of ['aria-label', 'data-tip']) pin.setAttribute(name, t(pinned ? 'tocUnpin' : 'articleTocPinned'))
  }
  pin.addEventListener('click', () => {
    store.set('articleTocPinned', !store.get().articleTocPinned)
    onPin?.()
    showPin()
  })
  showPin()
  head.append(title, pin)
  const list = document.createElement('ol')
  const heads = () => (article ? [...article.querySelectorAll(HEADINGS)] : [])
  const topOf = (heading: Element) =>
    heading.getBoundingClientRect().top - (page ? 0 : scroller.getBoundingClientRect().top) + scroller.scrollTop
  // An entry is the n-th heading of the article.
  list.addEventListener('click', (event) => {
    const item = (event.target as Element).closest('li')
    const heading = item && heads()[[...list.children].indexOf(item)]
    if (heading) scroller.scrollTo({ top: topOf(heading) - (page ? 80 : 24), behavior: 'smooth' })
  })
  element.append(head, list)

  /** Marks the heading being read: the one a third of the way down, or the last at the end. */
  const mark = () => {
    const end = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2
    const on = readingIndex(heads().map(topOf), end ? Infinity : scroller.scrollTop + scroller.clientHeight / 3)
    list.querySelectorAll('li').forEach((item, at) => {
      item.classList.toggle('xnote-toc-on', at === on)
      item.classList.toggle('xnote-toc-read', at < on)
    })
  }
  ;(page ? window : scroller).addEventListener('scroll', mark, { passive: true })

  /** Lists the headings of `next`, an article; a post, or an article of one heading, has none. */
  const update = (next: Element | null) => {
    article = next
    const found = heads()
    element.hidden = found.length < 2
    title.firstElementChild!.textContent = next?.querySelector('[data-article-part="title"]')?.textContent ?? ''
    list.replaceChildren(...found.map((heading) => {
      const item = document.createElement('li')
      item.className = `xnote-toc-${heading.tagName.toLowerCase()}`
      item.append(entry(heading.textContent ?? ''))
      return item
    }))
    mark()
  }
  return { element, update }
}

/** The contents on X's focus page of an article, which the expand button of the popup opens. */
export function installPageToc(store: Store) {
  let toc: ReturnType<typeof createToc> | undefined
  onPageChange(() => {
    // The popup's copy of the article stays in the page, hidden, while the focus page is open.
    const view = store.get().enabled && isArticlePage(pagePath())
      ? document.querySelector(`${READ_VIEW}:not(#xnote-cover *)`)
      : null
    if (!view) return void toc?.element.remove()
    if (!toc) {
      toc = createToc(store, document.scrollingElement as HTMLElement)
      toc.element.classList.add('xnote-toc-page')
    }
    if (!toc.element.isConnected) document.body.append(toc.element)
    // X adds the article in parts: list it again when its headings change.
    const key = [...view.querySelectorAll(HEADINGS)].map((heading) => heading.textContent).join('\n')
    if (key === toc.element.dataset.key) return
    toc.element.dataset.key = key
    toc.update(view)
    // The focus page has a theme of its own, dark: the card takes its colours.
    let back: Element | null = view
    while (back && getComputedStyle(back).backgroundColor === 'rgba(0, 0, 0, 0)') back = back.parentElement
    toc.element.style.setProperty('--xnote-bg', getComputedStyle(back ?? document.body).backgroundColor)
    toc.element.style.color = getComputedStyle(view).color
  })
}
