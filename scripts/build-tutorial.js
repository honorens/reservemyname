import { writeFileSync } from 'node:fs'
import { renderTutorial } from '../lib/tutorial.js'

writeFileSync(new URL('../tutorial.svg', import.meta.url), renderTutorial('heisenberg'))
