import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runChecks } from './selftest.ts'
import { defaults } from './settings.ts'

test('a check passes, fails with its reason, is skipped where it does not apply, and fails on a throw', () => {
  const results = runChecks([
    { name: 'ok', run: () => null },
    { name: 'bad', run: () => 'not found: x' },
    { name: 'off', when: (values) => values.hideGrok, run: () => 'never runs' },
    { name: 'absent', run: () => 'skip' },
    { name: 'throws', run: () => { throw new Error('boom') } },
  ], { ...defaults, hideGrok: false }, '/home')
  assert.deepEqual(results.map((r) => r.result), ['pass', 'fail', 'skip', 'skip', 'fail'])
  assert.equal(results[1]!.note, 'not found: x')
  assert.match(results[4]!.note, /boom/)
})
