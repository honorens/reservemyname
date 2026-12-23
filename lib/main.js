import { readFileSync } from 'node:fs'
import { CliError } from './errors.js'
import { validateName } from './name.js'
import * as npm from './npm.js'
import { createPlaceholder, VERSION } from './placeholder.js'
import { findPackage, waitForApproval, waitForRelease } from './registry.js'
import * as ui from './ui.js'

const HELP = `
Reserve an npm package name.

Usage
  npx reservemyname [name]

Options
  -h, --help     Show this help
  -v, --version  Show the version
`

const npmError = (message, error) =>
  new CliError(message, { detail: [error.summary, error.detail].filter(Boolean).join('\n') })

const isWebUrl = (value) => URL.canParse(value) && /^https?:$/.test(new URL(value).protocol)

function checkName(name) {
  const problem = validateName(name)
  if (problem) throw new CliError(`Invalid name "${name}"`, { detail: problem })
  return name
}

function askName() {
  if (!ui.interactive) {
    throw new CliError('No package name given', { detail: 'Usage: npx reservemyname <name>' })
  }
  return ui.ask('Which name do you want to reserve?', validateName)
}

async function ensureAvailable(name) {
  const existing = await ui.spin(`Checking ${name}`, () => findPackage(name))
  if (existing) {
    throw new CliError(`${name} is already taken`, {
      detail: [
        [existing.version && `v${existing.version}`, existing.description].filter(Boolean).join(' - '),
        `https://www.npmjs.com/package/${name}`,
      ].filter(Boolean).join('\n'),
    })
  }
  ui.step(`${ui.bold(name)} is available`)
}

async function ensureLoggedIn() {
  const check = () => ui.spin('Checking your npm account', npm.whoami)
  let result = await check()
  if (!result.ok && ['ENEEDAUTH', 'E401'].includes(result.error.code)) {
    if (!ui.interactive) {
      throw new CliError('You are not logged in to npm', { detail: 'Run: npm login' })
    }
    ui.step('Log in to npm to continue', [], ui.cyan('◆'))
    if (!(await npm.login())) throw new CliError('npm login failed')
    result = await check()
  }
  if (!result.ok) throw npmError('Could not check your npm account', result.error)
  ui.step(`Logged in as ${ui.bold(result.data)}`)
}

async function waitForUser({ authUrl, doneUrl }) {
  ui.step(ui.bold('Open this link to approve the publish'), [ui.cyan(authUrl)], ui.cyan('◆'))
  return ui.spin('Waiting for your approval', () => waitForApproval(doneUrl))
}

async function publish(name, dir) {
  const label = `Publishing ${name}@${VERSION}`
  let result = await ui.spin(label, () => npm.publish(name, dir))

  if (!result.ok && result.error.code === 'EOTP') {
    const { authUrl, doneUrl } = result.error
    if (isWebUrl(authUrl) && isWebUrl(doneUrl)) {
      const otp = await waitForUser({ authUrl, doneUrl })
      ui.step('Approved')
      result = await ui.spin(label, () => npm.publish(name, dir, otp))
    } else if (ui.interactive) {
      // npm 10 and older do not report the link, and some accounts use a code. npm asks by itself.
      ui.step('npm needs your confirmation', [], ui.cyan('◆'))
      if (await npm.publishInteractive(name, dir)) return
      throw new CliError(`${name} was not reserved`, { detail: 'See the npm error above' })
    }
  }
  if (!result.ok) throw npmError(`${name} was not reserved`, result.error)
}

async function release(name) {
  ui.step('npm accepted the package')
  const released = await ui.spin('Waiting for npm to release it, this can take a few minutes', () =>
    waitForRelease(name, VERSION),
  )
  const page = ui.cyan(`https://www.npmjs.com/package/${name}`)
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
    ui.cyan(`https://www.npmjs.com/package/${name}/access`),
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

  try {
    const option = args.find((arg) => arg.startsWith('-'))
    if (option) throw new CliError(`Unknown option ${option}`, { detail: 'Run: npx reservemyname --help' })
    if (args.length > 1) {
      throw new CliError('Give only one name', { detail: 'Usage: npx reservemyname <name>' })
    }
    await reserve(args[0])
    return 0
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    ui.failure(error)
    return error.exitCode
  }
}
