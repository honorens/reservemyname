import { readFileSync } from 'node:fs'

const asset = (file) => readFileSync(new URL(`../assets/${file}`, import.meta.url), 'utf8')

const LOOP = 21 // seconds
const CLEAR = 17.6 // second of the loop when the form is emptied, while the page is hidden
const MAX_NAME = 40 // characters, longer names are cut in the artwork
const COMMAND = 'npx -y reservemyname '

const seconds = (value) => `${+value.toFixed(3)}s`
const round = (value) => +value.toFixed(1)
const shorten = (text) => (text.length > MAX_NAME ? `${text.slice(0, MAX_NAME - 1)}…` : text)

/** Draws text as outlines and remembers which glyphs the image needs. */
function createLettering() {
  const fonts = JSON.parse(asset('glyphs.json'))
  const used = new Map()

  const width = (font, size, text) =>
    [...text].reduce((sum, character) => sum + fonts[font][character][0], 0) * (size / 1000)

  function draw(font, size, x, y, text, { maxWidth = Infinity, className = 'text', type } = {}) {
    const fit = Math.min(size, (size * maxWidth) / width(font, size, text))
    let offset = 0
    const letters = [...text].map((character, index) => {
      const [advance, path] = fonts[font][character]
      const left = offset
      offset += advance
      if (!path) return ''
      const id = `${font}-${character.codePointAt(0).toString(16)}`
      used.set(id, path)
      const typed = type
        ? ` class="value" style="--at:${seconds(type.at + (index * type.duration) / text.length)};animation-name:${type.name}"`
        : ''
      return `<use href="#${id}"${left ? ` x="${left}"` : ''}${typed}/>`
    })
    return `<g class="${className}" transform="translate(${round(x)} ${round(y)}) scale(${fit / 1000})">${letters.join('')}</g>`
  }

  const defs = () =>
    [...used].map(([id, path]) => `    <path id="${id}" d="${path}"/>`).join('\n')

  return { draw, width, defs }
}

/** The terminal line. Sizes are for a 72px font, scaled down when the name is long. */
function drawTerminal(name, { draw }) {
  const cell = 43.2
  const start = 2 * cell
  const nameStart = start + COMMAND.length * cell
  const end = nameStart + name.length * cell
  const scale = Math.min(1, (30 * cell) / end)
  const cover = (className, x) =>
    `<rect class="cover ${className}" x="${round(x)}" y="-70" width="${round(end - x)}" height="100"/>`

  const svg = `  <g class="terminal" aria-hidden="true">
    <rect class="bar" x="32" y="930" width="1770" height="170" rx="36"/>
    <g transform="translate(86 ${round(1013 + 26 * scale)}) scale(${+scale.toFixed(4)})">
      ${draw('mono', 72, 0, 0, '$', { className: 'prompt' })}
      ${draw('mono', 72, start, 0, COMMAND, { className: 'cmd' })}
      ${draw('mono', 72, nameStart, 0, name, { className: 'name' })}
      ${cover('cover-name', nameStart)}
      ${cover('cover-all', start)}
      <g class="caret-intro"><g class="caret-idle"><rect class="caret" x="${round(end + 5)}" y="-58" width="22" height="72" rx="3"/></g></g>
    </g>
    <g class="badge">
      <rect x="1440" y="966" width="326" height="98" rx="49"/>
      <path fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" d="M1474 1017l14 14 27-31"/>
      ${draw('mono', 43.2, 1532, 1031, 'reserved', { className: 'done' })}
    </g>
  </g>`
  const values = {
    cmdEnd: round(end),
    cmdWidth: round(end - start),
    cmdLength: COMMAND.length + name.length,
    nameWidth: round(end - nameStart),
    nameLength: name.length,
  }
  return { svg, values }
}

const GITHUB_MARK =
  'M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z'

/** npm's Trusted Publisher form, filled in by a moving pointer. */
function drawBrowser(name, repository, { draw, width }) {
  const LEFT = 70
  const FULL = 1630
  const HEIGHT = 70
  const keyframes = []
  const clicks = []

  const label = (y, text, hint = '', x = LEFT) =>
    draw('bold', 38, x, y, text) +
    (hint && draw('sans', 33, x + width('bold', 38, text) + 22, y, hint, { className: 'hint' }))
  const box = (x, y, w, className = 'field') =>
    `<rect class="${className}" x="${x}" y="${y}" width="${w}" height="${HEIGHT}" rx="8"/>`

  /** Outlines a field from one second of the loop to another. */
  function focus(id, x, y, w, from, to) {
    keyframes.push(
      `    @keyframes focus-${id} { 0%, @${from}, @${to}, 100% { opacity: 0; } @${from + 0.05}, @${to - 0.05} { opacity: 1; } }`,
    )
    return `<rect class="focus" style="animation-name:focus-${id}" x="${x}" y="${y}" width="${w}" height="${HEIGHT}" rx="8"/>`
  }
  /** Makes keyframes that show (or hide) something from its delay `at` until CLEAR. */
  function until(id, at, during = 1) {
    keyframes.push(
      `    @keyframes ${id} { 0% { opacity: ${1 - during}; } .01%, @${(CLEAR - at).toFixed(2)} { opacity: ${during}; } @${(CLEAR - at + 0.01).toFixed(2)}, 100% { opacity: ${1 - during}; } }`,
    )
    return id
  }
  const appear = (id, at) => `class="value" style="--at:${at}s;animation-name:${until(id, at)}"`
  const typed = (id, x, y, w, text, at, duration) =>
    draw('sans', 38, x + 22, y + 47, text, {
      maxWidth: w - 44,
      type: { at, duration, name: until(id, at) },
    })
  const click = (x, y, at) => clicks.push({ x, y, at })

  click(1000, 279, 1.1)
  click(340, 555, 2.6)
  click(1000, 555, 4.5)
  click(500, 693, 6.6)
  click(88, 972, 8.3)
  click(260, 1108, 9.5)

  // The pointer rests on each target from the click until it has to leave for the next one.
  const leave = [2, 4, 6.1, 7.7, 8.9, 11]
  const place = ({ x, y }) => `transform: translate(${x}px, ${y}px);`
  keyframes.push(
    '    @keyframes pointer {',
    '      0% { transform: translate(1400px, 700px); opacity: 0; }',
    '      @0.3 { transform: translate(1400px, 700px); opacity: 1; animation-timing-function: ease-in-out; }',
    ...clicks.map(
      (target, index) =>
        `      @${(target.at - 0.1).toFixed(1)}, @${leave[index]} { ${place(target)} opacity: 1; animation-timing-function: ease-in-out; }`,
    ),
    `      @11.4, 100% { ${place(clicks.at(-1))} opacity: 0; }`,
    '    }',
  )

  const svg = `  <g class="window" aria-hidden="true"><g class="window-idle"><g transform="translate(32 1150)">
    <rect class="page" width="1770" height="1190" rx="36"/>
    <path class="chrome" d="M0 96V36A36 36 0 0 1 36 0H1734A36 36 0 0 1 1770 36V96Z"/>
    <circle cx="52" cy="48" r="13" fill="#ff5f57"/><circle cx="94" cy="48" r="13" fill="#febc2e"/><circle cx="136" cy="48" r="13" fill="#28c840"/>
    <rect class="url" x="190" y="18" width="1510" height="60" rx="30"/>
    ${draw('mono', 32, 222, 59, `npmjs.com/package/${name}/access`, { maxWidth: 1446 })}

    ${draw('bold', 48, LEFT, 166, 'Trusted Publisher')}

    ${label(230, 'Publisher*')}
    ${box(LEFT, 246, FULL)}
    ${draw('sans', 38, LEFT + 22, 293, 'Select a publisher', { className: 'muted empty' }).replace('<g ', `<g style="--at:1.4s;animation-name:${until('unselected', 1.4, 0)}" `)}
    <g ${appear('selected', 1.4)}><path class="text" transform="translate(${LEFT + 20} 260) scale(2.6)" d="${GITHUB_MARK}"/>${draw('sans', 38, LEFT + 80, 293, 'GitHub Actions')}</g>
    <path fill="none" stroke="#a0a0a0" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" d="M1650 276l11 11 11-11"/>
    ${focus('publisher', LEFT, 246, FULL, 1.1, 2)}

    ${label(368, 'Label', 'optional, leave empty')}
    ${box(LEFT, 384, FULL)}

    ${label(506, 'Organization or user*')}
    ${box(LEFT, 522, 540)}
    ${typed('owner', LEFT, 522, 540, 'your-github-user', 2.8, 1)}
    ${focus('owner', LEFT, 522, 540, 2.6, 4)}
    <path stroke="#e6e6e6" stroke-width="4" stroke-linecap="round" d="M632 578l16-42"/>
    ${label(506, 'Repository*', 'your GitHub repository', 670)}
    ${box(670, 522, 1030)}
    ${typed('repository', 670, 522, 1030, repository, 4.7, Math.min(1.1, repository.length * 0.08))}
    ${focus('repository', 670, 522, 1030, 4.5, 6.1)}

    ${label(644, 'Workflow filename*', 'must exist in .github/workflows/')}
    ${box(LEFT, 660, 900)}
    ${typed('workflow', LEFT, 660, 900, 'publish.yml', 6.8, 0.7)}
    ${focus('workflow', LEFT, 660, 900, 6.6, 7.7)}

    ${label(782, 'Environment name', 'optional, leave empty')}
    ${box(LEFT, 798, FULL)}

    ${label(930, 'Allowed actions')}
    <rect class="field" x="${LEFT}" y="954" width="36" height="36" rx="6"/>
    <g ${appear('allowed', 8.3)}><rect x="${LEFT}" y="954" width="36" height="36" rx="6" fill="#4ade80"/><path fill="none" stroke="#111" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" d="M78 973l8 8 14-17"/></g>
    ${draw('sans', 38, 124, 985, 'Allow')}${draw('mono', 34, 224, 985, 'npm publish')}
    <rect class="field" x="${LEFT}" y="1008" width="36" height="36" rx="6"/>
    ${draw('sans', 38, 124, 1039, 'Allow')}${draw('mono', 34, 224, 1039, 'npm dist-tag')}

    ${box(LEFT, 1076, 360)}
    ${draw('sans', 38, 104, 1123, 'Set up connection')}
    ${focus('submit', LEFT, 1076, 360, 9.5, 11)}
    <g ${appear('ready', 9.9)}><rect x="460" y="1076" width="430" height="70" rx="35" fill="#1f8a4c"/><path fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" d="M490 1113l11 11 20-24"/>${draw('sans', 38, 540, 1123, 'Ready to publish')}</g>

${clicks.map(({ x, y, at }) => `    <circle class="click" style="--at:${at}s" cx="${x}" cy="${y}" r="42"/>`).join('\n')}
    <g class="pointer"><path d="M0 0V46L11 36L19 54L28 50L20 33H35Z"/></g>
  </g></g></g>`
  return { svg, keyframes: keyframes.join('\n') }
}

/** Returns an animated SVG that shows how to reserve this name and set up publishing. */
export function renderTutorial(fullName) {
  const name = shorten(fullName)
  const lettering = createLettering()
  const terminal = drawTerminal(name, lettering)
  const browser = drawBrowser(name, shorten(fullName.split('/').pop()), lettering)
  const values = {
    ...terminal.values,
    name: fullName,
    loop: LOOP,
    formKeyframes: browser.keyframes,
    terminal: terminal.svg,
    browser: browser.svg,
    glyphs: lettering.defs(),
  }
  return asset('tutorial.template.svg')
    .replace(/\{\{(\w+)\}\}/g, (_, key) => values[key])
    // "@14.5" in keyframes is second 14.5 of the loop.
    .replace(/@(\d+(?:\.\d+)?)(?=[ ,])/g, (_, time) => `${+((time / LOOP) * 100).toFixed(3)}%`)
}
