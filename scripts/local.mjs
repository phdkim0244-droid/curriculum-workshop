import { spawn } from 'node:child_process'
import { resolve } from 'node:path'

// Keep the local emulator independent of login state or a writable home directory.
const dev = process.argv[2] === 'dev'
const args = dev
  ? ['dev', '--local', '--port', '3000', '--ip', '0.0.0.0', '--log-level', 'warn']
  : ['d1', 'migrations', 'apply', 'workshop', '--local']
const child = spawn(process.execPath, [resolve('node_modules/wrangler/bin/wrangler.js'), ...args], {
  env: {
    ...process.env,
    XDG_CONFIG_HOME: resolve('.wrangler'),
    WRANGLER_SEND_METRICS: 'false',
    WRANGLER_HIDE_BANNER: 'true',
  },
  stdio: 'inherit',
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
