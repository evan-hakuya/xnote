import { t, type MessageKey } from './i18n.ts'
import { addStyle, onPageChange } from './page.ts'
import type { ResumeSwitch } from './resume.ts'
import { defaults, type Settings, type Store } from './settings.ts'

type Cache = { count(toggle: ResumeSwitch): number; clear(toggle: ResumeSwitch): void }
// Given by the userscript manager when the script header grants it.
declare const GM_registerMenuCommand: ((name: string, run: () => void) => unknown) | undefined
const RESUME: ResumeSwitch[] = ['resumeForYou', 'resumeFollowing', 'resumeLists']
// The lines that show what a cache holds, filled in each time the window opens.
const refreshers: (() => void)[] = []

const ENTRY_ID = 'xnote-entry'
const MORE_BUTTON = 'header[role="banner"] nav [data-testid="AppTabBar_More_Menu"]'
const ICON =
  'M3 6h9v2H3V6zm13 0h5v2h-5V6zM3 16h3v2H3v-2zm7 0h11v2H10v-2zM12 4h2v6h-2V4zM6 14h2v6H6v-6z'
const CLOSE_ICON = 'M10.59 12 4.54 5.96l1.42-1.42L12 10.59l6.04-6.05 1.42 1.42L13.41 12l6.05 6.04-1.42 1.42L12 13.41l-6.04 6.05-1.42-1.42L10.59 12z'

type KeysOf<T> = { [K in keyof Settings]: Settings[K] extends T ? K : never }[keyof Settings]

// The settings by what they change on X: a category on the left, its sections on the right.
type Section = { title?: MessageKey; keys: Exclude<keyof Settings, 'enabled'>[] }
const categories: { title: MessageKey; sections: Section[] }[] = [
  {
    title: 'catLayout',
    sections: [
      { title: 'subMasonry', keys: ['masonryHome', 'masonryProfile', 'masonrySearch'] },
      { title: 'subWidth', keys: ['wideLayout', 'navNarrow'] },
      { title: 'subSize', keys: ['cardMinWidth', 'cardGap'] },
    ],
  },
  {
    title: 'catTimeline',
    sections: [
      { title: 'subResume', keys: ['resumeForYou', 'resumeFollowing', 'resumeLists'] },
      { title: 'subEntries', keys: ['hideRetweets', 'hideSuggested', 'hidePrompts', 'hideMorePosts', 'hideUnavailableQuotes', 'mutedQuotes'] },
      { title: 'subCardContent', keys: ['hideThreadReplies', 'hideQuotes'] },
    ],
  },
  {
    title: 'catPost',
    sections: [
      { title: 'subPopup', keys: ['detailOverlay', 'sheetCollapse'] },
      { title: 'subActions', keys: ['hideReplyButton', 'hideRetweetButton', 'hideLikeButton', 'hideViews', 'hideBookmarkButton', 'hideShareButton'] },
      { title: 'subPostMenu', keys: ['hideViewActivity', 'shareImage'] },
    ],
  },
  {
    title: 'catMedia',
    sections: [
      { title: 'subMedia', keys: ['mediaGrid'] },
      { title: 'subMediaZoom', keys: ['mediaCtrlPreview', 'mediaHoverPreview', 'hoverPlay'] },
      { title: 'subDownload', keys: ['downloadExternal', 'downloadNameTemplate'] },
    ],
  },
  {
    title: 'catNav',
    sections: [
      // In the order X shows them; the xnote entry comes after "More".
      {
        title: 'subNavMain',
        keys: ['hideExploreNav', 'hideNotificationsNav', 'hideConnectNav', 'hideMessagesNav', 'hideCallsNav', 'hideHistoryNav', 'hidePremiumNav', 'hideProfileNav', 'hideXnoteNav'],
      },
      // Jobs and Money were not on the page to look at; they close the menu.
      {
        title: 'subNavMore',
        keys: ['hideListsNav', 'hideCommunitiesNav', 'hideCreatorStudioNav', 'hideBusinessNav', 'hideAdsNav', 'hideSpacesNav', 'hideJobsNav', 'hideMoneyNav'],
      },
      { title: 'subPageParts', keys: ['hideSidebarContent', 'hideExplore', 'hideChatDrawer'] },
      { title: 'subDock', keys: ['dockSearch', 'dockTop', 'dockRefresh'] },
    ],
  },
  { title: 'catPromo', sections: [{ keys: ['hideGrok', 'hideUpsells'] }] },
  {
    title: 'catLook',
    sections: [
      { title: 'subClassic', keys: ['birdLogo', 'premiumCheck'] },
      { title: 'subButtons', keys: ['monochromeFollow'] },
      { title: 'subText', keys: ['navNormalFont', 'menuNormalFont', 'twemoji'] },
    ],
  },
  { title: 'catOther', sections: [{ title: 'subFeatures', keys: ['bypassAge', 'disableNfl'] }] },
  { title: 'catBackup', sections: [] }, // filled by backup()
]
const limits: Record<KeysOf<number>, [number, number]> = { cardMinWidth: [160, 800], cardGap: [0, 48], hoverPlay: [0, 5000], mediaHoverPreview: [0, 5000] }
// A line of explanation below the name of a setting.
const hints: Partial<Record<keyof Settings, MessageKey>> = {
  enabled: 'enabledHint',
  birdLogo: 'classicHint',
  mediaGrid: 'reloadHint',
  twemoji: 'reloadHint',
  hideThreadReplies: 'shareSameHint',
  hideQuotes: 'shareSameHint',
  downloadExternal: 'downloadExternalHint',
  detailOverlay: 'detailOverlayHint',
  wideLayout: 'wideLayoutHint',
  hidePrompts: 'hidePromptsHint',
  bypassAge: 'bypassAgeHint',
  disableNfl: 'disableNflHint',
  sheetCollapse: 'sheetCollapseHint',
}

const CSS = `
#xnote-panel {
  width: min(880px, calc(100vw - 64px));
  height: min(640px, 88vh);
  padding: 0;
  border: 1px solid rgb(128 128 128 / 0.3);
  border-radius: 16px;
  font: 15px/20px TwitterChirp, -apple-system, system-ui, sans-serif;
  overflow: hidden;
}
#xnote-panel[open] { display: grid; grid-template: auto 1fr / 200px 1fr; }
#xnote-panel::backdrop { background: rgb(0 0 0 / 0.4); }
#xnote-panel header {
  grid-column: 1 / -1; display: flex; align-items: center; gap: 16px;
  padding: 12px 16px 12px 24px; border-bottom: 1px solid rgb(128 128 128 / 0.2);
}
#xnote-panel h2 { margin: 0; font-size: 20px; line-height: 24px; }
#xnote-panel header label { margin-left: auto; padding: 0; gap: 10px; }
#xnote-panel button { border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
#xnote-panel .xnote-close { display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border-radius: 9999px; }
#xnote-panel .xnote-close svg { width: 20px; height: 20px; fill: currentColor; }
#xnote-panel nav { padding: 8px; border-right: 1px solid rgb(128 128 128 / 0.2); overflow-y: auto; }
#xnote-panel nav button { display: block; width: 100%; padding: 10px 16px; border-radius: 9999px; text-align: left; }
#xnote-panel :is(nav button, .xnote-close):hover { background: color-mix(in srgb, currentColor 10%, transparent); }
#xnote-panel nav button[aria-current="true"] { font-weight: 700; background: color-mix(in srgb, currentColor 10%, transparent); }
/* With xnote off the settings still edit, but read as not in effect. */
#xnote-panel:has(header input:not(:checked)) :is(nav, main) { opacity: 0.45; }
#xnote-panel main { padding: 4px 24px 24px; overflow-y: auto; scrollbar-gutter: stable; }
#xnote-panel h3 { margin: 20px 0 4px; font-size: 13px; line-height: 16px; font-weight: 700; opacity: 0.8; }
/* Search: every page shows, only the matching rows and their sections. */
#xnote-panel nav input[type="search"] { box-sizing: border-box; width: 100%; margin-bottom: 8px; border-radius: 9999px; padding: 8px 16px; }
#xnote-panel main.xnote-searching :is(.xnote-backup, .xnote-miss) { display: none; }
#xnote-panel .xnote-empty { opacity: 0.6; }
#xnote-panel section label { border-bottom: 1px solid rgb(128 128 128 / 0.15); }
#xnote-panel section label:last-child { border-bottom: 0; }
#xnote-panel label { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 10px 0; cursor: pointer; }
#xnote-panel small { display: block; opacity: 0.6; font-size: 13px; }
/* The count is faded, not the whole line, so the button keeps X blue at full strength. */
#xnote-panel small.xnote-cache { opacity: 1; }
#xnote-panel .xnote-cache span { opacity: 0.6; }
#xnote-panel label > input:first-child { order: 1; }
#xnote-panel .xnote-cache button { margin-left: 8px; padding: 0; color: rgb(29, 155, 240); font-size: 13px; }
#xnote-panel .xnote-cache button:hover { text-decoration: underline; }
#xnote-panel .xnote-cache button:disabled { color: inherit; opacity: 0.5; text-decoration: none; cursor: default; }
#xnote-panel input { flex: none; font: inherit; accent-color: rgb(29, 155, 240); }
#xnote-panel input[type="checkbox"] { width: 20px; height: 20px; cursor: pointer; }
#xnote-panel :is(input[type="number"], input[type="text"], input[type="search"]) {
  padding: 6px 10px; border: 1px solid rgb(128 128 128 / 0.3); border-radius: 8px; background: transparent; color: inherit; }
#xnote-panel :is(input[type="number"], input[type="text"], input[type="search"]):focus { outline: none; border-color: rgb(29, 155, 240); }
#xnote-panel input:invalid { border-color: rgb(244, 33, 46); }
#xnote-panel input[type="number"] { width: 96px; }
#xnote-panel label:has(> input[type="text"]) { flex-direction: column; align-items: stretch; gap: 8px; cursor: default; }
#xnote-panel input[type="text"] { box-sizing: border-box; width: 100%; }
#xnote-panel details { font-size: 13px; }
#xnote-panel summary { width: max-content; opacity: 0.6; cursor: pointer; }
#xnote-panel details dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 8px 0 0; }
#xnote-panel details :is(dt, dd) { margin: 0; }
#xnote-panel details dt { font-family: ui-monospace, Menlo, monospace; }
#xnote-panel [role="status"] { margin: 16px 0 0; color: rgb(244, 33, 46); }
#xnote-panel textarea { box-sizing: border-box; width: 100%; height: 160px; margin-top: 8px; padding: 8px; resize: vertical;
  border: 1px solid rgb(128 128 128 / 0.3); border-radius: 8px; background: transparent; color: inherit; font: 12px/16px ui-monospace, Menlo, monospace; }
#xnote-panel .xnote-actions { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
#xnote-panel .xnote-actions button { padding: 6px 16px; border: 1px solid rgb(128 128 128 / 0.4); border-radius: 9999px; font-weight: 700; }
#xnote-panel .xnote-actions button:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
#xnote-panel .xnote-actions output { font-size: 13px; opacity: 0.7; }
`

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return node
}

/** One setting as a row: a switch, a number or a text field, by the type of its value. */
function row(store: Store, key: keyof Settings, cache?: Cache) {
  const label = el('label')
  const text = el('span', t(key))
  const input = el('input')
  const value = store.get()[key]
  const hint = hints[key]
  if (hint) text.append(el('small', t(hint)))
  if (typeof value === 'boolean') {
    const toggle = RESUME.find((name) => name === key)
    if (cache && toggle) {
      const line = el('small')
      line.className = 'xnote-cache'
      const count = el('span')
      const clear = el('button', t('clearCache'))
      clear.type = 'button'
      const refresh = () => {
        const posts = cache.count(toggle)
        count.textContent = t('cachedPosts').replace('{n}', String(posts))
        clear.textContent = t('clearCache')
        clear.disabled = posts === 0
      }
      let armed = 0
      clear.addEventListener('click', (event) => {
        event.preventDefault() // a click in a label would also flip its switch
        // The first click asks; a second one within 3 seconds clears.
        if (!armed) {
          clear.textContent = t('clearConfirm')
          armed = window.setTimeout(() => ((armed = 0), refresh()), 3000)
          return
        }
        clearTimeout(armed)
        armed = 0
        cache.clear(toggle)
        refresh()
      })
      refreshers.push(refresh)
      line.append(count, clear)
      text.append(line)
    }
    input.type = 'checkbox'
    input.setAttribute('role', 'switch')
    input.addEventListener('change', () => store.set(key as KeysOf<boolean>, input.checked))
  } else if (typeof value === 'number') {
    const [min, max] = limits[key as KeysOf<number>]
    input.type = 'number'
    input.min = String(min)
    input.max = String(max)
    const ms = key === 'hoverPlay' || key === 'mediaHoverPreview'
    text.append(el('small', `${ms ? t('millisecondsHint') + ' · ' : ''}${min}–${max}`))
    // Valid input applies as it is typed; on leaving the field the rest is brought into range.
    input.addEventListener('input', () => input.validity.valid && input.value && store.set(key as KeysOf<number>, input.valueAsNumber))
    input.addEventListener('change', () => {
      const typed = input.valueAsNumber
      const next = Number.isNaN(typed) ? store.get()[key as KeysOf<number>] : Math.min(max, Math.max(min, Math.round(typed)))
      input.valueAsNumber = next
      store.set(key as KeysOf<number>, next)
    })
  } else {
    if (key !== 'downloadNameTemplate') text.append(el('small', t('namesHint')))
    input.type = 'text'
    input.addEventListener('input', () => store.set(key as KeysOf<string>, input.value))
  }
  // Follow changes from elsewhere, such as an import; not while the user types in this field.
  store.subscribe((values) => {
    if (key === 'downloadNameTemplate') label.hidden = values.downloadExternal
    if (document.activeElement === input) return
    const next = values[key]
    if (typeof next === 'boolean') input.checked = next
    else if (typeof next === 'number') input.valueAsNumber = next
    else input.value = next
  })
  label.append(text, input)
  // A label controls its first labelable element; the switch goes first so the Clear button does not take the label.
  if (text.querySelector('button')) label.prepend(input)
  if (key === 'downloadNameTemplate') label.append(placeholders())
  return label
}

/** The placeholders of the download filename, folded until asked for. */
function placeholders() {
  const details = el('details')
  const list = el('dl')
  const rows: [string, MessageKey][] = [
    ['{{authorID}}', 'phAuthorID'],
    ['{{tweetID}}', 'phTweetID'],
    ['{{index}}', 'phIndex'],
    ['{{yyyy}} {{mm}} {{dd}}', 'phDate'],
    ['{{hh}} {{min}} {{ss}}', 'phTime'],
  ]
  for (const [name, key] of rows) list.append(el('dt', name), el('dd', t(key)))
  details.append(el('summary', t('downloadNameHint')), list)
  return details
}

/** Export the settings as JSON to copy or download; import them from pasted text or a file. */
function backup(store: Store) {
  const actions = (...nodes: Node[]) => {
    const box = el('div')
    box.className = 'xnote-actions'
    box.append(...nodes)
    return box
  }
  const button = (key: MessageKey, run: () => void) => {
    const node = el('button', t(key))
    node.type = 'button'
    node.addEventListener('click', run)
    return node
  }

  const exported = el('textarea')
  exported.readOnly = true
  exported.setAttribute('aria-label', t('subExport'))
  store.subscribe((values) => (exported.value = JSON.stringify(values, null, 2)))
  // Most people only want the file; the text folds away until asked for.
  const shown = el('details')
  shown.append(el('summary', t('viewJson')), exported)
  const exportStatus = el('output')
  const copy = button('copyText', () => {
    navigator.clipboard.writeText(exported.value).then(
      () => (exportStatus.textContent = t('copied')),
      () => ((shown.open = true), exported.select()), // no clipboard access: leave it selected to copy by hand
    )
  })
  const download = button('downloadFile', () => {
    const link = el('a')
    link.href = URL.createObjectURL(new Blob([exported.value], { type: 'application/json' }))
    link.download = 'xnote-settings.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  })

  const pasted = el('textarea')
  pasted.spellcheck = false
  pasted.setAttribute('aria-label', t('subImport'))
  const file = el('input')
  file.type = 'file'
  file.accept = '.json,application/json,text/plain'
  file.hidden = true
  file.addEventListener('change', () => {
    void file.files?.[0]?.text().then((text) => (pasted.value = text))
    file.value = '' // the same file can be chosen again
  })
  const importStatus = el('output')
  // Importing and restoring replace every setting, so the settings before can be put back.
  let before = ''
  const undo = button('undo', () => {
    store.load(before)
    importStatus.textContent = t('undone')
    undo.hidden = true
  })
  undo.hidden = true
  const replace = (text: string, done: (count: number) => string) => {
    const previous = JSON.stringify(store.get())
    const count = store.load(text) // throws, changing nothing, on text that is not settings
    before = previous
    importStatus.textContent = done(count)
    undo.hidden = false
  }
  const load = button('importSettings', () => {
    try {
      replace(pasted.value, (count) => t('imported').replace('{n}', String(count)))
      pasted.value = ''
    } catch {
      importStatus.textContent = t('importFailed')
      undo.hidden = true
    }
  })
  const reset = button('restoreDefaults', () => replace(JSON.stringify(defaults), () => t('restored')))

  return [
    el('h3', t('subExport')),
    actions(copy, download, exportStatus),
    shown,
    el('h3', t('subImport')),
    el('small', t('importHint')),
    pasted,
    actions(button('chooseFile', () => file.click()), load, reset, file, importStatus, undo),
  ]
}

function createPanel(store: Store, notice: HTMLElement, cache?: Cache) {
  document.head.append(el('style', CSS))

  const dialog = el('dialog')
  dialog.id = 'xnote-panel'
  // A click on the backdrop lands on the dialog element itself.
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())

  // The master switch stays in sight whichever category is open.
  const header = el('header')
  // X's own close icon: the "×" character sits off centre in most fonts.
  const close = el('button')
  close.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${CLOSE_ICON}"/></svg>`
  close.className = 'xnote-close'
  close.setAttribute('aria-label', t('close'))
  close.addEventListener('click', () => dialog.close())
  const heading = el('h2', t('settings'))
  heading.id = 'xnote-panel-title'
  dialog.setAttribute('aria-labelledby', heading.id)
  header.append(heading, row(store, 'enabled'), close)

  const nav = el('nav')
  nav.setAttribute('aria-label', t('settings'))
  const main = el('main')
  const empty = el('p', t('noMatch'))
  empty.className = 'xnote-empty'
  empty.hidden = true
  main.append(notice, empty)
  const search = el('input')
  search.type = 'search'
  search.placeholder = t('searchSettings')
  search.setAttribute('aria-label', t('searchSettings'))
  nav.append(search)
  const pages = categories.map(({ title, sections }, index) => {
    const page = el('div')
    for (const section of sections) {
      if (section.title) page.append(el('h3', t(section.title)))
      const box = el('section')
      box.append(...section.keys.map((key) => row(store, key, cache)))
      page.append(box)
    }
    if (title === 'catBackup') {
      page.className = 'xnote-backup'
      page.append(...backup(store))
    }
    const tab = el('button', t(title))
    tab.type = 'button'
    tab.addEventListener('click', () => show(index))
    // Up and down arrows move between the categories, as in a list of tabs.
    tab.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
      if (!step) return
      event.preventDefault()
      const next = (index + step + categories.length) % categories.length
      show(next)
      pages[next].tab.focus()
    })
    nav.append(tab)
    main.append(page)
    return { tab, page }
  })
  let current = 0
  const show = (index: number) => {
    current = index
    search.value = ''
    main.classList.remove('xnote-searching')
    empty.hidden = true
    pages.forEach(({ tab, page }, other) => {
      tab.setAttribute('aria-current', String(other === index))
      page.hidden = other !== index
    })
    main.scrollTop = 0
  }
  show(0)
  search.addEventListener('input', () => {
    const query = search.value.trim().toLowerCase()
    if (!query) return show(current)
    main.classList.add('xnote-searching')
    let found = false
    for (const { tab, page } of pages) {
      tab.setAttribute('aria-current', 'false')
      page.hidden = false
      // A section with no match hides with its title, the h3 before it.
      for (const section of page.querySelectorAll('section')) {
        let any = false
        for (const label of section.querySelectorAll<HTMLElement>(':scope > label')) {
          const hit = !label.hidden && label.textContent!.toLowerCase().includes(query)
          label.classList.toggle('xnote-miss', !hit)
          any ||= hit
        }
        section.classList.toggle('xnote-miss', !any)
        if (section.previousElementSibling?.tagName === 'H3') section.previousElementSibling.classList.toggle('xnote-miss', !any)
        found ||= any
      }
    }
    empty.hidden = found
    main.scrollTop = 0
  })

  dialog.append(header, nav, main)
  document.body.append(dialog)
  return dialog
}

export function installPanel(store: Store, getNotice: () => MessageKey | null, cache?: Cache) {
  let dialog: HTMLDialogElement | undefined
  // X gives its navigation items a pill of 10% text colour under the pointer, from script. The
  // entry is a copy without that script; the pill's shape and transition come with the copy.
  addStyle('#xnote-entry:hover > div { background-color: color-mix(in srgb, currentColor 10%, transparent); }')
  const notice = el('p')
  notice.setAttribute('role', 'status')

  const open = () => {
    dialog ??= createPanel(store, notice, cache)
    for (const refresh of refreshers) refresh()
    const message = getNotice()
    notice.hidden = !message
    notice.textContent = message ? t(message) : ''
    // Follow X's current theme: X writes its colors on <body>.
    const theme = getComputedStyle(document.body)
    dialog.style.background = theme.backgroundColor
    dialog.style.color = theme.color
    dialog.showModal()
    // showModal focuses the first control, the master switch, where a stray Space would turn xnote off.
    const tab = dialog.querySelector<HTMLElement>('nav [aria-current="true"]') ?? dialog.querySelector('nav input')
    tab?.focus()
  }

  // The entry is a clone of X's "More" button, so it gets X's own look in every theme and width.
  const hasLabel = (node: Element) => node.querySelector('[dir]') !== null
  const ensureEntry = () => {
    const more = document.querySelector(MORE_BUTTON)
    if (!more) return
    const old = document.getElementById(ENTRY_ID)
    if (old?.previousElementSibling === more && hasLabel(old) === hasLabel(more)) return
    old?.remove()

    const entry = more.cloneNode(true) as HTMLElement
    entry.id = ENTRY_ID
    for (const name of ['data-testid', 'aria-haspopup', 'aria-expanded']) entry.removeAttribute(name)
    entry.setAttribute('aria-label', t('settings'))
    entry.querySelector('path')?.setAttribute('d', ICON)
    const label = entry.querySelector('[dir] span')
    if (label) label.textContent = 'xnote'
    entry.addEventListener('click', open)
    more.after(entry)
  }

  // X re-renders its navigation, so keep the entry in place.
  onPageChange(ensureEntry)
  ensureEntry()

  // The manager's menu opens the window too. Its entry is what lets the navigation's entry hide.
  if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand(t('settings'), open)
    document.documentElement.classList.add('xnote-menu')
  }
}
