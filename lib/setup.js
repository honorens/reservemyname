import { npmError, runWithApproval } from './account.js'
import { CliError } from './errors.js'
import * as github from './github.js'
import * as npm from './npm.js'
import * as ui from './ui.js'

const DEFAULT_WORKFLOW = 'publish.yml'
const EXAMPLE = 'https://github.com/honorens/reservemyname#publish-from-github-actions'

const accessUrl = (name) => `https://www.npmjs.com/package/${name}/access`

function showManualSetup(name, { repository, file = DEFAULT_WORKFLOW } = {}) {
  const [owner, project] = repository?.split('/') ?? ['your GitHub user', 'your GitHub repository']
  const fields = [
    ['Publisher', 'GitHub Actions'],
    ['Organization or user', owner],
    ['Repository', project],
    ['Workflow filename', file],
    ['Allowed actions', 'Allow npm publish'],
  ]
  ui.outro(ui.bold('Next: add a Trusted Publisher to publish from GitHub Actions'), [
    ui.cyan(accessUrl(name)),
    '',
    ...fields.map(([label, value]) => `${ui.dim(label.padEnd(22))}${value}`),
  ])
}

async function addTrustedPublisher(name, repository, file) {
  const result = await runWithApproval({
    label: 'Adding the Trusted Publisher',
    action: 'the Trusted Publisher',
    run: (otp) => npm.trustGitHub(name, repository, file, otp),
  })
  if (result.ok) return
  if (result.error.code === 'E409') {
    throw new CliError(`${name} already has a Trusted Publisher`, {
      detail: 'npm allows only one. To change it, remove the current one first.',
    })
  }
  throw npmError('The Trusted Publisher was not added', result.error)
}

/** Offers to create the workflow. Returns true if the file is in place. */
async function addWorkflow(local, file, yes) {
  const path = github.workflowPath(file)
  if (github.workflowExists(local.root, file)) {
    ui.step(`${ui.bold(path)} already exists, it was not changed`)
    return true
  }
  const agreed = yes || (ui.interactive && (await ui.confirm(`Create ${path} here?`)))
  if (!agreed) return false
  try {
    await github.createWorkflow(local.root, file)
  } catch (error) {
    ui.warn(`Could not create ${path}`, [ui.dim(error.message)])
    return false
  }
  ui.step(`${ui.bold(path)} created`, [ui.dim(local.root)], ui.green('✔'))
  return true
}

/**
 * Connects the package to a GitHub Actions workflow.
 * `repo` and `file` skip their questions, `yes` accepts every default.
 */
export async function setUpPublishing(name, { repo, file, yes }) {
  const local = await github.findLocalRepository()
  const wanted = Boolean(repo || file || (yes && local))
  if (!wanted) {
    const question = 'Set up publishing from GitHub Actions?'
    if (!ui.interactive || yes || !(await ui.confirm(question))) {
      showManualSetup(name)
      return 0
    }
  }

  const mayAsk = ui.interactive && !yes
  let repository = repo && github.parseRepository(repo)
  if (!repository && mayAsk) {
    const answer = await ui.ask('GitHub repository', github.validateRepository, local?.repository)
    repository = github.parseRepository(answer)
  }
  repository ||= local?.repository
  if (!repository) {
    ui.warn('No GitHub repository given', [ui.dim('Add --repo owner/repository')])
    showManualSetup(name, { file })
    return 1
  }
  if (!file && mayAsk && !repo) {
    file = await ui.ask('Workflow filename', github.validateWorkflow, DEFAULT_WORKFLOW)
  }
  file ||= DEFAULT_WORKFLOW

  try {
    await addTrustedPublisher(name, repository, file)
  } catch (error) {
    if (!(error instanceof CliError) || error.exitCode === 130) throw error
    ui.warn(error.message, error.detail ? error.detail.split('\n').map(ui.dim) : [])
    showManualSetup(name, { repository, file })
    return 1
  }
  ui.step(ui.bold('Trusted Publisher added'), [ui.dim(`${repository} · ${file}`)], ui.green('✔'))

  const inRepository = local && github.sameRepository(local.repository, repository)
  const hasWorkflow = inRepository && (await addWorkflow(local, file, yes))
  const steps = [
    ...(inRepository ? github.findManifestProblems(local.root, name, repository) : []),
    hasWorkflow
      ? `Commit and push ${github.workflowPath(file)}`
      : `Add ${github.workflowPath(file)} to ${repository}: ${ui.cyan(EXAMPLE)}`,
    'Create a GitHub Release with the version from package.json as its tag, for example v0.1.0',
  ]
  ui.outro(
    ui.bold('Next: publish your first version'),
    steps.map((text, index) => `${ui.dim(`${index + 1}.`)} ${text}`),
  )
  return 0
}
