// Boot a throw-away local D1 instance. Never point restart or cleanup at a user server.
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

async function availablePort() {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  await new Promise((done) => server.close(done))
  return port
}

export async function isolatedWorker() {
  const port = await availablePort()
  const password = randomUUID()
  const base = 'http://127.0.0.1:' + port
  // Do not rebuild or delete files that a separate dev server may be serving.
  mkdirSync('dist', { recursive: true })
  mkdirSync('.wrangler', { recursive: true })
  const dir = mkdtempSync(resolve('.wrangler', 'api-test-'))
  const vars = resolve(dir, '.env')
  writeFileSync(vars, 'ADMIN_PASSWORD=' + password + '\n', { mode: 0o600 })
  const wrangler = resolve('node_modules/wrangler/bin/wrangler.js')
  const env = {
    ...process.env,
    CI: '1',
    WRANGLER_SEND_METRICS: 'false',
    XDG_CONFIG_HOME: dir,
    WRANGLER_LOG: 'error',
  }
  const flags = ['--local', '--persist-to', dir]
  let child

  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const done = once(child, 'exit')
    child.kill('SIGINT')
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000)
    await done
    clearTimeout(timer)
  }

  async function restart() {
    await stop()
    child = spawn(
      process.execPath,
      [
        wrangler,
        'dev',
        ...flags,
        '--ip',
        '127.0.0.1',
        '--port',
        String(port),
        '--inspector-port',
        String(await availablePort()),
        '--env-file',
        vars,
      ],
      { env, stdio: ['ignore', 'ignore', 'inherit'] },
    )
    for (let attempt = 0; attempt < 150; attempt++) {
      if (child.exitCode !== null) break
      await delay(200)
      try {
        const res = await fetch(base + '/api/rooms', { signal: AbortSignal.timeout(1000) })
        await res.body?.cancel()
        if (res.status === 401 || res.status === 403) return
      } catch {
        /* Worker is still booting */
      }
    }
    throw new Error('Wrangler 로컬 서버 시작 실패. npm run build 및 D1 설정을 확인하세요.')
  }

  async function dispose() {
    await stop()
    rmSync(dir, { force: true, recursive: true })
  }

  try {
    execFileSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'workshop', ...flags], {
      env,
      stdio: ['ignore', 'ignore', 'inherit'],
    })
    await restart()
    return { base, password, restart, dispose }
  } catch (error) {
    await dispose()
    throw error
  }
}
