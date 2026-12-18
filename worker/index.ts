import type { Mode, Role, Room } from '../shared/model'
import { createData, type Data, type Row, conflict } from './room'
import { claim, control, submit } from './writes'
import { state } from './state'
import { archive, restore } from './backup'
import {
  check,
  cookie,
  digest,
  type Env,
  integer,
  json,
  lifetime,
  matches,
  Problem,
  randomKey,
  record,
  setCookie,
  string,
  throttle,
} from './util'

const names = (role: Role, code: string) => (role === 'host' ? 'host' : role + '_' + code)
const denied = '접속 권한을 확인해 주세요.'
const format = /^[A-Z0-9]{6}$/

function hash(env: Env, role: Role, raw: string) {
  return digest(role, raw, role === 'host' ? env.ADMIN_PASSWORD : '')
}

function session(db: D1Database, token: string, role: Role, code?: string, team?: number) {
  return db
    .prepare('INSERT INTO sessions (token,room,role,team,expires) VALUES(?,?,?,?,?)')
    .bind(
      token,
      code ?? null,
      role === 'join' ? 'participant' : role,
      team ?? null,
      Date.now() + lifetime * 1000,
    )
}

async function authorize(req: Request, env: Env, role: Role, code: string) {
  const raw = cookie(req, names(role, code))
  check(raw, denied, 401)
  const token = await hash(env, role, raw)
  const row = await env.DB.prepare(
    'SELECT team FROM sessions WHERE token=? AND room IS ? AND role=? AND expires>?',
  )
    .bind(token, role === 'host' ? null : code, role === 'join' ? 'participant' : role, Date.now())
    .first<{ team: number | null }>()
  check(row, '세션이 만료됐습니다. 다시 접속해 주세요.', 401)
  // Distinct derivations keep the credential hash in sessions from being
  // usable to reconstruct a participant’s ballot key in a database copy.
  const seed = role === 'join' ? await digest('voter-seed', raw) : ''
  return { role, token, seed, team: row.team ?? 0 }
}

function randomCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => letters[n % letters.length]).join('')
}

async function newRoom(db: D1Database, body: Record<string, unknown>, fromBackup: boolean) {
  const code = fromBackup || !body.code ? randomCode() : string(body.code, 6).toUpperCase()
  check(format.test(code), '방 코드는 영문과 숫자로 6자입니다.')
  const name = string(body.name, 80)
  let data: Data
  let snapshot: string | null = null
  if (fromBackup) {
    const restored = restore(body.backup, code, name)
    data = restored.data
    snapshot = restored.snapshot
  } else {
    const mode = string(body.mode, 16) as Mode
    check(['practice', 'live', 'tuesday'].includes(mode))
    data = createData({ code, name, mode, readOnly: false, admission: true })
  }
  const result = await db
    .prepare('INSERT INTO rooms(code,created,data,snapshot) VALUES(?,?,?,?) ON CONFLICT DO NOTHING')
    .bind(code, Date.now(), JSON.stringify(data), snapshot)
    .run()
  check(result.meta.changes, '이미 사용 중인 방 코드입니다. 다시 입력해 주세요.', 409)
  return json(data.room)
}

async function join(req: Request, env: Env, data: Data, version: number, group: unknown) {
  const room = data.room
  const db = env.DB
  const team = integer(group, 1, data.config.groups)
  const name = names('join', room.code)
  if (cookie(req, name)) {
    const existing = await db
      .prepare(`SELECT team FROM sessions WHERE token=? AND room=? AND expires>? AND role='participant'`)
      .bind(await hash(env, 'join', cookie(req, name)), room.code, Date.now())
      .first<{ team: number }>()
    if (existing) {
      check(existing.team === team, '이미 다른 모둠에 참여 중입니다.', 409)
      return json({ ok: true })
    }
  }
  check(!room.readOnly && room.admission, '지금은 입장할 수 없습니다.', 403)
  const raw = randomKey()
  const token = await hash(env, 'join', raw)
  const [result] = await db.batch([
    db
      .prepare(
        `INSERT INTO sessions (token,room,role,team,expires)
        SELECT ?,code,'participant',?,? FROM rooms WHERE code=? AND version=?`,
      )
      .bind(token, team, Date.now() + lifetime * 1000, room.code, version),
    db.prepare('UPDATE rooms SET revision=revision+1 WHERE code=? AND version=?').bind(room.code, version),
  ])
  check(result.meta.changes, conflict, 409)
  return json({ ok: true }, 200, setCookie(req, name, raw))
}

async function api(req: Request, env: Env, url: URL) {
  const db = env.DB
  const path = url.pathname.slice('/api/'.length)
  const post = req.method === 'POST'
  check(post || req.method === 'GET', '지원하지 않는 요청입니다.', 405)
  const origin = req.headers.get('Origin')
  // A local reverse proxy may rewrite the Worker request host. Allow only
  // the exact HTTPS origin that the operator explicitly configured.
  const proxy = origin?.startsWith('https://') && origin === env.TRUSTED_ORIGIN && url.protocol === 'http:'
  check(origin === url.origin || proxy || (!post && !origin), denied, 403)
  check(req.headers.get('Sec-Fetch-Site') !== 'cross-site', denied, 403)
  let body: Record<string, unknown> = {}
  if (post) {
    check(
      req.headers.get('Content-Type')?.split(';')[0] === 'application/json',
      'JSON 형식이 필요합니다.',
      415,
    )
    const limit = path === 'restore' ? 2000000 : 450000
    check(Number(req.headers.get('Content-Length')) <= limit, '요청이 너무 큽니다.', 413)
    const bytes = await req.arrayBuffer()
    check(bytes.byteLength <= limit, '요청이 너무 큽니다.', 413)
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes))
    record(value)
    body = value
  }
  const ip = req.headers.get('CF-Connecting-IP') ?? 'local'
  if (path === 'login' && post) {
    await throttle(db, await digest('login', ip), 15)
    check(env.ADMIN_PASSWORD?.length >= 8, '진행자 비밀번호를 서버에서 먼저 설정해 주세요.', 503)
    check(
      typeof body.password === 'string' && (await matches(body.password, env.ADMIN_PASSWORD)),
      '비밀번호를 확인해 주세요.',
      401,
    )
    const raw = randomKey()
    const old = await hash(env, 'host', cookie(req, 'host'))
    await db.batch([
      db
        .prepare("DELETE FROM sessions WHERE token=? OR (expires<=? AND role!='participant')")
        .bind(old, Date.now()),
      session(db, await hash(env, 'host', raw), 'host'),
    ])
    return json({ ok: true }, 200, setCookie(req, 'host', raw))
  }
  if (path === 'logout' && post) {
    await db
      .prepare('DELETE FROM sessions WHERE token=?')
      .bind(await hash(env, 'host', cookie(req, 'host')))
      .run()
    return json({ ok: true }, 200, setCookie(req, 'host', ''))
  }
  if (path === 'rooms' || path === 'restore') {
    const { token } = await authorize(req, env, 'host', '')
    if (post) {
      await throttle(db, token, 450)
      return newRoom(db, body, path === 'restore')
    }
    check(path === 'rooms', '요청 방법을 확인해 주세요.', 405)
    const rows = await db
      .prepare("SELECT json_extract(data,'$.room') AS room FROM rooms ORDER BY created DESC")
      .all<{ room: string }>()
    return json({ rooms: rows.results.map((x) => JSON.parse(x.room) as Room) })
  }

  const [code, ...segments] = path.split('/')
  const route = segments.join('/')
  check(format.test(code), '올바른 방 코드를 입력해 주세요.', 404)
  if ((!post && route === 'info') || (post && route === 'join')) {
    await throttle(db, await digest(route, ip), 240)
  }
  const role =
    route === 'state'
      ? url.searchParams.get('role')
      : route === 'recorder' || route === 'submit'
        ? 'join'
        : 'host'
  check(role === 'join' || role === 'screen' || role === 'host', denied, 403)
  const publicPath = route === 'info' || route === 'join'
  const viewer = publicPath ? null : await authorize(req, env, role, code)
  if (!post && viewer && (route === 'state' || route === 'backup')) {
    const meta = await db
      .prepare("SELECT revision,json_extract(data,'$.current') AS current FROM rooms WHERE code=?")
      .bind(code)
      .first<{ revision: number; current: string }>()
    check(meta, '회차를 찾을 수 없습니다.', 404)
    if (route === 'state' && url.searchParams.get('revision') === String(meta.revision))
      return json({ now: Date.now(), revision: meta.revision })
    const result = await state(db, code, { ...viewer, current: meta.current })
    return json(route === 'backup' ? archive(result) : result)
  }

  const row = await db.prepare('SELECT data,version,revision FROM rooms WHERE code=?').bind(code).first<Row>()
  check(row, '방 코드를 확인해 주세요.', 404)
  const data = JSON.parse(row.data) as Data
  if (route === 'info' && !post) return json({ room: data.room, groups: data.config.groups })
  check(post, '지원하지 않는 요청입니다.', 405)
  if (route === 'join') return join(req, env, data, row.version, body.group)
  check(viewer, denied, 403)
  const { token, team } = viewer
  if (route === 'recorder') {
    await throttle(db, await digest('recorder', token), 10)
    return claim(db, data, token, team, body)
  }
  if (route === 'submit') {
    await throttle(db, token, 120)
    return submit(db, data, row, viewer, body)
  }
  check(viewer.role === 'host', denied, 403)
  await throttle(db, token, 450)
  if (route === 'control') return control(db, data, row, body)
  if (route === 'screen' || route === 'screen/end') {
    const name = names('screen', code)
    const clear = db.prepare("DELETE FROM sessions WHERE role='screen' AND room=?").bind(code)
    if (route === 'screen/end') {
      await clear.run()
      return json({ ok: true }, 200, setCookie(req, name, ''))
    }
    check(!data.room.readOnly, '읽기 전용 회차입니다.', 403)
    const raw = randomKey()
    await db.batch([clear, session(db, await hash(env, 'screen', raw), 'screen', code)])
    return json({ ok: true }, 200, setCookie(req, name, raw))
  }
  if (route === 'delete') {
    check(data.room.name === body.name, '회차명을 정확하게 입력해 주세요.')
    const result = await db
      .prepare('DELETE FROM rooms WHERE code=? AND version=? AND revision=?')
      .bind(code, row.version, row.revision)
      .run()
    check(result.meta.changes, conflict, 409)
    return json({ ok: true })
  }
  throw new Problem(404, '지원하지 않는 요청입니다.')
}

export default {
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
    try {
      return await api(req, env, url)
    } catch (error) {
      // Never log request bodies, addresses, cookies, or D1 parameters.
      if (error instanceof Problem) return json({ error: error.message }, error.status)
      if (error instanceof SyntaxError) return json({ error: 'JSON 형식을 확인해 주세요.' }, 400)
      return json({ error: '저장소에 연결할 수 없습니다. 다시 시도해 주세요.' }, 500)
    }
  },
}
