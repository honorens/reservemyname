import { builtinModules } from 'node:module'

const PART = /^[a-z0-9~-][a-z0-9._~-]*$/
const BLOCKED = new Set(['node_modules', 'favicon.ico'])

/** Returns why npm would refuse the name for a new package, or null if it is valid. */
export function validateName(name) {
  if (!name) return 'Enter a package name'
  if (name.length > 214) return 'Name must be 214 characters or fewer'
  if (name !== name.toLowerCase()) return 'Name must be lowercase'

  const scoped = name.startsWith('@')
  const parts = scoped ? name.slice(1).split('/') : [name]
  if (scoped && parts.length !== 2) return 'Scoped names look like @scope/name'
  if (!parts.every((part) => PART.test(part))) {
    return 'Use only a-z, 0-9, "-", "." and "_", and do not start with "." or "_"'
  }
  if (BLOCKED.has(name) || builtinModules.includes(name)) {
    return `"${name}" is a name npm does not allow`
  }
  return null
}
