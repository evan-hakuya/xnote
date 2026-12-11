import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PLAYBOOK, runChecks } from './selftest.ts'
import { createStore, defaults } from './settings.ts'

const memory = () => {
  const data = new Map<string, string>()
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), data }
}

test('a switch is checked off and on whatever the user set, and set back without saving', async () => {
  const storage = memory()
  const store = createStore(storage)
  store.set('hideGrok', false)
  const saved = storage.data.get('xnote:settings')
  const seen: boolean[] = []
  const results = await runChecks([
    { name: 'mark', run: () => null },
    { name: 'gone', run: () => 'not found: x' },
    { name: 'elsewhere', when: (path) => path === '/explore', run: () => 'never runs' },
    { name: 'grok', switch: 'hideGrok', run: () => (seen.push(store.get().hideGrok), null) },
    { name: 'broken', switch: 'hideViews', run: (on) => (on ? 'still shown' : null) },
    { name: 'absent', switch: 'hideLikeButton', run: () => 'skip' },
    { name: 'half', switch: 'hideShareButton', run: (on) => (on ? null : 'skip: hidden here by something else') },
    { name: 'throws', run: () => { throw new Error('boom') } },
  ], store, '/home')
  assert.deepEqual(seen, [false, true])
  assert.equal(store.get().hideGrok, false, 'set back')
  assert.equal(storage.data.get('xnote:settings'), saved, 'never saved')
  const by = Object.fromEntries(results.map((r) => [r.name, r]))
  assert.equal(by.mark!.result, 'pass')
  assert.equal(by.gone!.result, 'fail')
  assert.equal(by.elsewhere!.result, 'skip')
  assert.equal(by.grok!.result, 'pass')
  assert.equal(by.broken!.result, 'fail')
  assert.equal(by.broken!.note, 'on: still shown')
  assert.equal(by.absent!.result, 'skip')
  assert.deepEqual(by.half, { name: 'half', result: 'skip', note: 'hidden here by something else' })
  assert.match(by.throws!.note, /boom/)
  // Only four switches have a check here: the rest show up as not covered.
  assert.equal(by.coverage!.result, 'fail')
  assert.doesNotMatch(by.coverage!.note, /hideGrok|detailOverlay/)
  assert.match(by.coverage!.note, /birdLogo/)
  assert.ok(PLAYBOOK.every((key) => typeof defaults[key] === 'boolean'))
})
