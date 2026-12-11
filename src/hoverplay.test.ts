import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nearestInLanes } from './hoverplay.ts'

test('in lanes the video nearest the middle, up and down only, plays; at the top the highest', () => {
  // Two lanes, a window 800px high: the left video ends near the top, the right one sits mid-window.
  const left = { top: -110, bottom: 130 }
  const right = { top: 540, bottom: 950 }
  assert.equal(nearestInLanes([left, right], 800, false), 1)
  assert.equal(nearestInLanes([{ top: 300, bottom: 500 }, { top: 20, bottom: 300 }], 800, true), 1)
  assert.equal(nearestInLanes([], 800, false), -1)
})
