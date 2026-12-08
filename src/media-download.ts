import { t } from './i18n.ts'
import { entityMedia } from './media-preview.ts'
import { addStyle, onPageChange } from './page.ts'
import { fibers } from './react.ts'
import type { Store } from './settings.ts'

declare const GM_xmlhttpRequest: ((details: {
  method: 'GET'
  url: string
  responseType: 'arraybuffer'
  onload: (res: { status: number; response: ArrayBuffer; responseHeaders?: string }) => void
  onerror: () => void
}) => void) | undefined

declare const GM_download: ((details: {
  url: string
  name: string
}) => void) | undefined

export type DownloadItem = {
  kind: 'photo' | 'video'
  url: string
}

export type DownloadContext = {
  authorID: string
  tweetID: string
  date?: Date
}

type Entity = Parameters<typeof entityMedia>[0]

const DOWNLOAD_ICON = 'M12 16l-5-5 1.41-1.41L11 12.17V4h2v8.17l2.59-2.58L17 11l-5 5zm-7 2h14v2H5v-2z'
const TOOLBOX_ICON = 'M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z'
const ROTATE_ICON = 'M17.65 6.35A7.958 7.958 0 0012 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0112 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z'
const ZOOM_IN_ICON = 'M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14zm.5-7H9v2H7v1h2v2h1v-2h2V9h-2V7z'
const ZOOM_OUT_ICON = 'M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14zM7 9h5v1H7V9z'
const DOWNLOAD_ALL_ICON = 'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5zm14-3h2v6H3v-6h2v4h14v-4z'

const TOOLBOX_CSS = `
.xnote-toolbox { position:absolute; z-index:20; display:flex; flex-direction:column; align-items:center; gap:8px; pointer-events:auto; }
.xnote-toolbox-panel { display:flex; flex-direction:column; gap:8px; }
.xnote-toolbox-panel[hidden] { display:none; }
.xnote-toolbox button { position:static !important; transform:none !important; display:grid; place-items:center; width:36px; height:36px; padding:0; border:0; border-radius:9999px; background:rgb(0 0 0 / 75%); color:#fff; cursor:pointer; }
.xnote-toolbox button:hover { background:rgb(48 48 48 / 90%); }
.xnote-toolbox button[disabled] { opacity:0.5; cursor:wait; }
.xnote-toolbox svg { display:block; width:20px; height:20px; fill:currentColor; }
:is(.xnote-dl-item, .xnote-dl-ctx):hover { background-color:light-dark(rgba(0, 0, 0, 0.03), rgba(255, 255, 255, 0.03)) !important; }
`

let styled = false
function ensureStyle() {
  if (styled) return
  styled = true
  addStyle(TOOLBOX_CSS)
}

const CRC_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLE[i] = c >>> 0
}

function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Builds a standard STORE (uncompressed) ZIP archive in memory. */
export function buildZip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0

  for (const file of files) {
    const nameBytes = encoder.encode(file.name)
    const crc = crc32(file.data)
    const size = file.data.length

    const local = new Uint8Array(30 + nameBytes.length + size)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true) // UTF-8 filename
    lv.setUint16(8, 0, true) // STORE
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true)
    lv.setUint32(22, size, true)
    lv.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)
    local.set(file.data, 30 + nameBytes.length)
    locals.push(local)

    const central = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    central.set(nameBytes, 46)
    centrals.push(central)

    offset += local.length
  }

  const centralSize = centrals.reduce((sum, c) => sum + c.length, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, files.length, true)
  ev.setUint16(10, files.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)

  const out = new Uint8Array(offset + centralSize + eocd.length)
  let pos = 0
  for (const part of [...locals, ...centrals, eocd]) {
    out.set(part, pos)
    pos += part.length
  }
  return out
}

/** Converts a Twitter/X media URL to its original-quality photo URL when applicable. */
export function origPhotoUrl(url: string): string {
  try {
    const parsed = new URL(url)
    if (!parsed.hostname.endsWith('twimg.com')) return url
    if (parsed.searchParams.has('name')) {
      parsed.searchParams.set('name', 'orig')
      return parsed.toString()
    }
    const extMatch = parsed.pathname.match(/\.([a-z0-9]+)$/i)
    if (extMatch && parsed.pathname.includes('/media/')) {
      parsed.pathname = parsed.pathname.slice(0, -extMatch[0].length)
      parsed.searchParams.set('format', extMatch[1].toLowerCase())
      parsed.searchParams.set('name', 'orig')
      return parsed.toString()
    }
    return url
  } catch {
    return url
  }
}

/** Guesses a file extension from a media URL or Content-Type header. */
export function guessExt(url: string, kind: 'photo' | 'video', contentType?: string): string {
  const ct = contentType?.toLowerCase() ?? ''
  if (ct.includes('video/mp4')) return 'mp4'
  if (ct.includes('image/png')) return 'png'
  if (ct.includes('image/webp')) return 'webp'
  if (ct.includes('image/gif')) return 'gif'
  if (ct.includes('image/jpeg')) return 'jpg'
  try {
    const parsed = new URL(url)
    const fmt = parsed.searchParams.get('format')
    if (fmt && /^[a-z0-9]+$/i.test(fmt)) return fmt.toLowerCase()
    const match = parsed.pathname.match(/\.([a-z0-9]+)$/i)
    if (match) return match[1].toLowerCase()
  } catch { /* ignore */ }
  return kind === 'video' ? 'mp4' : 'jpg'
}

/** Formats a filename from a user template such as `{{authorID}}-{{tweetID}}-{{index}}`. */
export function formatDownloadName(
  template: string,
  ctx: DownloadContext,
  index?: number,
  ext = 'jpg',
): string {
  const now = ctx.date ?? new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const vars: Record<string, string> = {
    authorID: ctx.authorID || 'x',
    tweetID: ctx.tweetID || 'post',
    index: index === undefined ? '' : String(index),
    yyyy: String(now.getFullYear()),
    mm: pad(now.getMonth() + 1),
    dd: pad(now.getDate()),
    hh: pad(now.getHours()),
    min: pad(now.getMinutes()),
    ss: pad(now.getSeconds()),
  }
  const raw = (template || '{{authorID}}-{{tweetID}}-{{index}}').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) =>
    key in vars ? vars[key] : '',
  )
  const clean = raw
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/-{2,}/g, '-')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
  return `${clean || `${vars.authorID}-${vars.tweetID}`}.${ext}`
}

export function contextFromPermalink(permalink?: string, createdAt?: string): DownloadContext {
  const [, authorID = 'x', tweetID = 'post'] = permalink?.match(/^\/([^/]+)\/status\/(\d+)/) ?? []
  const parsed = createdAt ? new Date(createdAt) : undefined
  const date = parsed && !Number.isNaN(parsed.getTime()) ? parsed : undefined
  return { authorID, tweetID, date }
}

export function mediaFromNode(node: Element): { items: DownloadItem[]; ctx: DownloadContext } | undefined {
  const tweet = fibers(node).map(f => f.memoizedProps?.tweet).find(t => t?.permalink)
  const entities = Array.isArray(tweet?.extended_entities?.media) ? (tweet.extended_entities.media as Entity[]) : undefined
  if (entities?.length) {
    const items = entities
      .map(entityMedia)
      .filter((m): m is NonNullable<typeof m> => !!m)
      .map(m => ({ kind: m.kind, url: m.kind === 'photo' ? origPhotoUrl(m.url) : m.url }))
    if (items.length) return { items, ctx: contextFromPermalink(tweet.permalink, tweet.created_at) }
  }
  const href = node.closest('article')?.querySelector<HTMLAnchorElement>('a[href*="/status/"]')?.getAttribute('href') ?? undefined
  const imgs = [...node.querySelectorAll<HTMLImageElement>('img[src*="pbs.twimg.com/media/"]')]
  const items: DownloadItem[] = []
  for (const img of imgs) {
    const url = origPhotoUrl(img.currentSrc || img.src)
    if (url.startsWith('https://')) items.push({ kind: 'photo', url })
  }
  if (items.length) return { items, ctx: contextFromPermalink(href) }
}

function fetchBytes(url: string): Promise<{ bytes: Uint8Array; contentType?: string }> {
  if (typeof GM_xmlhttpRequest === 'function') {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        responseType: 'arraybuffer',
        onload: (res) => {
          if (res.status >= 200 && res.status < 300 && res.response) {
            const ct = res.responseHeaders?.match(/^content-type:\s*([^\r\n;]+)/im)?.[1]
            resolve({ bytes: new Uint8Array(res.response), contentType: ct })
          } else {
            reject(new Error(`HTTP ${res.status}`))
          }
        },
        onerror: () => reject(new Error('network error')),
      })
    })
  }
  return fetch(url).then(async (res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return { bytes: new Uint8Array(await res.arrayBuffer()), contentType: res.headers.get('content-type') ?? undefined }
  })
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement('a'), { href: url, download: filename })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function downloadSingle(store: Store, item: DownloadItem, ctx: DownloadContext, index?: number) {
  const url = item.kind === 'photo' ? origPhotoUrl(item.url) : item.url
  if (store.get().downloadExternal && typeof GM_download === 'function') {
    // No blob fallback: a cancelled or rejected GM_download would otherwise start a second download.
    GM_download({ url, name: formatDownloadName(store.get().downloadNameTemplate, ctx, index, guessExt(url, item.kind)) })
    return
  }
  const { bytes, contentType } = await fetchBytes(url)
  const ext = guessExt(url, item.kind, contentType)
  const name = formatDownloadName(store.get().downloadNameTemplate, ctx, index, ext)
  triggerDownload(new Blob([bytes.buffer as ArrayBuffer], { type: contentType || 'application/octet-stream' }), name)
}

export async function downloadAll(store: Store, items: DownloadItem[], ctx: DownloadContext) {
  if (!items.length) return
  if (items.length === 1) return downloadSingle(store, items[0], ctx, 1)
  const template = store.get().downloadNameTemplate
  const entries: { name: string; data: Uint8Array }[] = []
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const url = item.kind === 'photo' ? origPhotoUrl(item.url) : item.url
    const { bytes, contentType } = await fetchBytes(url)
    const ext = guessExt(url, item.kind, contentType)
    entries.push({ name: formatDownloadName(template, ctx, i + 1, ext), data: bytes })
  }
  const zipBytes = buildZip(entries)
  const zipName = formatDownloadName(template, ctx, undefined, 'zip')
  triggerDownload(new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' }), zipName)
}

function iconButton(label: string, path: string, onClick: (btn: HTMLButtonElement) => void | Promise<void>) {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.title = label
  btn.setAttribute('aria-label', label)
  btn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`
  btn.addEventListener('click', async (e) => {
    e.stopPropagation()
    btn.disabled = true
    try { await onClick(btn) } finally { btn.disabled = false }
  })
  return btn
}

export type ToolboxOptions = {
  getTarget: () => HTMLElement | null
  getCurrent: () => { item: DownloadItem; index: number } | undefined
  getAll: () => DownloadItem[]
  getContext: () => DownloadContext
  store: Store
}

/** Collapsible vertical toolbox: rotate, zoom in/out, download current, download all. */
export function createMediaToolbox(opts: ToolboxOptions) {
  ensureStyle()
  let rotation = 0
  let scale = 1
  const applyTransform = () => {
    const el = opts.getTarget()
    if (!el) return
    el.style.transform = rotation === 0 && scale === 1 ? '' : `rotate(${rotation}deg) scale(${scale})`
    el.style.transition = 'transform 0.15s ease'
  }
  const reset = () => {
    const el = opts.getTarget()
    if (el) el.style.transform = ''
    rotation = 0
    scale = 1
  }

  const root = document.createElement('div')
  root.className = 'xnote-toolbox'
  const panel = document.createElement('div')
  panel.className = 'xnote-toolbox-panel'
  panel.hidden = true

  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.title = t('toolbox')
  toggle.setAttribute('aria-label', t('toolbox'))
  toggle.setAttribute('aria-expanded', 'false')
  toggle.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${TOOLBOX_ICON}"/></svg>`
  toggle.addEventListener('click', (e) => {
    e.stopPropagation()
    panel.hidden = !panel.hidden
    toggle.setAttribute('aria-expanded', String(!panel.hidden))
  })

  panel.append(
    iconButton(t('rotate'), ROTATE_ICON, () => { rotation = (rotation + 90) % 360; applyTransform() }),
    iconButton(t('zoomIn'), ZOOM_IN_ICON, () => { scale = Math.min(4, +(scale + 0.25).toFixed(2)); applyTransform() }),
    iconButton(t('zoomOut'), ZOOM_OUT_ICON, () => { scale = Math.max(0.5, +(scale - 0.25).toFixed(2)); applyTransform() }),
    iconButton(t('downloadMedia'), DOWNLOAD_ICON, async () => {
      const cur = opts.getCurrent()
      if (cur) await downloadSingle(opts.store, cur.item, opts.getContext(), cur.index + 1)
    }),
    iconButton(t('downloadAllMedia'), DOWNLOAD_ALL_ICON, async () => {
      await downloadAll(opts.store, opts.getAll(), opts.getContext())
    }),
  )

  root.append(toggle, panel)
  return { element: root, reset }
}

function cloneMenuItem(model: Element, cls: string, label: string, icon: string, onClick: () => void) {
  const item = model.cloneNode(true) as HTMLElement
  item.classList.remove('r-1panhkp')
  item.classList.add(cls)
  item.removeAttribute('data-testid')
  const svg = item.querySelector('svg')
  if (svg) svg.innerHTML = `<g><path d="${icon}"/></g>`
  const span = item.querySelector('span')
  if (span) span.textContent = label
  item.addEventListener('click', (event) => {
    event.stopPropagation()
    onClick()
  })
  return item
}

/** Adds media download actions to post ··· menus and native image context menus. */
export function installMediaDownload(store: Store) {
  ensureStyle()
  let lastRightClickedMedia: { items: DownloadItem[]; index: number; ctx: DownloadContext } | null = null

  addEventListener('contextmenu', (e) => {
    if (!store.get().enabled || !(e.target instanceof Element)) return
    const hit = e.target.closest('[data-testid="tweetPhoto"], [data-testid="videoPlayer"], a[href*="/photo/"]')
    if (!hit) { lastRightClickedMedia = null; return }
    const group = hit.closest('article, div[role="link"]:has([data-testid="User-Name"])')
    if (!group) { lastRightClickedMedia = null; return }
    const data = mediaFromNode(hit) ?? mediaFromNode(group)
    if (!data) { lastRightClickedMedia = null; return }
    const link = hit.closest('a[href]')?.getAttribute('href')
    const num = link?.match(/\/(?:photo|video)\/(\d+)(?:[?#]|$)/)?.[1]
    const index = num ? Math.max(0, Math.min(data.items.length - 1, Number(num) - 1)) : 0
    lastRightClickedMedia = { items: data.items, index, ctx: data.ctx }
  }, true)

  onPageChange(() => {
    if (!store.get().enabled) return
    const menu = document.querySelector('[role="menu"]')
    if (!menu) return

    // 1. Post ··· menu (both timeline cards and detail overlay)
    const caret = document.querySelector<HTMLElement>('article [data-testid="caret"][aria-expanded="true"]')
    if (caret) {
      const article = caret.closest('article')
      const data = article ? mediaFromNode(article) : undefined
      if (!data?.items.length) return
      const items = [...menu.querySelectorAll('[role="menuitem"]:not(.xnote-dl-item):not(.xnote-share-item)')]
      const last = menu.querySelector('.xnote-share-item') ?? items.at(-1)
      const existing = menu.querySelector('.xnote-dl-item')
      if (existing) return void (last && last.nextElementSibling !== existing && last.after(existing))
      const model = items.find((item) => item.tagName === 'DIV' && item.querySelector('svg path') && item.querySelector('span'))
      if (!model || !last) return
      const label = data.items.length > 1 ? t('downloadAllMedia') : t('downloadMedia')
      const icon = data.items.length > 1 ? DOWNLOAD_ALL_ICON : DOWNLOAD_ICON
      const entry = cloneMenuItem(model, 'xnote-dl-item', label, icon, () => {
        caret.click()
        void downloadAll(store, data.items, data.ctx)
      })
      last.after(entry)
      return
    }

    // 2. X's native right-click menu on a photo ("Copy photo address")
    if (lastRightClickedMedia) {
      const snapshot = lastRightClickedMedia
      const items = [...menu.querySelectorAll('[role="menuitem"]:not(.xnote-dl-ctx)')]
      const last = items.at(-1)
      if (!last) return
      const existing = [...menu.querySelectorAll('.xnote-dl-ctx')]
      if (existing.length) {
        let anchor: Element = last
        for (const node of existing) {
          if (anchor.nextElementSibling !== node) anchor.after(node)
          anchor = node
        }
        return
      }
      const model = items.find((item) => item.tagName === 'DIV' && item.querySelector('span'))
      if (!model) return
      const closeMenu = () => {
        lastRightClickedMedia = null
        document.body.click()
      }
      const one = cloneMenuItem(model, 'xnote-dl-ctx', t('downloadMedia'), DOWNLOAD_ICON, () => {
        closeMenu()
        void downloadSingle(store, snapshot.items[snapshot.index], snapshot.ctx, snapshot.index + 1)
      })
      last.after(one)
      if (snapshot.items.length > 1) {
        const all = cloneMenuItem(model, 'xnote-dl-ctx', t('downloadAllMedia'), DOWNLOAD_ALL_ICON, () => {
          closeMenu()
          void downloadAll(store, snapshot.items, snapshot.ctx)
        })
        one.after(all)
      }
    }
  })
}
