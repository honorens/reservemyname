import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const REPOSITORY = /^[a-z\d](?:[a-z\d-]*[a-z\d])?\/[\w.-]+$/i

/** Reads `owner/repo` from a repository URL or short name. Returns null if it is not on GitHub. */
export function parseRepository(value) {
  const text = value.trim().replace(/^git\+/, '').replace(/\/$/, '').replace(/\.git$/, '')
  const path =
    text.match(/^(?:https?|ssh|git):\/\/(?:[^@/]+@)?(?:www\.)?github\.com(?::\d+)?\/(.+)$/i)?.[1] ??
    // A host without a dot is an alias from the user's SSH config.
    text.match(/^[^@/]+@(?:github\.com|[^./:]+):(.+)$/i)?.[1] ??
    text.replace(/^(?:github:|github\.com\/)/i, '')
  return REPOSITORY.test(path) ? path : null
}

export const validateRepository = (value) =>
  parseRepository(value) ? null : 'Enter it as owner/repository'

export const validateWorkflow = (value) =>
  /^\w[\w.-]*\.ya?ml$/.test(value) ? null : 'Enter only the filename, for example publish.yml'

const git = (...args) =>
  new Promise((resolve) => {
    execFile('git', args, (error, stdout) => resolve(error ? null : stdout.trim()))
  })

/** The GitHub repository of the current folder: `{ root, repository }`, or null. */
export async function findLocalRepository() {
  const [root, remote] = await Promise.all([
    git('rev-parse', '--show-toplevel'),
    git('remote', 'get-url', 'origin'),
  ])
  const repository = remote && parseRepository(remote)
  return root && repository ? { root, repository } : null
}

export const sameRepository = (a, b) => a.toLowerCase() === b.toLowerCase()

function installSteps(root) {
  const has = (file) => existsSync(join(root, file))
  if (has('pnpm-lock.yaml')) return ['corepack enable', 'pnpm install --frozen-lockfile']
  if (has('yarn.lock')) {
    const berry = readFileSync(join(root, 'yarn.lock'), 'utf8').includes('__metadata:')
    return ['corepack enable', `yarn install ${berry ? '--immutable' : '--frozen-lockfile'}`]
  }
  if (has('package-lock.json') || has('npm-shrinkwrap.json')) return ['npm ci']
  return ['npm install']
}

export const renderWorkflow = (root) => `name: Publish

on:
  release:
    types: [published]

permissions:
  contents: read
  id-token: write # lets npm trust this workflow, no token needed

jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          registry-url: https://registry.npmjs.org
          package-manager-cache: false
      - name: Check that the release tag matches package.json
        env:
          TAG: \${{ github.event.release.tag_name }}
        run: test "\${TAG#v}" = "$(node -p "require('./package.json').version")"
${installSteps(root).map((command) => `      - run: ${command}`).join('\n')}
      - run: npm run build --if-present
      - run: npm publish
`

export const workflowPath = (file) => `.github/workflows/${file}`

/** Creates the workflow and never replaces an existing file. */
export async function createWorkflow(root, file) {
  const target = join(root, workflowPath(file))
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, renderWorkflow(root), { flag: 'wx' })
}

export const workflowExists = (root, file) => existsSync(join(root, workflowPath(file)))

/** Lists what package.json needs before npm accepts a publish from this repository. */
export function findManifestProblems(root, name, repository) {
  let manifest
  try {
    manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  } catch {
    return [`Add a package.json with the name ${name}`]
  }
  const problems = []
  if (manifest.name !== name) problems.push(`Set "name" to "${name}" in package.json`)
  const url = manifest.repository?.url ?? manifest.repository
  const current = typeof url === 'string' ? parseRepository(url) : null
  if (!current || !sameRepository(current, repository)) {
    problems.push(`Set "repository" to "github:${repository}" in package.json`)
  }
  return problems
}
