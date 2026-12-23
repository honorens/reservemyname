import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  findManifestProblems,
  parseRepository,
  renderWorkflow,
  validateWorkflow,
} from '../lib/github.js'

function withFolder(callback) {
  const dir = mkdtempSync(join(tmpdir(), 'rmn-github-'))
  try {
    return callback(dir, (file, text = '') => writeFileSync(join(dir, file), text))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('reads the repository from every usual form', () => {
  const forms = [
    'walter/blue.js',
    'github:walter/blue.js',
    'github.com/walter/blue.js',
    'https://github.com/walter/blue.js',
    'https://github.com/walter/blue.js/',
    'https://token@github.com/walter/blue.js.git',
    'git+https://github.com/walter/blue.js.git',
    'ssh://git@github.com/walter/blue.js.git',
    'git@github.com:walter/blue.js.git',
    'git@work-alias:walter/blue.js.git',
  ]
  for (const form of forms) assert.equal(parseRepository(form), 'walter/blue.js', form)
})

test('rejects what is not a GitHub repository', () => {
  const forms = ['', 'walter', 'a/b/c', 'https://gitlab.com/a/b', 'git@gitlab.com:a/b.git', '-a/b', 'a b/c', 'a/b;c']
  for (const form of forms) assert.equal(parseRepository(form), null, form)
})

test('accepts only a workflow filename', () => {
  for (const file of ['publish.yml', 'npm-release.yaml']) assert.equal(validateWorkflow(file), null)
  for (const file of ['', 'publish', '../a.yml', '.github/workflows/a.yml', 'a b.yml', '.yml']) {
    assert.ok(validateWorkflow(file), file)
  }
})

test('installs with the package manager of the project', () => {
  const cases = [
    [[], 'npm install'],
    [['package-lock.json'], 'npm ci'],
    [['pnpm-lock.yaml'], 'pnpm install --frozen-lockfile'],
    [['yarn.lock'], 'yarn install --frozen-lockfile'],
    [['yarn.lock', '__metadata:\n'], 'yarn install --immutable'],
  ]
  for (const [lockfile, command] of cases) {
    withFolder((dir, write) => {
      if (lockfile.length) write(...lockfile)
      assert.ok(renderWorkflow(dir).includes(`- run: ${command}\n`), command)
    })
  }
})

test('finds what package.json is missing', () => {
  withFolder((dir, write) => {
    const problems = () => findManifestProblems(dir, 'blue', 'walter/blue').length
    assert.equal(problems(), 1)
    write('package.json', '{"name":"other"}')
    assert.equal(problems(), 2)
    write('package.json', '{"name":"blue","repository":"github:Walter/blue"}')
    assert.equal(problems(), 0)
    write('package.json', '{"name":"blue","repository":{"url":"git+https://github.com/walter/blue.git"}}')
    assert.equal(problems(), 0)
  })
})
