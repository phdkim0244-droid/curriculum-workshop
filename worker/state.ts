import type { Note, Role, State } from '../shared/model'
import { activity, type Data, type Row } from './room'
import { check, digest } from './util'

type StoredNote = {
  id: string
  activity: string
  team: number
  owner: string
  slot: number
  review: Note['status']
  content: string
}
type Snapshot = Pick<State, 'participants' | 'counts' | 'groupCounts' | 'notes' | 'results'>

export type Viewer = { role: Role; token: string; seed: string; team: number; current: string }

// The response is assembled from one D1 snapshot. Even a host never gets the
// ballots. D1 computes per-option totals only for explicitly published polls.
export async function state(db: D1Database, code: string, viewer: Viewer): Promise<State> {
  const { role, token, seed, team, current } = viewer
  const host = role === 'host'
  const join = role === 'join'
  const owner = join ? await digest('ballot', code, current, seed) : ''
  const [meta, people, recorders, allNotes, voters, totals, mine] = await db.batch([
    db.prepare('SELECT data, version, revision, snapshot FROM rooms WHERE code=?').bind(code),
    // Participation persists after authentication expires, including in late exports.
    db.prepare("SELECT count(*) AS n FROM sessions WHERE role='participant' AND room=?").bind(code),
    db.prepare('SELECT team, holder FROM recorders WHERE room=?').bind(code),
    db
      .prepare(
        'SELECT id,activity,team,owner,slot,review,content FROM notes WHERE room=? ORDER BY changed, rowid',
      )
      .bind(code),
    db
      .prepare('SELECT activity,team,count(*) AS n FROM ballots WHERE room=? GROUP BY activity,team')
      .bind(code),
    db
      .prepare(
        `SELECT b.activity, c.value AS label, count(*) AS n
      FROM ballots b JOIN json_each(b.choices) c
      WHERE b.room=? AND b.activity IN (
        SELECT json_extract(a.value,'$.id')
        FROM rooms r JOIN json_each(r.data,'$.activities') a
        WHERE r.code=? AND json_extract(a.value,'$.phase')='published'
      ) GROUP BY b.activity,c.value`,
      )
      .bind(code, code),
    db
      .prepare('SELECT choices FROM ballots WHERE room=? AND activity=? AND voter=?')
      .bind(code, current, owner),
  ])
  const row = meta.results[0] as Row
  check(row, '회차를 찾을 수 없습니다.', 404)
  const data = JSON.parse(row.data) as Data
  const { version, revision } = row
  const now = Date.now()
  if (row.snapshot) {
    check(host, '복원한 회차는 진행자만 볼 수 있습니다.', 403)
    const archive = JSON.parse(row.snapshot) as Snapshot
    return { ...data, ...archive, now, version, revision, recorderGroups: [] }
  }
  // The pointer can change between session verification and this batch.
  if (join && current !== data.current) return state(db, code, { ...viewer, current: data.current })
  const participants = (people.results[0] as { n: number }).n
  const counts: State['counts'] = {}
  const results: State['results'] = {}
  const own = new Map<string, string>()
  const activities = new Map(data.activities.map((a) => [a.id, a]))
  const groupCounts = Array<number>(data.config.groups).fill(0)
  const notes: Note[] = []
  const out: State = { ...data, now, version, revision, participants, counts, results, notes, groupCounts }
  const teams = recorders.results as { team: number; holder: string | null }[]
  if (host) out.recorderGroups = teams.map((x) => x.team)
  else out.decisions = data.decisions.filter((x) => x.published)
  if (join) {
    out.group = team
    out.recorder = teams.some((x) => x.team === team && x.holder === token)
    if (mine.results[0])
      out.ballot = { choices: JSON.parse((mine.results[0] as { choices: string }).choices) }
    await Promise.all(
      data.activities.map(async (a) => own.set(a.id, await digest('response', code, a.id, seed))),
    )
  }

  for (const id of activities.keys()) counts[id] = 0
  for (const v of voters.results as { activity: string; team: number; n: number }[]) {
    counts[v.activity] += v.n
    if (v.activity === data.current) groupCounts[v.team - 1] += v.n
  }
  for (const a of data.activities) {
    if (a.phase === 'published' && a.kind === 'poll' && a.options.length >= 2) {
      results[a.id] = { voters: counts[a.id], counts: a.options.map(() => 0) }
    }
  }
  for (const item of totals.results as { activity: string; label: string; n: number }[]) {
    const i = activities.get(item.activity)?.options.indexOf(item.label) ?? -1
    if (i >= 0 && results[item.activity]) results[item.activity].counts[i] = item.n
  }

  for (const row of allNotes.results as StoredNote[]) {
    const a = activities.get(row.activity)!
    const attached = a.kind === 'poll' && a.options.length >= 2
    if (!attached) {
      counts[a.id]++
      if (a.id === data.current) groupCounts[row.team - 1]++
    }
    const isMine = join && (row.owner === own.get(a.id) || (out.recorder && row.owner === 'team-' + team))
    const approved = row.review === 'approved'
    const shared = approved && (a.kind === 'board' ? join && team === row.team : a.phase === 'published')
    if (!isMine && !(host && (!attached || a.phase === 'published')) && !shared) continue
    const note: Note = {
      id: row.id,
      activity: a.id,
      group: row.team,
      slot: row.slot,
      status: row.review,
      ...JSON.parse(row.content),
    }
    if (isMine) {
      note.mine = true
      if (attached && out.ballot && current === a.id) {
        if (note.category === '기타') out.ballot.other = note.fields[0]
        else out.ballot.minority = note.fields[0]
      }
    }
    notes.push(note)
  }

  // Keep material out of the projection until its stage is on the board.
  if (!host) {
    const active = activity(data)
    const shown = (stage: string) =>
      active.stage === stage || data.activities.some((a) => a.stage === stage && a.phase === 'published')
    if (!shown('survey')) out.config.survey = []
    if (!shown('research')) out.config.cases = ''
    if (!shown('vision')) out.config.currentVision = ''
    if (!shown('calendar')) out.config.calendarProposals = []
  }
  return out
}
