import seed from '../shared/workshop.json'
import type { Activity, Config, Decision, Room, Stage, State } from '../shared/model'
import { validateSurvey } from '../shared/survey'
import { check, integer, Problem, randomKey, record, string } from './util'

export type Data = Pick<State, 'room' | 'page' | 'config' | 'activities' | 'current' | 'timer' | 'decisions'>
export type Row = { data: string; version: number; revision: number; snapshot: string | null }
export const conflict = '활동 상태가 달라졌습니다. 새로 확인해 주세요.'

export function activity(data: Data, id: unknown = data.current) {
  const found = data.activities.find((a) => a.id === id)
  check(found, '활동을 찾을 수 없습니다.', 404)
  return found
}

const labels: Record<string, string> = {
  slides: '설문 공유',
  note: '한 줄 의견',
  board: '개인 회고',
  report: '모둠 제안',
  words: '비전 낱말',
  sentence: '목표 문장',
  priority: '핵심 낱말 투표',
  compare: '일정안 비교',
  dates: '학사일정',
  sports: '다랑한마당',
  arts: '다랑예술제',
  trip: '체험학습',
  awards: '교내 대회',
  decision: '결과 정리',
}

function stageTime(data: Data) {
  const stage = data.config.stages.find((s) => s.id === activity(data).stage)!
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  return (minutes(stage.end) - minutes(stage.start)) * 60000
}

export function createData(room: Room): Data {
  const tuesday = room.mode === 'tuesday'
  const stages: Stage[] = tuesday
    ? seed.optionalDay.agenda.map(([start, end, title], i) => ({
        id: 'consult' + (i + 1),
        start,
        end,
        title,
        question: title,
        tools: ['consult'],
      }))
    : structuredClone(seed.stages)
  const config: Config = {
    title: seed.title,
    school: seed.school,
    timezone: seed.timezone,
    date: tuesday ? seed.optionalDay.date : seed.date,
    groups: seed.groups,
    stages,
    survey: tuesday ? [] : validateSurvey(seed.survey),
    currentVision: tuesday ? '' : seed.currentVision,
    calendarProposals: tuesday ? [] : structuredClone(seed.calendarProposals),
    cases: '',
  }
  const activities: Activity[] = []
  for (const stage of stages) {
    for (const tool of stage.tools) {
      const kind = tool === 'group' ? (stage.id === 'vision' ? 'sentence' : 'report') : tool
      const id = tuesday ? stage.id : kind
      const base: Activity = {
        id,
        stage: stage.id,
        title: labels[id] ?? stage.title,
        kind: kind as Activity['kind'],
        question: stage.question,
        options: [],
        max: 1,
        held: false,
        started: false,
        phase: 'waiting',
      }
      if (kind !== 'poll') {
        activities.push(base)
        continue
      }
      for (const poll of seed.polls.filter((p) => p.stage === stage.id)) {
        const options =
          poll.source === 'calendarProposals'
            ? config.calendarProposals.map((p) => p.name)
            : [...poll.options]
        activities.push({
          ...base,
          id: poll.id,
          title: labels[poll.id] || poll.title,
          question: poll.title,
          options,
          max: poll.max,
          source: poll.source,
        })
      }
    }
  }
  const data = {
    room,
    config,
    activities,
    current: activities[0].id,
    timer: { end: null, remaining: 0 },
    decisions: [],
  }
  data.timer.remaining = stageTime(data)
  return data
}

function date(raw: string) {
  check(
    /^\d{4}-\d{2}-\d{2}$/.test(raw) &&
      !Number.isNaN(Date.parse(raw)) &&
      new Date(raw).toISOString().slice(0, 10) === raw,
    '연도를 포함한 날짜(YYYY-MM-DD)로 입력해 주세요.',
  )
  return raw
}

function period(raw: unknown, holidays: boolean) {
  const value = string(raw, 160, !holidays)
  if (value)
    for (const token of value.split(',')) {
      const [from, to, ...rest] = token.split('~').map((d) => date(d.trim()))
      check(!rest.length && (holidays ? !to : to && to >= from), '방학 기간과 재량휴업일을 확인해 주세요.')
    }
  return value
}

export function applyConfig(data: Data, patch: unknown) {
  record(patch)
  const config = data.config
  if ('groups' in patch) config.groups = integer(patch.groups, 1, 30)
  if ('currentVision' in patch) config.currentVision = string(patch.currentVision, 800, false)
  if ('cases' in patch) config.cases = string(patch.cases, 800, false)
  if ('survey' in patch) {
    try {
      config.survey = validateSurvey(patch.survey)
    } catch (e) {
      throw new Problem(400, e instanceof Error ? e.message : '설문 집계를 확인해 주세요.')
    }
  }
  if ('calendarProposals' in patch) {
    check(Array.isArray(patch.calendarProposals) && patch.calendarProposals.length <= 10)
    config.calendarProposals = patch.calendarProposals.map((p) => {
      record(p)
      return {
        name: string(p.name, 60),
        vacation: period(p.vacation, false),
        holidays: period(p.holidays, true),
        days: integer(p.days, 1, 365),
        pros: string(p.pros, 240),
        cautions: string(p.cautions, 240),
      }
    })
    const names = config.calendarProposals.map((p) => p.name)
    check(new Set(names).size === names.length, '일정안 이름이 중복됩니다.')
    for (const a of data.activities.filter((a) => a.source === 'calendarProposals')) {
      check(!a.started, '이미 시작한 학사일정 안건은 변경할 수 없습니다.', 409)
      a.options = names
    }
  }
  if ('stages' in patch) {
    const list = patch.stages
    check(Array.isArray(list) && list.length === config.stages.length)
    config.stages.forEach((s, i) => {
      const item: unknown = list[i]
      record(item)
      check(item.id === s.id)
      s.question = string(item.question, 240)
      s.title = string(item.title, 80)
      if (s.sentence && item.sentence !== undefined) {
        s.sentence = string(item.sentence, 240)
        check(s.sentence.split('___').length === 3, '문장 틀에는 빈칸(___)이 두 개 필요합니다.')
      }
      for (const a of data.activities.filter((a) => a.stage === s.id && a.kind !== 'poll')) {
        a.question = s.question
        if (a.kind === 'consult') a.title = s.title
      }
    })
  }
}

export function decision(raw: unknown, data: Data): Decision {
  record(raw)
  check(typeof raw.activity === 'string' && activity(data, raw.activity))
  const status = string(raw.status, 20) as Decision['status']
  check(['미정리', '초안 반영', '추가 협의', '여건 검토', '보류'].includes(status))
  const due = string(raw.due, 10, false)
  return {
    activity: raw.activity,
    status,
    reason: string(raw.reason, 400, false),
    minority: string(raw.minority, 400, false),
    department: string(raw.department, 80, false),
    due: due ? date(due) : '',
    published: raw.published === true,
  }
}

function timer(data: Data, req: Record<string, unknown>) {
  const t = data.timer
  const seconds = req.seconds === undefined ? null : integer(req.seconds, 1, 86400)
  const now = Date.now()
  switch (req.op) {
    case 'reset':
      t.end = null
      t.remaining = seconds === null ? stageTime(data) : seconds * 1000
      break
    case 'start':
      t.remaining = seconds === null ? (t.end ? Math.max(0, t.end - now) : t.remaining) : seconds * 1000
      t.end = now + t.remaining
      break
    case 'pause':
      if (t.end) t.remaining = Math.max(0, t.end - now)
      t.end = null
      break
    case 'extend': {
      const ms = (seconds ?? 60) * 1000
      if (t.end) t.end = Math.max(t.end, now) + ms
      else t.remaining += ms
      break
    }
    default:
      throw new Problem(400, '시간 설정을 확인해 주세요.')
  }
}

export function change(data: Data, req: Record<string, unknown>) {
  const a = activity(data)
  if (['move', 'phase', 'config'].includes(String(req.action))) data.page = 0
  switch (req.action) {
    case 'timer':
      timer(data, req)
      break
    case 'config':
      applyConfig(data, req.patch)
      break
    case 'admission':
      check(typeof req.enabled === 'boolean')
      data.room.admission = req.enabled
      break
    case 'move': {
      const target = activity(data, req.target)
      check(target !== a && !target.held, '다른 활동을 선택하거나 보류를 풀어 주세요.')
      if (a.phase === 'open') {
        check(req.close === true, '먼저 현재 활동을 마감해 주세요.', 409)
        a.phase = 'closed'
      }
      data.current = target.id
      if (a.stage !== target.stage) data.timer = { end: null, remaining: stageTime(data) }
      break
    }
    case 'phase': {
      const next = req.phase
      if (next === 'open') {
        check(a.phase === 'waiting' && !a.started && !a.held, '지금은 입력을 열 수 없습니다.', 409)
        check(
          a.kind !== 'poll' || a.options.length >= 2 || a.source === 'calendarProposals',
          '보기 두 개 이상을 선택해 주세요.',
        )
        if (!data.timer.end && !data.activities.some((other) => other.stage === a.stage && other.started))
          timer(data, { op: 'start' })
        a.started = true
      } else if (next === 'closed') check(a.phase === 'open', conflict, 409)
      else if (next === 'published') check(a.phase === 'closed', conflict, 409)
      else throw new Problem(400, '잘못된 진행 상태입니다.')
      a.phase = next
      break
    }
    case 'poll': {
      const poll = activity(data, req.target)
      check(poll.kind === 'poll' && !poll.started, '개시 후 안건은 변경할 수 없습니다.', 409)
      if (req.question !== undefined) poll.question = string(req.question, 240)
      if (req.options !== undefined) {
        check(Array.isArray(req.options) && req.options.length <= 20)
        const options = req.options.map((v) => string(v, 80))
        check(options.length === new Set(options).size, '보기를 중복해서 입력할 수 없습니다.')
        if (poll.source === 'calendarProposals')
          check(
            JSON.stringify(options) === JSON.stringify(poll.options),
            '학사일정 안건은 일정안에서 수정해 주세요.',
          )
        else if (poll.source !== 'selectedWords') check(options.length >= 2, '보기가 두 개 이상 필요합니다.')
        poll.options = options
      }
      if (req.max !== undefined) poll.max = integer(req.max, 1, 3)
      if (req.held !== undefined) {
        check(typeof req.held === 'boolean')
        poll.held = req.held
      }
      break
    }
    case 'order': {
      const ids = req.ids
      const isCalendar = (x: Activity) => x.kind === 'poll' && x.stage === 'calendar'
      const polls = data.activities.filter(isCalendar)
      check(Array.isArray(ids) && ids.length === polls.length && new Set(ids).size === ids.length)
      let i = 0
      data.activities = data.activities.map((x) => {
        if (!isCalendar(x)) return x
        const target = activity(data, ids[i++])
        check(isCalendar(target))
        return target
      })
      break
    }
    case 'revote': {
      const poll = activity(data, req.target)
      check(
        poll.kind === 'poll' && ['closed', 'published'].includes(poll.phase),
        '마감한 안건만 재투표할 수 있습니다.',
        409,
      )
      check(data.activities.length < 60, '더 이상 안건을 추가할 수 없습니다.')
      data.activities.splice(data.activities.indexOf(poll) + 1, 0, {
        ...poll,
        id: 'revote-' + randomKey(),
        title: poll.title.replace(/ · 재투표$/, '') + ' · 재투표',
        started: false,
        held: false,
        phase: 'waiting',
      })
      break
    }
    case 'decision': {
      const d = decision(req.decision, data)
      data.decisions = [...data.decisions.filter((prev) => prev.activity !== d.activity), d]
      break
    }
    default:
      throw new Problem(400, '지원하지 않는 작업입니다.')
  }
}
