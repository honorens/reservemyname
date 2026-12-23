import { ensureLoggedIn, getUser, npmError, runWithApproval } from './account.js'
import { CliError } from './errors.js'
import { validateName } from './name.js'
import * as npm from './npm.js'
import { createPlaceholder, VERSION } from './placeholder.js'
import { findPackage, waitForRelease } from './registry.js'
import * as ui from './ui.js'

const pageUrl = (name) => `https://www.npmjs.com/package/${name}`

/** The name cannot be used, but another one can. */
class NameError extends CliError {}

function checkName(name) {
  const problem = validateName(name)
  if (problem) throw new NameError(`Invalid name "${name}"`, { detail: problem })
}

/** Returns true if the package already belongs to the user, false if the name is free. */
async function findOwn(name, needsLogin) {
  const existing = await ui.spin(`Checking ${name}`, () => findPackage(name))
  if (!existing) {
    ui.step(`${ui.bold(name)} is available`)
    return false
  }
  const user = needsLogin ? await ensureLoggedIn() : await getUser()
  if (user && existing.maintainers.includes(user)) {
    ui.step(`${ui.bold(name)} is already yours`, [ui.cyan(pageUrl(name))], ui.green('✔'))
    return true
  }
  const hint = user ? '' : 'If it is yours, log in first: npm login'
  throw new NameError(`${name} is already taken`, {
    detail: [existing.summary, pageUrl(name), hint].filter(Boolean).join('\n'),
  })
}

function publishError(name, error) {
  const similar = error.summary?.match(/too similar to existing packages? ([^;]+)/)?.[1]
  if (!similar) return npmError(`${name} was not reserved`, error)
  return new NameError(`${name} is too similar to existing packages`, {
    items: similar.split(',').map((item) => item.trim()),
  })
}

async function publish(name) {
  const placeholder = await createPlaceholder(name)
  process.once('exit', placeholder.remove)
  try {
    const result = await runWithApproval({
      label: `Publishing ${name}@${VERSION}`,
      action: 'the publish',
      run: (otp) => npm.publish(name, placeholder.dir, otp),
    })
    if (!result.ok) throw publishError(name, result.error)
  } finally {
    placeholder.remove()
    process.off('exit', placeholder.remove)
  }
}

async function showRelease(name) {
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

async function reserveName(name, needsLogin) {
  checkName(name)
  if (await findOwn(name, needsLogin)) return
  await ensureLoggedIn()
  await publish(name)
  await showRelease(name)
}

/**
 * Reserves the name, or asks for another one while it cannot be used.
 * Returns the name that now belongs to the user.
 */
export async function reserve(givenName, { needsLogin }) {
  let name = givenName
  let question = 'Which name do you want to reserve?'
  for (;;) {
    if (name === undefined) {
      if (!ui.interactive) {
        throw new CliError('No package name given', { detail: 'Usage: npx -y reservemyname <name>' })
      }
      name = await ui.ask(question, validateName)
    }
    try {
      await reserveName(name, needsLogin)
      return name
    } catch (error) {
      if (!(error instanceof NameError) || !ui.interactive) throw error
      ui.warn(error.message, ui.errorLines(error))
      question = 'Try another name'
      name = undefined
    }
  }
}
