import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { countNpxRows } from './banner.js'
import { checkNames } from './check.js'
import { CliError } from './errors.js'
import { validateRepository, validateWorkflow } from './github.js'
import { reserve } from './reserve.js'
import { setUpPublishing } from './setup.js'
import * as ui from './ui.js'

const HELP = `
Reserve an npm package name and set up publishing from GitHub Actions.

Usage
  npx -y reservemyname [name]
  npx -y reservemyname --check <names...>

If the package is already yours, only the publishing setup runs.

Options
  --check                 Only show which names are free
  --repo <owner/repo>     GitHub repository that publishes the package
  --file <publish.yml>    Workflow filename
  --yes                   Do not ask, accept the defaults
  -h, --help              Show this help
  -v, --version           Show the version
`

const OPTIONS = {
  check: { type: 'boolean' },
  repo: { type: 'string' },
  file: { type: 'string' },
  yes: { type: 'boolean', short: 'y' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
}

const usageError = (message, detail = 'Run: npx -y reservemyname --help') =>
  new CliError(message, { detail })

function parse(args) {
  let parsed
  try {
    parsed = parseArgs({ args, options: OPTIONS, allowPositionals: true })
  } catch (error) {
    throw usageError(error.message.split('. ')[0])
  }
  const { values, positionals: names } = parsed
  if (values.help || values.version) return { ...values, names }

  if (values.check && !names.length) throw usageError('Give at least one name to check')
  if (!values.check && names.length > 1) {
    throw usageError('Give only one name', 'To check several names, add --check')
  }
  const checks = [
    ['repo', validateRepository],
    ['file', validateWorkflow],
  ]
  for (const [option, validate] of checks) {
    const problem = values[option] !== undefined && validate(values[option])
    if (problem) throw usageError(`Invalid --${option} "${values[option]}"`, problem)
  }
  return { ...values, names }
}

async function run(args) {
  const { help, version, check, names, ...setup } = parse(args)
  if (help) {
    console.log(HELP)
    return 0
  }
  if (version) {
    const file = new URL('../package.json', import.meta.url)
    console.log(JSON.parse(readFileSync(file, 'utf8')).version)
    return 0
  }

  ui.eraseRows(countNpxRows(args, process.stdout.columns))
  ui.intro()
  if (check) return checkNames(names)
  const needsLogin = Boolean(setup.repo || setup.file)
  const name = await reserve(names[0], { needsLogin })
  return setUpPublishing(name, setup)
}

/** Runs the CLI and returns the exit code. */
export async function main(args) {
  process.once('SIGINT', () => {
    ui.showCursor()
    console.log()
    ui.failure(ui.cancelled())
    process.exit(130)
  })
  try {
    return await run(args)
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    ui.failure(error)
    return error.exitCode
  }
}
