import { CliError } from './errors.js'
import * as npm from './npm.js'
import { waitForApproval } from './registry.js'
import * as ui from './ui.js'

const isWebUrl = (value) => URL.canParse(value) && /^https?:$/.test(new URL(value).protocol)
const isLoggedOut = ({ ok, error }) => !ok && ['ENEEDAUTH', 'E401'].includes(error.code)

/** Turns npm's error into a short message without request details and generic advice. */
export function npmError(message, { code, summary = '', detail = '' }) {
  const reason = summary.replace(/^\d{3} .+? - [A-Z]+ \S+ - /, '')
  return new CliError(message, {
    detail: [reason, code !== 'E403' && detail].filter(Boolean).join('\n'),
  })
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

const check = () => ui.spin('Checking your npm account', npm.whoami)

/** Returns the npm user, or null when nobody is logged in. */
export async function getUser() {
  const result = await check()
  return result.ok ? result.data : null
}

export async function ensureLoggedIn() {
  let result = await check()
  if (isLoggedOut(result)) {
    if (!ui.interactive) {
      throw new CliError('You are not logged in to npm', { detail: 'Run: npm login' })
    }
    await logIn()
    result = await check()
  }
  if (!result.ok) throw npmError('Could not check your npm account', result.error)
  ui.step(`Logged in as ${ui.bold(result.data)}`)
  return result.data
}

/** Asks the user to approve an action on npm. Returns a one-time password. */
async function getApproval(action, { authUrl, doneUrl }) {
  if (!isWebUrl(authUrl) || !isWebUrl(doneUrl)) {
    return ui.ask('Enter the code from your authenticator app', (code) =>
      code ? null : 'Enter the code',
    )
  }
  ui.step(ui.bold(`Open this link to approve ${action}`), [ui.cyan(authUrl)], ui.cyan('◆'))
  return ui.spin('Waiting for your approval', () => waitForApproval(doneUrl))
}

/** Runs an npm action, and runs it again with a one-time password if npm wants approval. */
export async function runWithApproval({ label, action, run }) {
  const result = await ui.spin(label, () => run())
  const canApprove = ui.interactive || isWebUrl(result.error?.authUrl)
  if (result.ok || result.error.code !== 'EOTP' || !canApprove) return result

  const otp = await getApproval(action, result.error)
  ui.step('Approved')
  return ui.spin(label, () => run(otp))
}
