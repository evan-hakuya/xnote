import assert from 'node:assert/strict'
import { test } from 'node:test'
import { columnsFor, keepLanes, restoredLanes } from './masonry.ts'
import { isNewPostsControl } from './react.ts'
import type { Virtualizer } from './x.ts'

// A stand-in for X's virtualizer: it keeps the options it was last given.
function fakeVirtualizer() {
  const renders: string[] = []
  const v: Virtualizer & { given: Virtualizer['options'][] } = {
    options: { lanes: 1, gap: 0, onChange: () => renders.push('x') },
    given: [],
    measurementsCache: [],
    setOptions(options) { this.options = options; this.given.push(options) },
    resizeItem() {},
    scrollToIndex() {},
    notify(sync) { this.options.onChange?.(this, sync) },
  }
  return { v, renders }
}

test('fits as many columns as the minimum card width allows', () => {
  assert.equal(columnsFor(1130, 280, 12), 3)
  assert.equal(columnsFor(1130, 400, 12), 2)
  assert.equal(columnsFor(572, 280, 12), 2)
  assert.equal(columnsFor(200, 280, 12), 1)
})

test('keeps the lanes across the options X passes on each render, and gives them back', () => {
  const { v, renders } = fakeVirtualizer()
  let changes = 0
  const set = keepLanes(v, () => changes++)
  set({ lanes: 3, gap: 12 })
  assert.equal(v.options.lanes, 3)
  assert.equal(v.options.gap, 12)
  assert.equal(renders.length, 1, 'X renders again')
  assert.equal(changes, 1)

  v.setOptions({ lanes: 1, gap: 0, count: 40, onChange: () => renders.push('x2') }) // X's next render
  assert.equal(v.options.lanes, 3)
  assert.equal(v.options.count, 40)
  v.options.onChange?.(v, false)
  assert.deepEqual(renders.slice(-1), ['x2'])
  assert.equal(changes, 2)

  set(null)
  assert.equal(v.options.lanes, 1)
  assert.equal(v.options.count, 40)
})

test('recognises both new-post controls without relying on translated text or a count', () => {
  const floating = { closest: () => ({ textContent: '已发布' }) } as unknown as Element
  assert.equal(isNewPostsControl(floating), true)
  const cell = {
    querySelector: () => null,
    '__reactFiber$test': { memoizedProps: { item: { id: 'newEntriesItem' } }, return: null },
  }
  const target = { closest: (selector: string) => selector.includes('cellInnerDiv') ? cell : null } as unknown as Element
  assert.equal(isNewPostsControl(target), true)
  cell.__reactFiber$test.memoizedProps.item.id = '$footer'
  assert.equal(isNewPostsControl(target), false)
})

test('a list that comes back with sizes in lanes gets the lanes from the start; others keep theirs', () => {
  const want = { lanes: 3, gap: 12 }
  const back = { lanes: 1, initialMeasurementsCache: [{ lane: 0 }, { lane: 2 }] }
  assert.deepEqual(restoredLanes(back, want), { ...back, lanes: 3, gap: 12 })
  const replies = { lanes: 1, initialMeasurementsCache: [{ lane: 0 }, { lane: 0 }] }
  assert.equal(restoredLanes(replies, want), replies)
  assert.equal(restoredLanes({ lanes: 1 }, want).lanes, 1)
  assert.equal(restoredLanes(back, null), back)
})
