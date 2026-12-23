import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { renderTutorial } from '../lib/tutorial.js'

test('tutorial.svg is up to date (npm run build)', () => {
  const file = readFileSync(new URL('../tutorial.svg', import.meta.url), 'utf8')
  assert.equal(file, renderTutorial('heisenberg'))
})

test('draws every allowed name', () => {
  for (const name of ['a', 'abcdefghijklmnopqrstuvwxyz', '0123456789-._~', '@me/pkg', 'x'.repeat(214)]) {
    const svg = renderTutorial(name)
    assert.ok(svg.includes(`npmjs.com/package/${name}/access`), name)
    assert.doesNotMatch(svg, /undefined|NaN|\{\{|@\d/, name)
    const ids = new Set([...svg.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]))
    for (const [, id] of svg.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(id), `${name}: ${id}`)
  }
})
