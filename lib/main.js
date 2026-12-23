import { readFileSync } from 'node:fs'
import { countNpxRows } from './banner.js'
import { CliError } from './errors.js'
import { validateName } from './name.js'
import * as npm from './npm.js'
import { createPlaceholder, VERSION } from './placeholder.js'
import { findPackage, waitForApproval, waitForRelease } from './registry.js'
import * as ui from './ui.js'

const HELP = `
Reserve an npm package name.

Usage
  npx -y reservemyname [name]

Options
  -h, --help     Show this help
  -v, --version  Show the version
`

const pageUrl = (name) => `https://www.npmjs.com/package/${name}`

/** Turns npm's error into a short message without request details and generic advice. */
function npmError(message, { code, summary = '', detail = '' }) {
  const reason = summary.replace(/^\d{3} .+? - [A-Z]+ \S+ - /, '')
  return new CliError(message, {
    detail: [reason, code !== 'E403' && detail].filter(Boolean).join('\n'),
  })
}

function publishError(name, error) {
  const similar = error.summary?.match(/too similar to existing packages? ([^;]+)/)?.[1]
  if (!similar) return npmError(`${name} was not reserved`, error)
  return new CliError(`${name} is too similar to existing packages`, {
    items: similar.split(',').map((item) => item.trim()),
  })
}

const isWebUrl = (value) => URL.canParse(value) && /^https?:$/.test(new URL(value).protocol)

function checkName(name) {
  const problem = validateName(name)
  if (problem) throw new CliError(`Invalid name "${name}"`, { detail: problem })
  return name
}

function askName() {
  if (!ui.interactive) {
    throw new CliError('No package name given', { detail: 'Usage: npx -y reservemyname <name>' })
  }
  return ui.ask('Which name do you want to reserve?', validateName)
}

async function ensureAvailable(name) {
  const existing = await ui.spin(`Checking ${name}`, () => findPackage(name))
  if (existing) {
    throw new CliError(`${name} is already taken`, {
      detail: [
        [existing.version && `v${existing.version}`, existing.description].filter(Boolean).join(' - '),
        pageUrl(name),
      ].filter(Boolean).join('\n'),
    })
  }
  ui.step(`${ui.bold(name)} is available`)
}

async function logIn() {
  let showLink
  const link = new Promise((resolve) => (showLink = resolve))
  const login = npm.login(showLink)
  const url = await ui.spin('Starting npm login', () => Promise.race([link, login]))
  if (!url) return
  ui.step(ui.bold('Open this link to log in to npm'), [ui.cyan(url)], ui.cyan('◆'))
  await ui.spin('Waiting for you to log in', () => login)
}

async function ensureLoggedIn() {
  const check = () => ui.spin('Checking your npm account', npm.whoami)
  let result = await check()
  if (!result.ok && ['ENEEDAUTH', 'E401'].includes(result.error.code)) {
    if (!ui.interactive) {
      throw new CliError('You are not logged in to npm', { detail: 'Run: npm login' })
    }
    await logIn()
    result = await check()
  }
  if (!result.ok) throw npmError('Could not check your npm account', result.error)
  ui.step(`Logged in as ${ui.bold(result.data)}`)
}

async function getApproval({ authUrl, doneUrl }) {
  if (!isWebUrl(authUrl) || !isWebUrl(doneUrl)) {
    return ui.ask('Enter the code from your authenticator app', (code) =>
      code ? null : 'Enter the code',
    )
  }
  ui.step(ui.bold('Open this link to approve the publish'), [ui.cyan(authUrl)], ui.cyan('◆'))
  return ui.spin('Waiting for your approval', () => waitForApproval(doneUrl))
}

async function publish(name, dir) {
  const label = `Publishing ${name}@${VERSION}`
  let result = await ui.spin(label, () => npm.publish(name, dir))

  const canApprove = ui.interactive || isWebUrl(result.error?.authUrl)
  if (!result.ok && result.error.code === 'EOTP' && canApprove) {
    const otp = await getApproval(result.error)
    ui.step('Approved')
    result = await ui.spin(label, () => npm.publish(name, dir, otp))
  }
  if (!result.ok) throw publishError(name, result.error)
}

async function release(name) {
  ui.step('npm accepted the package')
  const released = await ui.spin('Waiting for npm to release it, this can take a few minutes', () =>
    waitForRelease(name, VERSION),
  )
  // The main page can show npm's temporary text for some minutes, the version page does not.
  const page = ui.cyan(`${pageUrl(name)}/v/${VERSION}`)
  if (released) return ui.step(ui.bold(`${name} is reserved`), [page], ui.green('✔'))
  ui.step(
    ui.bold(`${name} is waiting for npm to release it`),
    [page, ui.dim('npm shows a temporary page until then. You do not need to publish again.')],
    ui.cyan('◆'),
  )
}

function showNextStep(name) {
  const fields = [
    ['Publisher', 'GitHub Actions'],
    ['Organization or user', 'your GitHub user'],
    ['Repository', 'your GitHub repository'],
    ['Workflow filename', 'publish.yml'],
    ['Allowed actions', 'Allow npm publish'],
  ]
  ui.outro(ui.bold('Next: add a Trusted Publisher to publish from GitHub Actions'), [
    ui.cyan(`${pageUrl(name)}/access`),
    '',
    ...fields.map(([label, value]) => `${ui.dim(label.padEnd(22))}${value}`),
  ])
}

async function reserve(givenName) {
  ui.intro()
  const name = givenName === undefined ? await askName() : checkName(givenName)
  await ensureAvailable(name)
  await ensureLoggedIn()

  const placeholder = await createPlaceholder(name)
  process.once('exit', placeholder.remove)
  try {
    await publish(name, placeholder.dir)
  } finally {
    placeholder.remove()
    process.off('exit', placeholder.remove)
  }
  await release(name)
  showNextStep(name)
}

/** Runs the CLI and returns the exit code. */
export async function main(args) {
  if (args.includes('-h') || args.includes('--help')) {
    console.log(HELP)
    return 0
  }
  if (args.includes('-v') || args.includes('--version')) {
    const file = new URL('../package.json', import.meta.url)
    console.log(JSON.parse(readFileSync(file, 'utf8')).version)
    return 0
  }

  process.once('SIGINT', () => {
    ui.showCursor()
    console.log()
    ui.failure(ui.cancelled())
    process.exit(130)
  })

  ui.eraseRows(countNpxRows(args, process.stdout.columns))
  try {
    const option = args.find((arg) => arg.startsWith('-'))
    if (option) throw new CliError(`Unknown option ${option}`, { detail: 'Run: npx -y reservemyname --help' })
    if (args.length > 1) {
      throw new CliError('Give only one name', { detail: 'Usage: npx -y reservemyname <name>' })
    }
    await reserve(args[0])
    return 0
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    ui.failure(error)
    return error.exitCode
  }
}
