// Real HTTP requests, a separate cookie jar per participant, and disposable workshops.
import assert from 'node:assert/strict'
import { test, after, before } from 'node:test'
import { isolatedWorker } from './api-local.mjs'
import { parseSurveyCSV, percent } from '../shared/survey.ts'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

const local = process.env.BASE_URL ? null : await isolatedWorker()
if (local) after(local.dispose)
const base = local?.base ?? new URL(process.env.BASE_URL).origin
const password = local?.password ?? process.env.ADMIN_PASSWORD
assert.ok(password, 'ADMIN_PASSWORD 환경변수가 필요합니다.')
const denied = [401, 403]
const invalid = [400, 409, 422]

function browser() {
  const jar = new Map()
  return async function request(path, data, expected = [200, 201, 204], origin = base) {
    const method = data === undefined ? 'GET' : 'POST'
    const res = await fetch(base + '/api/' + path, {
      method,
      headers: {
        Origin: origin,
        Cookie: Array.from(jar, ([k, v]) => k + '=' + v).join('; '),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    })
    for (const header of res.headers.getSetCookie()) {
      const [pair] = header.split(';')
      const split = pair.indexOf('=')
      const key = pair.slice(0, split)
      const value = pair.slice(split + 1)
      assert.match(header, /;\s*httponly/i, '세션은 HttpOnly 쿠키로 발급해야 함')
      if (value) jar.set(key, value)
      else jar.delete(key)
    }
    const raw = await res.text()
    const hint = method + ' ' + path + ' → ' + res.status
    assert.ok(expected.includes(res.status), hint + ' (예상 ' + expected.join('/') + ')')
    if (!raw) return
    assert.match(res.headers.get('content-type') || '', /json/i, hint)
    return JSON.parse(raw)
  }
}

function excludes(data, ...privateValues) {
  const body = JSON.stringify(data)
  for (const value of privateValues) {
    assert.ok(!body.includes(value), '비공개 자료가 응답에 포함됨')
  }
}

// All destructive operations target random rooms created during this run.
const host = browser()
const visitor = browser()
before(async () => {
  await host('login', { password })
})
const pointer = ({ current, version }) => ({ activity: current, version })
const activity = (s, id = s.current) => s.activities.find((a) => a.id === id)
const packet = (s, input) => ({ ...pointer(s), requestId: randomUUID(), ...input })

async function workshop(t, mode = 'practice', backup) {
  const name = '연습 검증 ' + randomUUID().slice(0, 8)
  const room = backup ? await host('restore', { name, backup }) : await host('rooms', { name, mode })
  const path = room.code + '/'
  t.after(async () => {
    await host(path + 'delete', { name: room.name })
  })
  const state = (who = host, role = who === host ? 'host' : 'join') => who(path + 'state?role=' + role)
  async function join(group = 1) {
    const who = browser()
    await who(path + 'join', { group })
    return who
  }
  const submit = (who, body, expected) => who(path + 'submit', body, expected)
  const control = async (action, data, expected) =>
    host(path + 'control', { ...pointer(await state()), action, ...data }, expected)
  const phase = (phase) => control('phase', { phase })
  async function start(id) {
    await control('move', { target: id, close: true })
    await phase('open')
    return state()
  }
  const screen = () => state(host, 'screen')
  return { room, path, join, state, screen, submit, control, phase, start }
}

test('인증, 회차 분리, 입장 제한, 발표 세션, 변경 버전, 시간표', async (t) => {
  await visitor('login', { password: randomUUID() }, denied)
  await visitor('login', { password })
  await visitor('logout', {})
  await visitor('rooms', undefined, denied)
  await host('login', { password }, denied, 'https://other.test')
  const w = await workshop(t)
  const live = await workshop(t, 'live')
  const a = await w.join()
  await a(w.path + 'join', { group: 1 })
  await a(w.path + 'join', { group: 2 }, invalid)
  const s = await w.state(a)
  assert.equal(s.room.mode, 'practice')
  assert.equal(s.group, 1)
  assert.equal((await w.state(a)).participants, 1)
  const publicInfo = await visitor(w.path + 'info')
  assert.deepEqual(Object.keys(publicInfo).sort(), ['groups', 'room'])
  assert.equal(publicInfo.groups, 7)
  const original = await live.state()
  assert.equal(original.room.mode, 'live')
  assert.equal(original.participants, 0)
  assert.deepEqual(original.notes, [])
  assert.deepEqual(original.config.survey, [])
  assert.equal(original.config.currentVision, '')
  assert.deepEqual(original.config.calendarProposals, [])
  assert.equal(original.config.groups, 7)
  assert.deepEqual(
    original.config.stages.map((x) => [x.start, x.end]),
    [
      ['15:00', '15:20'],
      ['15:20', '15:40'],
      ['15:40', '16:00'],
      ['16:00', '16:30'],
    ],
  )
  assert.equal(original.config.date, '2026-12-21')
  assert.equal(original.config.timezone, 'Asia/Seoul')
  const ping = await a(w.path + 'state?role=join&revision=' + s.revision)
  assert.equal(ping.revision, s.revision)
  assert.deepEqual(Object.keys(ping).sort(), ['now', 'revision'])
  await visitor(w.path + 'state?role=join', undefined, denied)
  await a('rooms', undefined, denied)
  await a('restore', { name: '권한 없음', backup: {} }, denied)
  await a(w.path + 'state?role=host', undefined, denied)
  await a(w.path + 'state?role=screen', undefined, denied)
  await a(w.path + 'screen', {}, denied)
  await a(w.path + 'backup', undefined, denied)
  await a(w.path + 'delete', { name: w.room.name }, denied)
  await a(w.path + 'control', { ...pointer(s), action: 'admission', enabled: false }, denied)
  await a(live.path + 'state?role=join', undefined, denied)
  await host(w.path + 'screen', {})
  assert.equal((await w.screen()).current, s.current)
  await host(live.path + 'state?role=screen', undefined, denied)
  await host(w.path + 'screen/end', {})
  await host(w.path + 'state?role=screen', undefined, denied)
  await w.control('admission', { enabled: false })
  await visitor(w.path + 'join', { group: 1 }, [...denied, ...invalid])
  assert.equal((await w.state(a)).room.admission, false)
  await w.control('admission', { enabled: true })
  await visitor(w.path + 'join', { group: 8 }, invalid)
  await host(w.path + 'delete', { name: '다른 회차명' }, invalid)

  const open = await w.start('note')
  await w.submit(a, packet(open, { activity: 'board', fields: ['이전 도구'] }), invalid)
  await w.submit(a, packet(open, { fields: ['가'.repeat(161)] }), invalid)
  const changed = await a(w.path + 'state?role=join&revision=' + s.revision)
  assert.equal(changed.current, 'note')
  assert.ok(changed.revision > s.revision)
  await w.submit(a, packet(s, { fields: ['이전 화면'] }), invalid)
  await host(w.path + 'control', { ...pointer(s), action: 'phase', phase: 'closed' }, invalid)
  await w.submit(a, packet(open, { fields: ['연습 의견'] }))
  await w.control('timer', { op: 'pause' })
  const paused = (await w.state()).timer
  assert.equal(paused.end, null)
  await w.control('timer', { op: 'extend', seconds: 60 })
  assert.equal((await w.state()).timer.remaining, paused.remaining + 60000)
  await w.control('timer', { op: 'start', seconds: 1 })
  const timed = await w.state()
  assert.ok(timed.timer.end > timed.now)
  await delay(1100)
  const elapsed = await w.state(a)
  assert.ok(elapsed.now >= elapsed.timer.end)
  assert.equal(activity(elapsed).phase, 'open')
  assert.deepEqual((await live.state()).notes, [])
})

test('설문 CSV 비율, 행별 오류와 전체 교체의 원자성', async (t) => {
  const w = await workshop(t)
  const csv = [
    '문항,집단,보기,선택인원,유효응답수,응답유형',
    '만족도,학생,만족,8,10,단일',
    '만족도,학생,보통,2,10,단일',
    '만족도,학부모,만족,0,0,단일',
    '활동,교직원,가,8,10,복수',
    '활동,교직원,나,7,10,복수',
  ].join('\r\n')
  const survey = parseSurveyCSV(csv)
  assert.deepEqual(
    survey.map((r) => percent(r.count, r.total)),
    ['80.0%', '20.0%', '', '80.0%', '70.0%'],
  )
  const save = (survey, expected) => w.control('config', { patch: { survey } }, expected)
  await save(survey)
  for (const patch of [{ count: 3 }, { option: '만족' }, { count: -1 }, { count: 11 }, { total: 9 }]) {
    const bad = structuredClone(survey)
    Object.assign(bad[1], patch)
    const rows = bad.map((r) => [r.question, r.group, r.option, r.count, r.total, r.type].join(','))
    assert.throws(() => parseSurveyCSV(csv.split('\r\n')[0] + '\n' + rows.join('\n')), /3행/)
    const failure = await save(bad, invalid)
    assert.match(failure.error, /3행/)
    assert.deepEqual((await w.state()).config.survey, survey)
  }
})

test('개인 회고 동시 재요청, 승인·숨김·복원, 모둠 기록자 교체와 권한', async (t) => {
  const w = await workshop(t)
  const [a, b, c] = await Promise.all([w.join(), w.join(), w.join(2)])
  await host(w.path + 'screen', {})
  const s = await w.start('board')
  const idea = '<b>스스로 질문 만들기</b>'
  const proposal = { category: '이어가기', fields: [idea, '탐구 문제를 구체화함'] }
  const record = packet(s, proposal)
  for (const change of [
    { slot: 3 },
    { category: '없는 영역' },
    { fields: ['가'.repeat(81), '근거'] },
    { fields: ['제안', '나'.repeat(121)] },
    { fields: ['제안', ''] },
  ])
    await w.submit(a, packet(s, { ...proposal, ...change }), invalid)
  await Promise.all(Array.from({ length: 4 }, () => w.submit(a, record)))
  const pending = await w.state()
  assert.equal(pending.notes.length, 1)
  assert.equal(pending.counts.board, 1)
  const note = pending.notes[0]
  assert.equal(note.status, 'pending')
  assert.deepEqual(note.fields, proposal.fields)
  assert.equal((await w.state(a)).notes[0].mine, true)
  excludes(await w.state(b), idea)
  excludes(await w.screen(), idea)
  const moderate = (status) => w.control('moderate', { id: note.id, status })
  await moderate('approved')
  assert.ok((await w.state(b)).notes.some((n) => n.fields[0] === idea))
  excludes(await w.state(c), idea)
  await moderate('hidden')
  excludes(await w.state(b), idea)
  excludes(await w.screen(), idea)
  await moderate('approved')
  assert.ok((await w.state(b)).notes.some((n) => n.fields[0] === idea))
  for (const slot of [1, 2]) {
    await w.submit(a, packet(s, { ...proposal, slot, fields: ['제안 ' + slot, '수업 성찰'] }))
  }
  assert.equal((await w.state(a)).notes.length, 3)
  assert.equal((await w.state(b)).notes.length, 1)
  await w.submit(a, packet(s, { ...proposal, fields: ['바뀐 제안', '수업 성찰'] }))
  assert.equal((await w.state(a)).notes.length, 3)
  excludes(await w.state(b), idea, '바뀐 제안')
  const replacementNote = (await w.state()).notes.find((n) => n.slot === 0)
  assert.equal(replacementNote.status, 'pending')
  await w.control('moderate', { id: replacementNote.id, status: 'approved' })
  await w.control('issue', { group: 2 })
  const issued = await w.control('issue', { group: 1 })
  await c(w.path + 'recorder', { code: issued.code }, [...denied, ...invalid])
  await a(w.path + 'recorder', { code: issued.code })
  assert.equal((await w.state(a)).recorder, true)
  const replacement = await w.control('issue', { group: 1 })
  assert.equal((await w.state(a)).recorder, false)
  await b(w.path + 'recorder', { code: issued.code }, [...denied, ...invalid])
  await b(w.path + 'recorder', { code: replacement.code })
  const open = await w.start('report')
  assert.ok((await w.state(b)).notes.some((n) => n.fields[0] === '바뀐 제안'))
  const report = { fields: ['토의 강화', '말할 기회 증가', '주 1회 실천'] }
  for (const who of [a, c]) {
    await w.submit(who, packet(open, { ...report, group: 1 }), denied)
  }
  await w.submit(b, packet(open, report))
  await w.submit(b, packet(open, { fields: [...report.fields.slice(0, 2), '주 2회 실천'] }))
  const reports = (await w.state()).notes.filter((n) => n.activity === 'report')
  assert.equal(reports.length, 1)
  assert.equal(reports[0].group, 1)
  assert.equal(reports[0].fields[2], '주 2회 실천')
  await w.phase('closed')
  await w.submit(b, packet(open, report), invalid)
  await w.control('move', { target: 'board' })
  await w.control('phase', { phase: 'open' }, invalid)
})

test('낱말 NFC·공백 표준화, 수정, 목표 문장과 공개 전 비밀 복수투표', async (t) => {
  const w = await workshop(t)
  const [a, b, c, d] = await Promise.all([w.join(), w.join(), w.join(2), w.join(2)])
  await host(w.path + 'screen', {})
  const open = await w.start('words')
  const word = (who, label, expected) => w.submit(who, packet(open, { fields: [label] }), expected)
  await word(a, '가'.repeat(13), invalid)
  await word(a, '   ', invalid)
  await word(a, ' 배려 ')
  await word(b, '배려'.normalize('NFD'))
  await word(c, '배려심')
  await word(d, '함께   성장')
  const count = async (label) => (await w.state()).notes.filter((n) => n.fields[0] === label).length
  assert.equal(await count('배려'), 2)
  assert.equal(await count('배려심'), 1)
  assert.equal(await count('함께 성장'), 1)
  await word(a, '존중')
  assert.equal(await count('배려'), 1)
  assert.equal(await count('존중'), 1)
  const options = ['배려', '배려심', '존중', '함께 성장']
  const choose = (expected) => w.control('poll', { target: 'priority', options }, expected)
  await choose(invalid)
  for (const n of (await w.state()).notes) await w.control('moderate', { id: n.id, status: 'approved' })
  await w.phase('closed')
  await w.phase('published')
  await choose()
  const { code } = await w.control('issue', { group: 1 })
  await a(w.path + 'recorder', { code })
  const sentence = await w.start('sentence')
  const fields = ['스스로 질문', '탐구하는 시간']
  await w.submit(b, packet(sentence, { fields }), denied)
  await w.submit(a, packet(sentence, { fields }))
  assert.equal((await w.state()).counts.sentence, 1)
  const vote = await w.start('priority')
  for (const choices of [[], ['배려', '배려'], ['다른 낱말'], options]) {
    await w.submit(a, packet(vote, { choices }), invalid)
  }
  await w.submit(a, packet(vote, { choices: options.slice(0, 2) }))
  await w.submit(b, packet(vote, { choices: options.slice(1, 3) }))
  await w.phase('closed')
  for (const state of [await w.state(), await w.screen(), await w.state(c)]) {
    assert.equal(state.counts.priority, 2)
    assert.equal(state.results.priority, undefined)
    assert.equal(state.ballot, undefined)
  }
  await w.phase('published')
  const result = (await w.screen()).results.priority
  assert.equal(result.voters, 2)
  assert.deepEqual(result.counts, [1, 2, 1, 0])
  assert.deepEqual(
    result.counts.map((n) => percent(n, result.voters)),
    ['50.0%', '100.0%', '50.0%', '0.0%'],
  )
})

const proposal = {
  name: '1안',
  vacation: '2027-07-23 ~ 2027-08-20',
  holidays: '2027-05-06',
  days: 190,
  pros: '연휴 활용',
  cautions: '돌봄 필요',
}

test('학사일정 후보 미비 시 의견만, 안건 편집·보류·순서와 기타 설명', async (t) => {
  const w = await workshop(t)
  const a = await w.join()
  const setPlans = (calendarProposals, status) =>
    w.control('config', { patch: { calendarProposals } }, status)
  await setPlans([{ ...proposal, holidays: '5월 6일' }], invalid)
  await setPlans([proposal])
  const dates = await w.start('dates')
  await w.submit(a, packet(dates, { choices: ['1안'] }), invalid)
  await w.submit(a, packet(dates, { fields: ['연휴 직후는 피하면 좋겠습니다.'] }))
  assert.equal((await w.state()).counts.dates, 1)
  await w.phase('closed')
  await w.phase('published')
  const ids = ['dates', 'trip', 'sports', 'awards', 'arts']
  await w.control('order', { ids })
  await w.control('order', { ids: ['dates', 'trip', 'sports', 'arts', 'arts'] }, invalid)
  await w.control('poll', { target: 'trip', held: true })
  await w.control('move', { target: 'trip' }, invalid)
  await w.control('poll', { target: 'sports', options: ['가'] }, invalid)
  await w.control('poll', { target: 'sports', options: ['가', '나', '기타'], question: '어떻게 운영할까요?' })
  const sports = await w.start('sports')
  assert.deepEqual(
    sports.activities.filter((x) => x.stage === 'calendar' && x.kind === 'poll').map((x) => x.id),
    ids,
  )
  assert.equal(activity(sports).question, '어떻게 운영할까요?')
  await w.control('move', { target: 'arts' }, invalid)
  await w.submit(a, packet(sports, { choices: ['기타'] }), invalid)
  const comment = { choices: ['기타'], other: '지역 연계', minority: '일정 조정 필요' }
  await w.submit(a, packet(sports, comment))
  const b = await w.join()
  excludes(await w.state(b), comment.other, comment.minority)
  await w.control('move', { target: 'arts', close: true })
  assert.equal(activity(await w.state(), 'sports').phase, 'closed')
  await w.submit(a, packet(sports, { choices: ['나'] }), invalid)
})

test('단일투표 수정, 마감, 공개 전 비밀, 재투표, 개별 결정, 백업 복원', async (t) => {
  const w = await workshop(t)
  await host(w.path + 'screen', {})
  const [a, b] = await Promise.all([w.join(), w.join(2)])
  await w.control('config', { patch: { calendarProposals: [proposal, { ...proposal, name: '2안' }] } })
  const note = await w.start('note')
  await w.submit(a, packet(note, { fields: ['=1+1'] }))
  const id = (await w.state()).notes[0].id
  await w.control('moderate', { id, status: 'approved' })
  await w.phase('closed')
  await w.phase('published')
  const s = await w.start('dates')
  assert.deepEqual(activity(s).options, ['1안', '2안'])
  await w.control('poll', { target: 'dates', options: ['가', '나'] }, invalid)
  await w.control('config', { patch: { calendarProposals: [] } }, invalid)
  await w.submit(a, packet(s, { choices: ['1안', '2안'] }), invalid)
  const first = packet(s, { choices: ['1안'] })
  await w.submit(a, first)
  assert.deepEqual((await w.state(a)).ballot.choices, ['1안'])
  assert.equal((await w.state(b)).ballot, undefined)
  const last = packet(s, { choices: ['2안'] })
  await w.submit(a, last)
  await w.submit(a, first)
  assert.deepEqual((await w.state(a)).ballot.choices, ['2안'])
  await w.submit(b, packet(s, { choices: ['2안'] }))
  for (const snapshot of [
    await w.state(),
    await w.screen(),
    await w.state(a),
    await host(w.path + 'backup'),
  ]) {
    assert.equal(snapshot.results?.dates, undefined)
    excludes(snapshot, '"voters"', '"ballots"')
  }
  await w.phase('closed')
  await w.submit(a, last, invalid)
  await w.submit(a, packet(await w.state(a), { choices: ['1안'] }), invalid)
  assert.equal((await w.state()).results.dates, undefined)
  await w.phase('published')
  const tally = { voters: 2, counts: [0, 2] }
  for (const snapshot of [await w.state(), await w.screen(), await w.state(b)]) {
    assert.deepEqual(snapshot.results.dates, tally)
  }
  assert.ok((await w.state()).decisions.every((d) => d.status === '미정리'))
  await w.control('revote', { target: 'dates' })
  const after = await w.state()
  const next = after.activities[after.activities.findIndex((x) => x.id === 'dates') + 1]
  assert.notEqual(next.id, 'dates')
  assert.deepEqual(next.options, activity(s).options)
  const repeat = await w.start(next.id)
  await w.submit(a, packet(repeat, { choices: ['1안'] }))
  await w.phase('closed')
  await w.phase('published')
  const decision = {
    activity: 'dates',
    status: '추가 협의',
    reason: '학교 내부 검토 사항',
    minority: '돌봄 수요 검토',
    department: '연구부',
    due: '2027-01-08',
    published: false,
  }
  await w.control('decision', { decision })
  await w.start('decision')
  excludes(await w.screen(), decision.reason, decision.minority)
  excludes(await w.state(b), decision.reason, decision.minority)
  await w.control('decision', { decision: { ...decision, published: true } })
  await w.phase('closed')
  await w.phase('published')
  assert.equal((await w.screen()).decisions[0].reason, decision.reason)
  const before = await w.state()
  assert.deepEqual(before.results.dates, tally)
  assert.deepEqual(before.results[next.id], { voters: 1, counts: [1, 0] })
  const backup = await host(w.path + 'backup')
  excludes(
    backup,
    password,
    first.requestId,
    '"ballots"',
    '"choices"',
    '"token"',
    '"session"',
    '"owner"',
    '"secret"',
  )
  if (local) {
    const malformed = { ...backup, activities: [] }
    await host('restore', { name: '손상된 연습 회차', backup: malformed }, invalid)
  }
  const restored = await workshop(t, 'practice', backup)
  assert.notEqual(restored.room.code, w.room.code)
  assert.equal(restored.room.readOnly, true)
  const snapshot = await restored.state()
  assert.deepEqual(snapshot.results, before.results)
  assert.deepEqual(snapshot.decisions, before.decisions)
  assert.deepEqual(snapshot.config, before.config)
  assert.equal(snapshot.notes[0].fields[0], '=1+1')
  assert.equal(snapshot.notes[0].status, 'approved')
  await restored.control('move', { target: 'slides' }, [...denied, ...invalid])
  await visitor(restored.path + 'join', { group: 1 }, [...denied, ...invalid])
  assert.equal((await w.state()).revision, before.revision)
  assert.equal((await w.state()).room.readOnly, false)
})

test('화요일 별도 회차와 네 가지 기록', async (t) => {
  const monday = await workshop(t)
  const tuesday = await workshop(t, 'tuesday')
  const a = await tuesday.join()
  const state = await tuesday.state()
  assert.equal(state.config.date, '2026-12-22')
  assert.equal(state.activities.length, 3)
  assert.ok(state.activities.every((x) => x.kind === 'consult'))
  await tuesday.phase('open')
  const fields = ['컨설팅 질문', '수정 전', '보완 내용', '공개수업 적용 방안']
  await tuesday.submit(a, packet(await tuesday.state(a), { fields }))
  assert.deepEqual((await tuesday.state()).notes[0].fields, fields)
  assert.deepEqual((await monday.state()).notes, [])
})

test('독립 세션 60명 동시 투표, 동일 세션 중복 경합, 결과 유지', async (t) => {
  const w = await workshop(t)
  const people = await Promise.all(Array.from({ length: 60 }, (_, i) => w.join((i % 7) + 1)))
  assert.equal((await w.state()).participants, 60)
  const syncStart = performance.now()
  const open = await w.start('awards')
  const options = activity(open).options
  const clients = await Promise.all(people.map((who) => w.state(who)))
  const elapsed = Math.ceil(performance.now() - syncStart)
  t.diagnostic('60개 세션 새 활동 상태 조회 ' + elapsed + 'ms')
  for (const state of clients) {
    assert.equal(state.current, open.current)
    assert.equal(activity(state).phase, 'open')
    assert.equal(activity(state).question, activity(open).question)
  }
  const votes = clients.map((s, i) => packet(s, { choices: [options[i % 2]] }))
  const started = performance.now()
  await Promise.all([
    ...people.map((who, i) => w.submit(who, votes[i])),
    ...Array.from({ length: 6 }, () => w.submit(people[0], votes[0])),
    ...Array.from({ length: 6 }, () => w.submit(people[1], packet(open, { choices: [options[1]] }))),
  ])
  t.diagnostic('60명 + 12건 중복 요청 ' + Math.round(performance.now() - started) + 'ms')
  assert.equal((await w.state()).counts.awards, 60)
  await w.phase('closed')
  await w.phase('published')
  const result = { voters: 60, counts: options.map((_, i) => (i < 2 ? 30 : 0)) }
  assert.deepEqual((await w.state()).results.awards, result)
  if (local) {
    await local.restart()
    assert.deepEqual((await w.state()).results.awards, result)
    assert.deepEqual((await w.state(people[0])).results.awards, result)
    t.diagnostic('동일 D1 저장소로 서버 재시작 후 관리자와 참여자 모두 60표 확인')
  } else t.diagnostic('BASE_URL 외부 서버는 재시작하지 않음')
})

test('마감 경합에서 서버가 수락한 표만 집계', async (t) => {
  const w = await workshop(t)
  const open = await w.start('arts')
  const choices = [activity(open).options[0]]
  const people = await Promise.all(Array.from({ length: 12 }, () => w.join()))
  const send = async (who) => (await w.submit(who, packet(open, { choices }), [200, 409])).ok === true
  const early = people.slice(0, 6).map(send)
  const closing = host(w.path + 'control', { ...pointer(open), action: 'phase', phase: 'closed' })
  const replies = await Promise.all([...early, ...people.slice(6).map(send)])
  await closing
  const total = replies.filter(Boolean).length
  const closed = await w.state()
  assert.equal(closed.counts.arts ?? 0, total)
  assert.equal(activity(closed).phase, 'closed')
  await w.phase('published')
  const results = (await w.state()).results.arts
  assert.equal(results?.voters ?? 0, total)
  assert.equal(results?.counts[0] ?? 0, total)
})
