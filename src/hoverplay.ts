import { onPageChange } from './page.ts'
import type { Store } from './settings.ts'
import type { installMediaPreview } from './media-preview.ts'
import { findVideoGroup, TIMELINE_ITEM, type VideoGroup } from './x.ts'

// A card of the masonry: an item of X's list while the masonry is on.
const CARD = `html.xnote-masonry ${TIMELINE_ITEM}`

/**
 * Which video plays by itself in lanes: the one nearest the middle of the window, up and down
 * only; at the top of the page, the highest. X adds the distance across too, which in lanes makes
 * a video of the right lane lose to any of the left one.
 */
export function nearestInLanes(boxes: { top: number; bottom: number }[], height: number, atTop: boolean) {
  const distance = (box: { top: number; bottom: number }) => (atTop ? Math.abs(box.top) : Math.abs((box.top + box.bottom) / 2 - height / 2))
  let best = -1
  boxes.forEach((box, index) => { if (best < 0 || distance(box) < distance(boxes[best]!)) best = index })
  return best
}

/** X's choice of the video that plays, with nearestInLanes() while the masonry is on. */
function playNearestInLanes() {
  let done = false
  onPageChange(() => {
    const video = done ? null : document.querySelector(`${TIMELINE_ITEM} video`)
    const group = video && findVideoGroup(video)
    if (!group) return
    done = true
    const proto = Object.getPrototypeOf(group) as VideoGroup
    const pick = proto.findBestCandidate
    proto.findBestCandidate = function (this: VideoGroup) {
      if (!document.documentElement.classList.contains('xnote-masonry')) return pick.call(this)
      const all = this.entries
      // X's own test of whether a video may play: alone in the group, it is the best one.
      const allowed = [...all].filter(([id, entry]) => {
        this.entries = new Map([[id, entry]])
        try {
          return pick.call(this) === entry
        } finally {
          this.entries = all
        }
      }).map(([, entry]) => entry as ReturnType<VideoGroup['findBestCandidate']> & object)
      const index = nearestInLanes(allowed.map((entry) => entry.element.getBoundingClientRect()), innerHeight, scrollY <= 0)
      return allowed[index] ?? null
    }
  })
}

/**
 * In the masonry feed many videos are on screen at once, and X starts whichever is most in
 * view. Here a video plays only while the pointer is over its card: muted, one at a time.
 */
export function installHoverPlay(store: Store, preview: ReturnType<typeof installMediaPreview>) {
  playNearestInLanes()
  const on = () => store.get().enabled && store.get().hoverPlay > 0
  // A stationary pointer can outlive the feed when a detail page replaces it.
  let current: WeakRef<Element> | undefined
  let waitingForPreview = false
  let pending: Element | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  // X starts videos from script. A video in the feed may start only under the pointer, which
  // also covers a click on its play button. The refusal is the one browsers give to autoplay.
  const play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    const card = this.closest(CARD)
    if ((on() && preview.waitingForVideo(this)) || (card && (preview.isOpen() || (on() && card !== current?.deref())))) {
      return Promise.reject(new DOMException('xnote: videos play under the pointer', 'NotAllowedError'))
    }
    return play.call(this)
  }

  addEventListener(
    'mouseover',
    (event) => {
      const card = on() && event.target instanceof Element ? event.target.closest(CARD) : null
      const previous = current?.deref()
      const video = card?.querySelector('video')
      const wait = !!video && preview.waitingForVideo(video)
      if (card === previous && waitingForPreview === wait) return
      if (card === pending && wait === waitingForPreview) return
      clearTimeout(timer)
      pending = card
      waitingForPreview = wait
      previous?.querySelector('video')?.pause()
      if (!video || wait || preview.isOpen()) {
        video?.pause()
        current = undefined
        return
      }
      const delay = store.get().hoverPlay
      timer = setTimeout(() => {
        if (!on() || pending !== card || !card?.matches(':hover')) return
        current = new WeakRef(card)
        video.muted = true
        video.play().catch(() => {}) // not ready or removed: nothing to do
      }, delay)
    },
    true,
  )
  addEventListener('mouseout', event => {
    if (!(event.target instanceof Element)) return
    const card = event.target.closest(CARD)
    if (card && event.relatedTarget instanceof Node && card.contains(event.relatedTarget)) return
    if (card && card === pending) {
      clearTimeout(timer)
      pending = null
      card.querySelector('video')?.pause()
    }
    if (card && card === current?.deref()) {
      current = undefined
      card.querySelector('video')?.pause()
    }
  }, true)
}
