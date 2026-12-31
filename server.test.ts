// bun test: the upload limit keys on PROXY_IP_HEADER, so a visitor can't reset it by forging the other header
import { expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

// 31 uploads from one visitor who writes a fresh `forged` header each time; returns the last status
async function lastUpload(env: Record<string, string>, forged: string, fixed: Record<string, string>) {
  const port = 20000 + Math.floor(Math.random() * 20000)
  const origin = `http://127.0.0.1:${port}`
  const server = Bun.spawn(['bun', 'server.ts'], {
    cwd: import.meta.dir,
    env: { ...process.env, PUBLIC_URL: '', PORT: String(port), DATA_DIR: mkdtempSync(join(tmpdir(), 'poidh-')), UPSTREAM: 'http://127.0.0.1:9', ...env },
    stdout: 'ignore',
    stderr: 'inherit',
  })
  try {
    // up to 60 s: the shared CI runner once needed more than 10 to start it
    for (let i = 0; i < 1200 && server.exitCode === null; i++) {
      if (await fetch(`${origin}/.well-known/farcaster.json`).then(() => true, () => false)) break
      await Bun.sleep(50)
    }
    let status = 0
    for (let i = 0; i < 31; i++) {
      const headers = { origin, 'content-type': 'image/png', [forged]: `10.0.0.${i}`, ...fixed }
      status = (await fetch(`${origin}/upload`, { method: 'POST', headers, body: PNG })).status
    }
    return status
  } finally {
    server.kill()
  }
}

test('by default a forged X-Real-IP does not reset the limit', async () => {
  expect(await lastUpload({ PROXY_IP_HEADER: '' }, 'x-real-ip', { 'x-forwarded-for': '1.2.3.4' })).toBe(429)
}, 90_000)

test('with PROXY_IP_HEADER=X-Real-IP a forged X-Forwarded-For does not reset the limit', async () => {
  expect(await lastUpload({ PROXY_IP_HEADER: 'X-Real-IP' }, 'x-forwarded-for', { 'x-real-ip': '1.2.3.4' })).toBe(429)
}, 90_000)
