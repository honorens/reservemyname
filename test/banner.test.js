import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { countNpxRows } from '../lib/banner.js'

const npx = {
  npm_command: 'exec',
  npm_lifecycle_event: 'npx',
  npm_lifecycle_script: "'reservemyname'",
  npm_config_user_agent: 'npm/12.1.0 node/v24.18.0 darwin arm64 workspaces/false',
}

test('counts the rows printed by npx, including wrapped ones', () => {
  assert.equal(countNpxRows(['heisenberg'], 80, npx), 2)
  assert.equal(countNpxRows(['heisenberg'], 30, npx), 3)
})

test('erases nothing when the rows may be missing', () => {
  const cases = [
    {},
    { ...npx, npm_command: 'run' },
    { ...npx, npm_lifecycle_script: 'other-tool' },
    { ...npx, npm_config_user_agent: 'npm/11.6.0 node/v24.0.0' },
    { ...npx, npm_config_loglevel: 'silent' },
  ]
  for (const env of cases) assert.equal(countNpxRows(['heisenberg'], 80, env), 0)

  const dir = mkdtempSync(join(tmpdir(), 'rmn-banner-'))
  try {
    const file = join(dir, '.npmrc')
    writeFileSync(file, 'fund=false\nloglevel=error\n')
    assert.equal(countNpxRows([], 80, { ...npx, npm_config_userconfig: file }), 0)
    writeFileSync(file, 'fund=false\n')
    assert.equal(countNpxRows([], 80, { ...npx, npm_config_userconfig: file }), 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
