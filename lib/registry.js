import { setTimeout as sleep } from 'node:timers/promises'
import { CliError } from './errors.js'

// Always the public registry, even if the user's npm points to a mirror.
export const REGISTRY = (
  process.env.RESERVEMYNAME_REGISTRY || 'https://registry.npmjs.org'
).replace(/\/*$/, '/')

const REQUEST_TIMEOUT = 15_000
const AUTH_TIMEOUT = 10 * 60_000
const RELEASE_TIMEOUT = 5 * 60_000
const RELEASE_INTERVAL = 3000

async function request(url) {
  try {
    return await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
    })
  } catch (error) {
    throw new CliError('Could not reach the npm registry', {
      detail: error.cause?.message || error.message,
    })
  }
}

const packageUrl = (name) => REGISTRY + name.replace('/', '%2f')

/** Returns `{ summary, maintainers }` of the package that owns the name, or null if it is free. */
export async function findPackage(name) {
  const response = await request(packageUrl(name))
  if (response.status === 404) return null
  if (!response.ok) {
    throw new CliError(`The npm registry answered with HTTP ${response.status}`)
  }
  const data = await response.json()
  // A fully unpublished package has no versions. npm decides if it can be reused.
  if (!Object.keys(data.versions ?? {}).length) return null
  const version = data['dist-tags']?.latest
  return {
    summary: [version && `v${version}`, data.description].filter(Boolean).join(' - '),
    maintainers: (data.maintainers ?? []).map(({ name }) => name),
  }
}

/** Waits until the user approves the publish in the browser. Returns a one-time token. */
export async function waitForApproval(doneUrl) {
  const deadline = Date.now() + AUTH_TIMEOUT
  while (Date.now() < deadline) {
    const response = await request(doneUrl)
    const body = await response.json().catch(() => ({}))
    if (response.status === 200 && body.token) return body.token
    if (response.status !== 202) {
      throw new CliError('npm did not get your approval', {
        detail: body.error || body.message || `npm answered with HTTP ${response.status}`,
      })
    }
    const retryAfter = Number(response.headers.get('retry-after'))
    await sleep(retryAfter > 0 ? retryAfter * 1000 : 1000)
  }
  throw new CliError('npm did not get your approval in time')
}

/**
 * npm holds the first publish of a new name for a check and shows its own
 * "0.0.0-stage" version until then. Returns false if the version is still not out in time.
 */
export async function waitForRelease(name, version) {
  const deadline = Date.now() + RELEASE_TIMEOUT
  while (Date.now() < deadline) {
    // The package is already accepted, so a failed request only means trying again.
    const response = await request(packageUrl(name)).catch(() => null)
    const data = response?.ok ? await response.json().catch(() => null) : null
    if (data?.versions?.[version]) return true
    await sleep(RELEASE_INTERVAL)
  }
  return false
}
