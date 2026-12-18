export interface Env {
  DB: D1Database
  ADMIN_PASSWORD: string
  TRUSTED_ORIGIN?: string
  ASSETS: Fetcher
}

export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

export function check(ok: unknown, message = '입력 내용을 확인해 주세요.', status = 400): asserts ok {
  if (!ok) throw new Problem(status, message)
}

export function string(value: unknown, max: number, required = true): string {
  check(typeof value === 'string' || (!required && value == null))
  const result = String(value ?? '')
    .normalize('NFC')
    .trim()
  check(!/[\0\x01-\x08\x0b\x0c\x0e-\x1f]/.test(result) && (!required || result))
  check([...result].length <= max, max + '자 이내로 입력해 주세요.')
  return result
}

export function integer(value: unknown, min: number, max: number): number {
  check(typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max)
  return value
}

export function record(value: unknown): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value))
}

export function randomKey() {
  return crypto.randomUUID().replaceAll('-', '')
}

export async function digest(...parts: string[]) {
  const data = new TextEncoder().encode(JSON.stringify(parts))
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

// Compare fixed-width hashes. Neither the login secret nor any raw session cookie is stored in D1.
export async function matches(left: string, right: string) {
  const [a, b] = await Promise.all([digest(left), digest(right)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export function cookie(req: Request, name: string) {
  const prefix = name + '='
  return (
    req.headers
      .get('Cookie')
      ?.split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(prefix))
      ?.slice(prefix.length) ?? ''
  )
}

export const lifetime = 12 * 3600

export function setCookie(req: Request, name: string, value: string) {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : ''
  return (
    name +
    '=' +
    value +
    '; Max-Age=' +
    (value ? lifetime : 0) +
    '; Path=/api; HttpOnly; SameSite=Strict' +
    secure
  )
}

export function json(payload: unknown, status = 200, set?: string) {
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  })
  if (set) headers.set('Set-Cookie', set)
  return Response.json(payload, { headers, status })
}

export async function throttle(db: D1Database, key: string, limit: number) {
  const minute = Math.floor(Date.now() / 60000)
  const result = await db
    .prepare(
      `
    INSERT INTO limits (key, minute, hits) VALUES (?, ?, 1)
    ON CONFLICT(key) DO UPDATE SET minute=excluded.minute,
      hits=CASE WHEN limits.minute=excluded.minute THEN limits.hits+1 ELSE 1 END
    RETURNING hits`,
    )
    .bind(key, minute)
    .first<{ hits: number }>()
  check(result && result.hits <= limit, '요청이 많습니다. 잠시 후 다시 시도해 주세요.', 429)
  if (Math.random() < 0.02)
    await db
      .prepare('DELETE FROM limits WHERE minute < ?')
      .bind(minute - 2)
      .run()
}
