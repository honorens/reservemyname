import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const CLI = fileURLToPath(new URL('../bin/cli.js', import.meta.url))
const home = mkdtempSync(join(tmpdir(), 'rmn-test-'))
after(() => rmSync(home, { recursive: true, force: true }))

/** A local registry that runs the real npm client through the web approval flow. */
async function startRegistry({ taken = false, twoFactor = true, approve = true, publishError, staged = false } = {}) {
  const state = { published: null, polls: 0, puts: 0, reads: 0 }
  const server = http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers })
      res.end(JSON.stringify(body))
    }
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)

    if (req.url === '/-/whoami') {
      return req.headers.authorization === 'Bearer secret'
        ? send(200, { username: 'walter' })
        : send(401, {})
    }
    if (req.url === '/-/v1/done') {
      state.polls++
      if (state.polls === 1) return send(202, {}, { 'retry-after': '1' })
      return approve ? send(200, { token: 'one-time' }) : send(403, { error: 'Request denied' })
    }
    if (req.method === 'PUT') {
      state.puts++
      if (publishError) return send(403, { error: publishError })
      if (twoFactor && req.headers['npm-otp'] !== 'one-time') {
        const urls = { authUrl: `${state.url}auth/cli/1`, doneUrl: `${state.url}-/v1/done` }
        return send(401, urls, { 'www-authenticate': 'OTP' })
      }
      state.published = JSON.parse(Buffer.concat(chunks))
      return send(staged ? 202 : 201, { ok: true })
    }
    if (state.published) {
      // Like npm: a new name first shows only a temporary version.
      const released = !staged || state.reads++ > 0
      return send(200, { versions: { '0.0.0-stage': {}, ...(released && { '0.0.0': {} }) } })
    }
    if (req.url === '/-/v1/login') {
      return send(200, { loginUrl: `${state.url}login/cli/1`, doneUrl: `${state.url}-/v1/done` })
    }
    if (taken) {
      return send(200, {
        'dist-tags': { latest: '1.2.3' },
        versions: { '1.2.3': {} },
        description: 'Say my name',
      })
    }
    send(404, { error: 'Not found' })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  state.url = `http://127.0.0.1:${server.address().port}/`
  state.close = () => {
    server.closeAllConnections()
    server.close()
  }
  return state
}

async function run(t, args, options = {}) {
  const registry = await startRegistry(options)
  t.after(registry.close)
  const temp = mkdtempSync(join(home, 'tmp-'))
  const userconfig = join(temp, 'npmrc')
  const token = options.loggedIn === false ? '' : `${registry.url.slice(5)}:_authToken=secret\n`
  writeFileSync(userconfig, token)

  const env = { ...process.env }
  // `npm test` passes its own settings on to child processes.
  for (const key of Object.keys(env)) if (/^npm_/i.test(key)) delete env[key]
  Object.assign(env, {
    RESERVEMYNAME_REGISTRY: registry.url,
    npm_config_userconfig: userconfig,
    npm_config_cache: join(home, 'cache'),
    TMPDIR: temp,
    TEMP: temp,
  })
  const child = spawn(process.execPath, [CLI, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk))
  child.stderr.on('data', (chunk) => (output += chunk))
  const code = await new Promise((resolve) => child.on('close', resolve))
  const leftovers = readdirSync(temp).filter((file) => file.startsWith('reservemyname-'))
  assert.deepEqual(leftovers, [], 'temporary package is removed')
  return { code, output, registry }
}

function tarFiles(published) {
  const [attachment] = Object.values(published._attachments)
  const tar = gunzipSync(Buffer.from(attachment.data, 'base64'))
  const files = {}
  const text = (start, length) => tar.toString('utf8', start, start + length).replace(/\0.*$/s, '')
  for (let offset = 0; text(offset, 100); ) {
    const size = parseInt(text(offset + 124, 12), 8)
    files[text(offset, 100)] = tar.toString('utf8', offset + 512, offset + 512 + size)
    offset += 512 + Math.ceil(size / 512) * 512
  }
  return files
}

test('publishes the placeholder after browser approval', async (t) => {
  const { code, output, registry } = await run(t, ['heisenberg'])
  assert.equal(code, 0, output)
  assert.match(output, /Logged in as walter/)
  assert.ok(output.includes(`${registry.url}auth/cli/1`), 'shows the approval link')
  assert.match(output, /heisenberg is reserved\n.*package\/heisenberg\/v\/0\.0\.0/)
  assert.equal(registry.puts, 2)

  const files = tarFiles(registry.published)
  assert.deepEqual(Object.keys(files).sort(), [
    'package/README.md',
    'package/package.json',
    'package/tutorial.svg',
  ])
  assert.deepEqual(JSON.parse(files['package/package.json']), {
    name: 'heisenberg',
    version: '0.0.0',
    description: 'Name reserved by `npx reservemyname`',
    license: 'MIT',
    repository: { type: 'git', url: 'git+https://github.com/honorens/reservemyname.git' },
    files: ['README.md', 'tutorial.svg'],
    publishConfig: { access: 'public' },
    keywords: ['reservemyname'],
  })
  assert.equal(
    files['package/README.md'],
    `<p align="center">
  <img src="https://cdn.jsdelivr.net/npm/heisenberg@0.0.0/tutorial.svg" alt="Reserve My Name" width="700">
</p>
`,
  )
  assert.match(output, /npmjs\.com\/package\/heisenberg\/access/)
})

test('waits until npm releases a staged package', async (t) => {
  const { code, output, registry } = await run(t, ['heisenberg'], { twoFactor: false, staged: true })
  assert.equal(code, 0, output)
  assert.equal(registry.reads, 2)
  assert.match(output, /heisenberg is reserved/)
})

test('publishes directly when npm needs no approval', async (t) => {
  const { code, output, registry } = await run(t, ['@walter/heisenberg'], { twoFactor: false })
  assert.equal(code, 0, output)
  assert.equal(registry.published.name, '@walter/heisenberg')
})

test('reports a declined approval', async (t) => {
  const { code, output, registry } = await run(t, ['heisenberg'], { approve: false })
  assert.equal(code, 1)
  assert.match(output, /not approved[\s\S]*Request denied/)
  assert.equal(registry.published, null)
})

test('reports a publish error from npm', async (t) => {
  const { code, output } = await run(t, ['heisenberg'], { publishError: 'Policy says no' })
  assert.equal(code, 1)
  assert.match(output, /heisenberg was not reserved\n\s+Policy says no\n\n$/)
})

test('explains when npm finds the name too similar', async (t) => {
  const publishError =
    "Package name too similar to existing packages resend,esm; try renaming your package to '@me/resmn' and publishing with 'npm publish --access=public' instead"
  const { code, output } = await run(t, ['resmn'], { publishError })
  assert.equal(code, 1)
  assert.match(output, /✖ resmn is too similar to existing packages\n {3}• resend\n {3}• esm\n\n$/)
})

test('stops when the name is taken', async (t) => {
  const { code, output, registry } = await run(t, ['heisenberg'], { taken: true })
  assert.equal(code, 1)
  assert.match(output, /already taken[\s\S]*v1\.2\.3 - Say my name/)
  assert.equal(registry.puts, 0)
})

test('stops when not logged in', async (t) => {
  const { code, output, registry } = await run(t, ['heisenberg'], { loggedIn: false })
  assert.equal(code, 1)
  assert.match(output, /not logged in[\s\S]*npm login/)
  assert.equal(registry.puts, 0)
})

test('rejects bad arguments', async (t) => {
  for (const args of [['Bad Name'], ['two', 'names'], ['--nope'], []]) {
    const { code } = await run(t, args)
    assert.equal(code, 1, args.join(' '))
  }
})
