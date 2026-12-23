import { CliError } from './errors.js'
import { validateName } from './name.js'
import { findPackage } from './registry.js'
import * as ui from './ui.js'

async function checkName(name) {
  const problem = validateName(name)
  if (problem) return { name, status: 'invalid', note: problem }
  try {
    const existing = await findPackage(name)
    if (!existing) return { name, status: 'available' }
    return { name, status: 'taken', note: existing.summary }
  } catch (error) {
    if (!(error instanceof CliError)) throw error
    return { name, status: 'unknown', note: error.detail || error.message }
  }
}

/** Shows which names are free, without publishing. Returns 0 only if all of them are. */
export async function checkNames(names) {
  const unique = [...new Set(names)]
  const label = unique.length === 1 ? `Checking ${unique[0]}` : `Checking ${unique.length} names`
  const results = await ui.spin(label, () => Promise.all(unique.map(checkName)))

  const width = Math.max(...unique.map((name) => name.length))
  for (const { name, status, note = '' } of results) {
    const free = status === 'available'
    const mark = free ? ui.green('✔') : ui.red('✖')
    const state = (free ? ui.green : ui.red)(status.padEnd(9))
    const room = ui.columns - width - 18
    const text = note.length > room ? `${note.slice(0, Math.max(0, room - 1))}…` : note
    ui.row(mark, `${ui.bold(name.padEnd(width))}  ${state}  ${ui.dim(text)}`)
  }
  const free = results.filter(({ status }) => status === 'available').length
  ui.gap()
  ui.outro(
    ui.bold(`${free} of ${results.length} available`),
    free ? [ui.dim('npm can still refuse a name that is too similar to another package')] : [],
  )
  return free === results.length ? 0 : 1
}
