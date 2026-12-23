import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { basename } from 'node:path'
import { CliError } from './errors.js'
import { REGISTRY } from './registry.js'

function spawnNpm(args, { env, ...options }) {
  const execPath = process.env.npm_execpath
  const settings = { ...options, env: { ...process.env, ...env } }
  // npx tells us which npm it belongs to. Running it with node also avoids npm.cmd on Windows.
  if (execPath && basename(execPath) === 'npm-cli.js') {
    return spawn(process.execPath, [execPath, ...args], settings)
  }
  return spawn('npm', args, { ...settings, shell: process.platform === 'win32' })
}

/** Runs npm without showing its output. `onOutput` gets everything printed so far. */
function run(args, { onOutput, ...options } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawnNpm(args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      stdout += chunk
      onOutput?.(stdout)
    })
    child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr += chunk))
    child.on('error', (error) =>
      reject(new CliError('Could not run npm', { detail: error.message })),
    )
    child.on('close', (code) => resolve({ ok: code === 0, stdout, stderr }))
  })
}

/** Reads npm's JSON output. Some commands print their options first, so the last object counts. */
function parseJson(text) {
  for (const part of [text, text.slice(text.lastIndexOf('\n{') + 1)]) {
    try {
      return JSON.parse(part)
    } catch {}
  }
  return null
}

/** The first error line that is meant for people. */
const readError = (stderr) => stderr.match(/^npm (?:error|ERR!) (?!code |A complete log)(.+)/m)?.[1]

/** Runs npm with `--json`. Returns `{ ok, data, error }`, where `error` is npm's error object. */
async function runJson(args, options) {
  const { ok, stdout, stderr } = await run([...args, '--json'], options)
  const data = parseJson(stdout)
  if (ok) return { ok, data }
  return { ok, error: data?.error ?? { summary: readError(stderr) ?? 'npm failed without a message' } }
}

const registryArgs = [`--registry=${REGISTRY}`]

export const whoami = () => runJson(['whoami', ...registryArgs])

/** Logs in through the browser. Calls `onLink` with the login page. npm saves the session. */
export async function login(onLink) {
  let link
  const { ok, stderr } = await run(['login', '--auth-type=web', ...registryArgs], {
    onOutput(stdout) {
      if (link) return
      link = stdout.match(/(https?:\/\/\S+)\r?\n/)?.[1]
      if (link) onLink(link)
    },
  })
  if (!ok) {
    throw new CliError('Could not log in to npm', {
      detail: readError(stderr) ?? 'Run: npm login',
    })
  }
}

// A registry configured for the scope would win over --registry.
const packageRegistryArgs = (name) =>
  name.startsWith('@')
    ? [...registryArgs, `--${name.split('/')[0]}:registry=${REGISTRY}`]
    : registryArgs

const otpEnv = (otp) => (otp ? { npm_config_otp: otp } : {})

/** Runs the command with a downloaded npm 11, for users whose own npm is too old for it. */
const withNewerNpm = (args) => ['exec', '--yes', '--package=npm@11', '--', 'npm', ...args]

/** Publishes the package. Before approval, npm answers with EOTP and the link to approve it. */
export async function publish(name, cwd, otp) {
  const args = ['publish', '--access=public', ...packageRegistryArgs(name)]
  const result = await runJson(args, { cwd, env: otpEnv(otp) })
  if (otp || result.ok || result.error.code !== 'EOTP' || result.error.authUrl) return result
  // npm 10 and older do not report the link.
  const retry = await runJson(withNewerNpm(args), { cwd })
  return retry.ok || retry.error.code ? retry : result
}

/** `npm trust` can allow publishing since npm 11.15. */
async function canTrust() {
  const { stdout } = await run(['--version'])
  const [major, minor] = stdout.trim().split('.').map(Number)
  return major > 11 || (major === 11 && minor >= 15)
}

/** Lets a GitHub Actions workflow publish the package. */
export async function trustGitHub(name, repository, file, otp) {
  const args = ['trust', 'github', name, `--repo=${repository}`, `--file=${file}`]
  args.push('--allow-publish', '--yes', ...packageRegistryArgs(name))
  // Another folder, because npm compares the options with the package.json it finds.
  const options = { cwd: tmpdir(), env: otpEnv(otp) }
  return runJson((await canTrust()) ? args : withNewerNpm(args), options)
}
