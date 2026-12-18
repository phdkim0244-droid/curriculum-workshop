import type { Activity, Mode, Note, State } from '../shared/model'
import { activity, applyConfig, createData, decision, type Data } from './room'
import { check, integer, record, string } from './util'

const format = 'gangjin-2027/v1'
const invalid = '이 워크숍의 올바른 JSON 백업을 선택해 주세요.'

// Copy only exportable fields from the host projection. No room code, credential,
// per-person votes, request IDs or owner hashes leave the server.
export function archive(state: State) {
  const {
    room,
    config,
    activities,
    current,
    timer,
    decisions,
    participants,
    counts,
    groupCounts,
    notes,
    results,
  } = state
  const remaining = timer.end ? Math.max(0, timer.end - state.now) : timer.remaining
  return {
    format,
    name: room.name,
    mode: room.mode,
    config,
    activities,
    current,
    timer: { end: null, remaining },
    decisions,
    participants,
    counts,
    groupCounts,
    notes,
    results,
  }
}

function readActivity(raw: unknown, data: Data) {
  record(raw)
  const id = string(raw.id, 40)
  const original = /^revote-[0-9a-f]{32}$/.test(id)
    ? data.activities.find((a) => a.kind === 'poll' && a.stage === raw.stage && a.source === raw.source)
    : data.activities.find((a) => a.id === id)
  check(original && original.stage === raw.stage && original.kind === raw.kind, invalid)
  const { phase, started, held } = raw
  check(phase === 'waiting' || phase === 'open' || phase === 'closed' || phase === 'published', invalid)
  check(typeof held === 'boolean' && started === (phase !== 'waiting'), invalid)
  check(Array.isArray(raw.options) && raw.options.length <= 20, invalid)
  const options = raw.options.map((o) => string(o, 80))
  check(options.length === new Set(options).size, invalid)
  if (started && original.kind === 'poll' && original.source !== 'calendarProposals')
    check(options.length >= 2, invalid)
  const result: Activity = {
    ...original,
    id,
    phase,
    started,
    held,
    options,
    max: integer(raw.max, 1, 3),
    title: string(raw.title, 100),
    question: string(raw.question, 240),
  }
  return result
}

function readNote(raw: unknown, data: Data) {
  record(raw)
  check(typeof raw.activity === 'string' && activity(data, raw.activity), invalid)
  const { status } = raw
  check(status === 'approved' || status === 'hidden' || status === 'pending', invalid)
  check(Array.isArray(raw.fields) && raw.fields.length > 0 && raw.fields.length <= 4, invalid)
  const note: Note = {
    id: string(raw.id, 64),
    activity: raw.activity,
    status,
    fields: raw.fields.map((v) => string(v, 240)),
    category: string(raw.category, 40, false),
    slot: integer(raw.slot, 0, 2),
    group: integer(raw.group, 1, data.config.groups),
  }
  return note
}

// Restore an inert snapshot. Reconstruct all structures from allowed fields so
// an edited backup cannot inject credentials, executable settings or live rows.
export function restore(raw: unknown, code: string, name: string) {
  record(raw)
  check(raw.format === format, invalid)
  const mode = string(raw.mode, 16) as Mode
  check(['practice', 'live', 'tuesday'].includes(mode), invalid)
  const data = createData({ code, name, mode, readOnly: true, admission: false })
  record(raw.config)
  check(raw.config.date === data.config.date && Array.isArray(raw.config.stages), invalid)
  applyConfig(data, raw.config)
  check(Array.isArray(raw.activities) && raw.activities.length <= 60, invalid)
  const activities = raw.activities.map((a) => readActivity(a, data))
  const ids = new Set(activities.map((a) => a.id))
  check(ids.size === activities.length && data.activities.every((a) => ids.has(a.id)), invalid)
  data.activities = activities
  data.current = string(raw.current, 40)
  activity(data)
  record(raw.timer)
  data.timer = { end: null, remaining: integer(raw.timer.remaining, 0, Number.MAX_SAFE_INTEGER) }
  check(Array.isArray(raw.decisions), invalid)
  data.decisions = raw.decisions.map((d) => decision(d, data))

  const participants = integer(raw.participants, 0, Number.MAX_SAFE_INTEGER)
  check(
    Array.isArray(raw.notes) &&
      Array.isArray(raw.groupCounts) &&
      raw.groupCounts.length === data.config.groups,
    invalid,
  )
  const notes = raw.notes.map((n) => readNote(n, data))
  const groupCounts = raw.groupCounts.map((n) => integer(n, 0, Number.MAX_SAFE_INTEGER))
  record(raw.counts)
  record(raw.results)
  const counts: State['counts'] = {}
  const results: State['results'] = {}
  for (const a of activities) {
    const total = integer(raw.counts[a.id], 0, Number.MAX_SAFE_INTEGER)
    counts[a.id] = total
    if (a.kind === 'poll' && a.options.length >= 2 && a.phase === 'published') {
      const result = raw.results[a.id]
      record(result)
      check(
        result.voters === total && Array.isArray(result.counts) && result.counts.length === a.options.length,
        invalid,
      )
      const numbers = result.counts.map((n) => integer(n, 0, total))
      const sum = numbers.reduce((x, y) => x + y, 0)
      check(sum >= total && sum <= total * a.max, invalid)
      results[a.id] = { voters: total, counts: numbers }
    }
  }
  const snapshot = JSON.stringify({ participants, counts, groupCounts, notes, results })
  return { data, snapshot }
}
