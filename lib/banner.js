import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const LOG_SETTING = /^\s*(loglevel|silent|quiet)\b/m

/**
 * npx from npm 12 prints two "npm notice run ..." lines before it starts a command,
 * and a package cannot turn them off. Returns how many terminal rows they take, or 0
 * if there is any doubt that they are right above the cursor.
 */
export function countNpxRows(args, columns, env = process.env) {
  const startedByNpx =
    env.npm_command === 'exec' &&
    env.npm_lifecycle_event === 'npx' &&
    /^['"]?reservemyname['"]?$/.test(env.npm_lifecycle_script ?? '')
  if (!startedByNpx || !columns) return 0
  if (!env.npm_config_user_agent?.startsWith('npm/12.')) return 0

  // The lines are missing when the user has changed the log level.
  if (env.npm_config_loglevel) return 0
  const configs = [env.npm_config_userconfig, env.npm_config_globalconfig]
  if (env.npm_config_local_prefix) configs.push(join(env.npm_config_local_prefix, '.npmrc'))
  if (configs.some((file) => file && hasLogSetting(file))) return 0

  const lines = ['npx', [env.npm_lifecycle_script, ...args].join(' ')]
  return lines.reduce((rows, line) => rows + Math.ceil(`npm notice run ${line}`.length / columns), 0)
}

function hasLogSetting(file) {
  try {
    return LOG_SETTING.test(readFileSync(file, 'utf8'))
  } catch (error) {
    return error.code !== 'ENOENT'
  }
}
