import type { Activity, Note } from '../shared/model'
import type { Viewer } from './state'
import { activity, change, conflict, type Data, type Row } from './room'
import { check, digest, integer, json, Problem, randomKey, string } from './util'

type RequestBody = Record<string, unknown>

function payload(a: Activity, body: RequestBody, data: Data) {
  const limits: Record<string, number[]> = {
    note: [160],
    board: [80, 120],
    report: [120, 160, 160],
    words: [12],
    sentence: [60, 120],
    consult: [200, 200, 200, 200],
    poll: [160],
  }
  const fields = body.fields
  const format = limits[a.kind]
  check(format && Array.isArray(fields) && fields.length === format.length)
  const category = a.kind === 'board' ? string(body.category, 40) : ''
  if (category)
    check(
      data.config.stages.find((x) => x.id === a.stage)?.categories?.includes(category),
      '회고 영역을 선택해 주세요.',
    )
  if (a.kind === 'words' && typeof fields[0] === 'string') fields[0] = fields[0].replace(/\s+/gu, ' ')
  return { fields: format.map((max, i) => string(fields[i], max)), category }
}

function validateVote(a: Activity, body: RequestBody) {
  const choices = body.choices
  check(
    Array.isArray(choices) &&
      choices.length >= 1 &&
      choices.length <= a.max &&
      choices.length === new Set(choices).size &&
      choices.every((c) => a.options.includes(c)),
    '선택할 수 있는 보기와 개수를 확인해 주세요.',
  )
  const needsOther = choices.includes('기타') && !a.source
  const other = string(body.other, 80, needsOther)
  check(!other || needsOther, '기타를 선택해 주세요.')
  return { choices, other, minority: string(body.minority, 160, false) }
}

export function checkState(data: Data, row: Row, req: RequestBody) {
  check(!data.room.readOnly, '복원한 회차는 읽기 전용입니다.', 403)
  check(req.activity === data.current && req.version === row.version, conflict, 409)
}

// The first statement acquires a write only if this exact activity is still open,
// the session still holds its role, and the request ID has never been accepted.
// The rest of this D1 transaction can write only with the new server-only nonce.
export async function submit(
  db: D1Database,
  data: Data,
  row: Row,
  viewer: Omit<Viewer, 'current'>,
  body: RequestBody,
) {
  const { token, seed, team } = viewer
  checkState(data, row, body)
  const a = activity(data)
  check(a.phase === 'open', '이미 마감됐거나 시작 전입니다.', 409)
  const code = data.room.code
  const slot = integer(body.slot ?? 0, 0, a.kind === 'board' ? 2 : 0)
  const id = string(body.requestId, 100)
  const nonce = randomKey()
  const sender = await digest('response', code, a.id, seed)
  const recorder = a.kind === 'report' || a.kind === 'sentence'
  const owner = recorder ? 'team-' + team : sender
  const steps = [
    db
      .prepare(
        `INSERT INTO requests (room,activity,sender,id,nonce)
      SELECT code,?,?,?,? FROM rooms
      WHERE code=? AND version=? AND json_extract(data,'$.current')=?
        AND EXISTS (SELECT 1 FROM sessions WHERE room=? AND token=? AND team=? AND expires>?)
        AND (? = 0 OR EXISTS (SELECT 1 FROM recorders WHERE room=? AND team=? AND holder=?))
      ON CONFLICT DO NOTHING`,
      )
      .bind(
        a.id,
        sender,
        id,
        nonce,
        code,
        row.version,
        a.id,
        code,
        token,
        team,
        Date.now(),
        Number(recorder),
        code,
        team,
        token,
      ),
  ]
  const gate = 'EXISTS (SELECT 1 FROM requests WHERE nonce=?)'
  function putNote(position: number, value: Pick<Note, 'fields' | 'category'>) {
    steps.push(
      db
        .prepare(
          `INSERT INTO notes(id,room,activity,team,owner,slot,review,content,changed)
      SELECT ?,?,?,?,?,?,'pending',?,? WHERE ${gate}
      ON CONFLICT(room,activity,owner,slot) DO UPDATE SET
        id=excluded.id,review='pending',content=excluded.content,changed=excluded.changed`,
        )
        .bind(randomKey(), code, a.id, team, owner, position, JSON.stringify(value), Date.now(), nonce),
    )
  }
  if (a.kind === 'poll' && a.options.length >= 2) {
    const vote = validateVote(a, body)
    const voter = await digest('ballot', code, a.id, seed)
    steps.push(
      db
        .prepare(
          `INSERT INTO ballots(room,activity,voter,team,choices)
        SELECT ?,?,?,?,? WHERE ${gate}
        ON CONFLICT(room,activity,voter) DO UPDATE SET choices=excluded.choices`,
        )
        .bind(code, a.id, voter, team, JSON.stringify(vote.choices), nonce),
    )
    // A changed vote revokes approval of any attached free text.
    steps.push(
      db
        .prepare(`DELETE FROM notes WHERE room=? AND activity=? AND owner=? AND ${gate}`)
        .bind(code, a.id, owner, nonce),
    )
    if (vote.other) putNote(0, { fields: [vote.other], category: '기타' })
    if (vote.minority) putNote(1, { fields: [vote.minority], category: '소수 의견' })
  } else {
    check(
      !body.choices || (Array.isArray(body.choices) && !body.choices.length),
      '이 활동에서는 투표할 수 없습니다.',
    )
    putNote(slot, payload(a, body, data))
  }
  steps.push(db.prepare(`UPDATE rooms SET revision=revision+1 WHERE code=? AND ${gate}`).bind(code, nonce))
  const [result] = await db.batch(steps)
  if (!result.meta.changes) {
    const seen = await db
      .prepare(
        `SELECT 1 FROM requests r JOIN rooms x ON x.code=r.room
      WHERE r.room=? AND r.activity=? AND sender=? AND id=? AND x.version=?`,
      )
      .bind(code, a.id, sender, id, row.version)
      .first()
    if (!seen && recorder) throw new Problem(403, '모둠 기록자만 제출할 수 있습니다.')
    check(seen, conflict, 409)
  }
  return json({ ok: true })
}

export async function claim(db: D1Database, data: Data, token: string, team: number, body: RequestBody) {
  check(!data.room.readOnly, '읽기 전용 회차입니다.', 403)
  const code = data.room.code
  const secret = await digest(code, String(team), string(body.code, 6))
  const [result] = await db.batch([
    db
      .prepare(
        `UPDATE recorders SET holder=? WHERE room=? AND team=? AND secret=? AND (holder IS NULL OR holder=?)`,
      )
      .bind(token, code, team, secret, token),
    db
      .prepare(
        `UPDATE rooms SET revision=revision+1 WHERE code=? AND EXISTS
       (SELECT 1 FROM recorders WHERE room=? AND team=? AND holder=? AND secret=?)`,
      )
      .bind(code, code, team, token, secret),
  ])
  check(result.meta.changes, '코드가 맞지 않거나 이미 사용한 코드입니다.', 403)
  return json({ ok: true })
}

export async function control(db: D1Database, data: Data, row: Row, body: RequestBody) {
  checkState(data, row, body)
  const code = data.room.code
  // A slide change must not invalidate an in-flight submission.
  if (body.action === 'page') {
    const page = integer(body.page, 0, 9999)
    const updated = await db
      .prepare(
        `UPDATE rooms SET data=json_set(data,'$.page',?),revision=revision+1
      WHERE code=? AND version=?`,
      )
      .bind(page, code, row.version)
      .run()
    check(updated.meta.changes, conflict, 409)
    return json({ ok: true })
  }
  if (body.action === 'moderate' || body.action === 'issue') {
    let credential: string | undefined
    let operation: D1PreparedStatement
    let exists: D1PreparedStatement
    if (body.action === 'moderate') {
      const id = string(body.id, 64)
      const status = string(body.status, 12)
      check(['approved', 'hidden', 'pending'].includes(status))
      operation = db
        .prepare(
          `UPDATE notes SET review=? WHERE id=? AND room=? AND EXISTS
        (SELECT 1 FROM rooms WHERE code=? AND version=?)`,
        )
        .bind(status, id, code, code, row.version)
      exists = db
        .prepare(
          `UPDATE rooms SET revision=revision+1 WHERE code=? AND version=?
        AND EXISTS (SELECT 1 FROM notes WHERE id=? AND room=?)`,
        )
        .bind(code, row.version, id, code)
    } else {
      const team = integer(body.group, 1, data.config.groups)
      credential = String((crypto.getRandomValues(new Uint32Array(1))[0] % 900000) + 100000)
      const hashed = await digest(code, String(team), credential)
      operation = db
        .prepare(
          `INSERT INTO recorders(room,team,secret)
        SELECT code,?,? FROM rooms WHERE code=? AND version=?
        ON CONFLICT(room,team) DO UPDATE SET secret=excluded.secret,holder=NULL`,
        )
        .bind(team, hashed, code, row.version)
      exists = db
        .prepare('UPDATE rooms SET revision=revision+1 WHERE code=? AND version=?')
        .bind(code, row.version)
    }
    const [result] = await db.batch([operation, exists])
    check(result.meta.changes, conflict, 409)
    return json({ ok: true, code: credential })
  }

  const oldGroups = data.config.groups
  change(data, body)
  const newGroups = data.config.groups
  // Version guards host edits. Only group edits must also exclude racing admissions.
  const values: (string | number)[] = [JSON.stringify(data), code, row.version]
  let guard = ''
  if (oldGroups !== newGroups) {
    guard = " AND NOT EXISTS (SELECT 1 FROM sessions WHERE room=? AND role='participant')"
    values.push(code)
  }
  const target =
    body.action === 'phase' ? activity(data) : body.action === 'poll' ? activity(data, body.target) : null
  if (target?.source === 'selectedWords' && (body.action === 'poll' || body.phase === 'open')) {
    guard += ` AND NOT EXISTS (
      SELECT value FROM json_each(?)
      EXCEPT SELECT json_extract(content,'$.fields[0]') FROM notes
        WHERE room=? AND activity='words' AND review='approved')`
    values.push(JSON.stringify(target.options), code)
  }

  const result = await db
    .prepare(
      'UPDATE rooms SET data=?,version=version+1,revision=revision+1 WHERE code=? AND version=?' + guard,
    )
    .bind(...values)
    .run()
  check(
    result.meta.changes,
    oldGroups !== newGroups
      ? '입장한 참여자가 있어 모둠 수를 바꿀 수 없습니다.'
      : target?.source === 'selectedWords'
        ? '승인한 낱말만 후보로 선택할 수 있습니다.'
        : conflict,
    409,
  )
  return json({ ok: true })
}
