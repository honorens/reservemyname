import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateName } from '../lib/name.js'

test('accepts valid names', () => {
  for (const name of ['heisenberg', 'a', 'my-pkg.js', '7zip', '@me/pkg', 'x'.repeat(214)]) {
    assert.equal(validateName(name), null, name)
  }
})

test('rejects invalid names', () => {
  const names = ['', 'Heisenberg', '.dot', '_under', 'two words', 'a/b', '@me', '@me/', '@me/a/b',
    '../up', 'a?b', 'fs', 'node_modules', 'x'.repeat(215)]
  for (const name of names) assert.equal(typeof validateName(name), 'string', name)
})
