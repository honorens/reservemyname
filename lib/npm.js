import { spawn } from 'node:child_process'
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

function run(args, options) {
  return new Promise((resolve, reject) => {
    const child = spawnNpm(args, options)
    let stdout = ''
    let stderr = ''
    child.stdout?.setEncoding('utf8').on('data', (chunk) => (stdout += chunk))
    child.stderr?.setEncoding('utf8').on('data', (chunk) => (stderr += chunk))
    child.on('error', (error) =>
      reject(new CliError('Could not run npm', { detail: error.message })),
    )
    child.on('close', (code) => resolve({ ok: code === 0, stdout, stderr }))
  })
}

function parseJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Runs npm with `--json`. Returns `{ ok, data, error }`, where `error` is npm's error object. */
async function runJson(args, options) {
  const { ok, stdout, stderr } = await run([...args, '--json'], {
    ...options,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const data = parseJson(stdout)
  if (ok) return { ok, data }
  return { ok, error: data?.error ?? { summary: stderr.trim() || 'npm failed without a message' } }
}

/** Runs npm attached to the user's terminal. */
async function runInteractive(args, options) {
  const { ok } = await run(args, { ...options, stdio: 'inherit' })
  return ok
}

const registryArgs = [`--registry=${REGISTRY}`]

export const whoami = () => runJson(['whoami', ...registryArgs])
export const login = () => runInteractive(['login', ...registryArgs])

function publishArgs(name) {
  const args = ['publish', '--access=public', ...registryArgs]
  // A registry configured for the scope would win over --registry.
  if (name.startsWith('@')) args.push(`--${name.split('/')[0]}:registry=${REGISTRY}`)
  return args
}

export const publish = (name, cwd, otp) =>
  runJson(publishArgs(name), { cwd, env: otp ? { npm_config_otp: otp } : {} })

export const publishInteractive = (name, cwd) => runInteractive(publishArgs(name), { cwd })
