import { mkdtemp, writeFile } from 'node:fs/promises'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderTutorial } from './tutorial.js'

export const VERSION = '0.0.0'

// npm loads relative images from the GitHub repository, not from the package.
// The CDN serves the file that was published with this very package.
const readme = (name) => `<p align="center">
  <img src="https://cdn.jsdelivr.net/npm/${name}@${VERSION}/tutorial.svg" alt="Reserve My Name" width="700">
</p>
`

export const manifest = (name) => ({
  name,
  version: VERSION,
  description: 'Name reserved by `npx reservemyname`',
  license: 'MIT',
  repository: { type: 'git', url: 'git+https://github.com/honorens/reservemyname.git' },
  files: ['README.md', 'tutorial.svg'],
  publishConfig: { access: 'public' },
  keywords: ['reservemyname'],
})

/** Writes the placeholder package to a temporary folder. */
export async function createPlaceholder(name) {
  const dir = await mkdtemp(join(tmpdir(), 'reservemyname-'))
  const remove = () => rmSync(dir, { recursive: true, force: true })
  try {
    await writeFile(join(dir, 'package.json'), JSON.stringify(manifest(name), null, 2) + '\n')
    await writeFile(join(dir, 'README.md'), readme(name))
    await writeFile(join(dir, 'tutorial.svg'), renderTutorial(name))
  } catch (error) {
    remove()
    throw error
  }
  return { dir, remove }
}
