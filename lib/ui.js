import { createInterface } from 'node:readline/promises'
import { CliError } from './errors.js'

const { stdin, stdout } = process
export const interactive = Boolean(stdin.isTTY && stdout.isTTY)

const useColor = Boolean(stdout.isTTY) && !process.env.NO_COLOR && process.env.TERM !== 'dumb'
const paint = (open, close) => (text) =>
  useColor ? `\x1b[${open}m${text}\x1b[${close}m` : String(text)

export const bold = paint(1, 22)
export const dim = paint(2, 22)
export const red = paint(31, 39)
export const green = paint(32, 39)
export const cyan = paint(36, 39)
const tile = paint('1;97;42', '22;39;49')

const RAIL = dim('│')
const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

const print = (line = '') => stdout.write(line.trimEnd() + '\n')
export const showCursor = () => stdout.isTTY && stdout.write('\x1b[?25h')

export const cancelled = () => new CliError('Cancelled', { exitCode: 130 })

/** Removes rows that were printed above the cursor. */
export function eraseRows(count) {
  if (count && stdout.isTTY && process.stderr.isTTY) stdout.write(`\x1b[${count}F\x1b[0J`)
}

export function intro() {
  print()
  print(`${dim('┌')}  ${tile(' Re ')}${bold('serveMy')}${tile(' Na ')}${bold('me')}`)
  print(RAIL)
}

/** A finished step with optional lines below it. */
export function step(title, lines = [], symbol = green('◆')) {
  print(`${symbol}  ${title}`)
  for (const line of lines) print(`${RAIL}  ${line}`)
  print(RAIL)
}

export function outro(title, lines = []) {
  print(`${dim('└')}  ${title}`)
  for (const line of lines) print(`   ${line}`)
  print()
}

/** The lines below an error message. */
export const errorLines = ({ detail, items }) => [
  ...(detail ? detail.trim().split('\n').map(dim) : []),
  ...items.map((item) => `${dim('•')} ${cyan(item)}`),
]

/** A problem that does not end the program. */
export const warn = (title, lines) => step(bold(red(title)), lines, red('✖'))

export const failure = (error) =>
  outro(`${red('✖')} ${bold(red(error.message))}`, errorLines(error))

export const columns = stdout.columns || 100
export const row = (symbol, text) => print(`${symbol}  ${text}`)
export const gap = () => print(RAIL)

/** Shows a spinner while the task runs, then removes it. */
export async function spin(text, task) {
  if (!stdout.isTTY) {
    print(`${dim('◇')}  ${text}`)
    return task()
  }
  let frame = 0
  const draw = () =>
    stdout.write(`\r\x1b[2K${cyan(FRAMES[frame++ % FRAMES.length])}  ${text}`)
  stdout.write('\x1b[?25l')
  draw()
  const timer = setInterval(draw, 80)
  try {
    return await task()
  } finally {
    clearInterval(timer)
    stdout.write('\r\x1b[2K')
    showCursor()
  }
}

/** Asks until `validate` returns no error. The suggestion can be edited or accepted with Enter. */
export async function ask(question, validate, suggestion = '') {
  const rl = createInterface({ input: stdin, output: stdout })
  const closed = new Promise((_, reject) => {
    rl.on('close', () => reject(cancelled()))
  })
  closed.catch(() => {})
  try {
    print(`${cyan('◆')}  ${bold(question)}`)
    for (let prefill = suggestion; ; prefill = '') {
      const input = rl.question(`${RAIL}  ${cyan('›')} `)
      if (prefill) rl.write(prefill)
      const answer = (await Promise.race([input, closed])).trim()
      const problem = validate(answer)
      if (!problem) {
        print(RAIL)
        return answer
      }
      print(`${RAIL}  ${red(problem)}`)
    }
  } catch (error) {
    print()
    throw error
  } finally {
    rl.close()
  }
}

/** Asks a yes or no question. Enter means yes. */
export async function confirm(question) {
  const answer = await ask(`${question} ${dim('(Y/n)')}`, (text) =>
    /^(y|yes|n|no)?$/i.test(text) ? null : 'Enter y or n',
  )
  return !/^n/i.test(answer)
}
