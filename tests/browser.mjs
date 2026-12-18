// Exercise the built app over HTTP. This test owns only the practice room it creates.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import jsQR from 'jsqr'
import ExcelJS from 'exceljs'

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:3000').origin
const password = process.env.ADMIN_PASSWORD
assert.ok(password, 'ADMIN_PASSWORD가 필요합니다. npm run setup을 먼저 실행하세요.')
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const errors = []
async function device(width, height, isMobile = true) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile, hasTouch: isMobile })
  context.setDefaultTimeout(8000)
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  return page
}

const host = await device(1440, 960, false)
async function post(path, data) {
  const response = await host.request.post(base + '/api/' + path, {
    data,
    headers: { Origin: base },
    maxRedirects: 0,
  })
  assert.ok(response.ok(), path + ' HTTP ' + response.status())
  return response.json()
}

const button = (page, name) => page.getByRole('button', { name })
const field = (page, name) => page.getByRole('textbox', { name, exact: true })
const visible = (page, text) => page.getByText(text).first().waitFor()
const saved = (page) => visible(page, '저장됐습니다')
const choose = (page, label) => page.getByText(label, { exact: true }).click()
async function checkFit(page, question) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert.ok(overflow <= 1, '가로 넘침 ' + overflow + 'px')
  const fits = await page
    .getByText(question, { exact: true })
    .first()
    .evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const rect = range.getBoundingClientRect()
      for (let p = element; p; p = p.parentElement) {
        const style = getComputedStyle(p)
        const box = p.getBoundingClientRect()
        if (/hidden|clip/.test(style.overflowY) && (rect.bottom > box.bottom + 1 || rect.top < box.top - 1))
          return false
      }
      return rect.left >= -1 && rect.right <= innerWidth + 1
    })
  assert.ok(fits, '질문 잘림')
}
async function join(page, link, group) {
  await page.goto(link)
  await visible(page, '이름 없이 참여하는 의견 조사')
  await choose(page, group + '모둠')
  await button(page, '입장하기').click()
  await page.getByRole('radiogroup', { name: '모둠 선택' }).waitFor({ state: 'hidden' })
}
async function checkExport(code, minority) {
  await host.goto(base + '/host?room=' + code)
  const [file] = await Promise.all([
    host.waitForEvent('download', { timeout: 15000 }),
    button(host, /XLSX 저장/i).click(),
  ])
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(await file.path())
  assert.deepEqual(
    workbook.worksheets.map((s) => s.name),
    [
      '설문 집계',
      '설문 한 줄 의견',
      '개인 회고',
      '모둠 제안',
      '비전 낱말',
      '목표 문장',
      '안건별 득표',
      '후속 조치',
      '기타 의견',
    ],
  )
  const data = (name) => workbook.getWorksheet(name).getSheetValues().flat()
  assert.ok(data('설문 한 줄 의견').includes('=1+1'), '설문 첫 응답은 수식이 아닌 텍스트여야 함')
  assert.ok(data('기타 의견').includes(minority))
  assert.ok(data('후속 조치').includes('미정리'))
  const results = workbook.getWorksheet('안건별 득표').getSheetValues()
  assert.deepEqual(
    results.filter((r) => r[1] === '핵심 낱말 투표').map((r) => r.slice(6, 10)),
    [
      [2, 4, 1, 0.5],
      [2, 4, 2, 1],
      [2, 4, 1, 0.5],
    ],
  )
  assert.deepEqual(
    results.filter((r) => r[1] === '다랑한마당').map((r) => r[8]),
    [0, 2, 0, 0],
  )
  assert.ok(results.some((r) => r[1] === '교내 대회' && r[5] === '기타' && r[8] === 1))
  const content = workbook.worksheets.flatMap((s) => data(s.name)).join(' ')
  assert.doesNotMatch(
    content,
    /세션|session|[a-f0-9]{32}|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/i,
  )

  // Use Chromium's print renderer, without opening a physical printer dialog.
  await host.evaluate(() => {
    window.print = () => {
      window.printRequested = true
    }
  })
  await button(host, /A4.*인쇄/).click()
  await host.waitForFunction(() => window.printRequested)
  await host.emulateMedia({ media: 'print' })
  const report = host.locator('body > #workshop-print .workshop-report')
  await report.waitFor()
  const summary = await report.innerText()
  assert.match(summary, /워크숍 결과/)
  assert.match(summary, /후속 조치와 미결 과제/)
  assert.match(summary, /투표자 2명 · 총 4개 선택/)
  const pdf = await host.pdf({ preferCSSPageSize: true })
  assert.match(pdf.toString('latin1'), /\/MediaBox\s*\[0 0 59[45](\.\d+)? 84[12](\.\d+)?\]/, 'A4 인쇄 크기')
  await host.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await host.emulateMedia({ media: 'screen' })
  await report.waitFor({ state: 'detached' })
}

async function run(room) {
  const path = room.code + '/'
  const state = async (page = host, role = 'host') => {
    const response = await page.request.get(base + '/api/' + path + 'state?role=' + role)
    assert.ok(response.ok(), role + ' HTTP ' + response.status())
    return response.json()
  }
  async function control(action, data) {
    const { current, version } = await state()
    return post(path + 'control', { activity: current, version, action, ...data })
  }
  const phase = (phase) => control('phase', { phase })
  const reveal = async () => {
    await phase('closed')
    await phase('published')
  }
  const approve = (id) => control('moderate', { id, status: 'approved' })
  async function open(target) {
    await control('move', { target, close: true })
    await phase('open')
    return (await state()).activities.find((a) => a.id === target)
  }
  async function denied(page) {
    const response = await page.request.get(base + '/api/' + path + 'state?role=host')
    assert.ok([401, 403].includes(response.status()), '진행자 권한 노출')
  }

  // Copy only the newly issued display cookie to a separate, unauthenticated device.
  const display = await device(1280, 720, false)
  const original = await host.context().cookies()
  await post(path + 'screen', {})
  const fresh = (await host.context().cookies()).filter((c) => !original.some((x) => x.name === c.name))
  assert.equal(fresh.length, 1)
  await display.context().addCookies(fresh)
  await denied(display)
  await display.goto(base + '/screen/' + room.code)
  await visible(display, room.code)
  const png = PNG.sync.read(await display.screenshot({ animations: 'disabled' }))
  const qr = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)
  const link = base + '/join/' + room.code
  assert.equal(qr?.data, link, 'QR은 참여 주소만 포함해야 함')
  const [a, b] = await Promise.all([device(360, 740), device(390, 844)])
  await Promise.all([a, b].map((p) => join(p, link, 1)))
  await denied(a)
  await a.reload()
  await visible(a, '진행자가 열면 자동으로 시작합니다')
  assert.equal((await state()).participants, 2)
  for (const page of [a, b, display]) await page.getByText('연습', { exact: true }).first().waitFor()
  console.log('✓ 전자칠판 QR 픽셀 판독, 전용 권한 분리, 두 모바일 세션 및 새로고침')

  const survey = ['만족', '보통'].flatMap((option, i) =>
    ['학생', '학부모', '교직원'].map((group, g) => ({
      question: '활동 만족도',
      group,
      option,
      count: [8 + g, 2][i],
      total: 10 + g,
      type: '단일',
    })),
  )
  await control('config', { patch: { survey } })
  await phase('open')
  await visible(display, '80.0%')
  await visible(display, '8/10')
  await visible(display, '9/11')
  await visible(display, '10/12')
  const nextPage = button(display, '다음 페이지')
  const pager = await nextPage.boundingBox()
  assert.ok(pager && pager.y + pager.height <= 720, '전자칠판 페이지 조작이 화면 아래로 벗어남')
  await nextPage.click()
  await visible(display, '20.0%')
  await visible(display, '2/10')
  await button(display, '이전 페이지').click()
  await visible(display, '80.0%')
  await host.goto(base + '/host?room=' + room.code)
  const version = (await state()).version
  await button(host, '다음 페이지').click()
  await visible(display, '20.0%')
  assert.equal((await state()).version, version)
  console.log('✓ 설문 n/N 및 소수 첫째 자리 비율, 수동 넘김 및 진행자 미리보기 → 전자칠판 페이지 동기화')

  await open('note')
  const formula = '=1+1'
  await Promise.all([a, b].map((p) => field(p, '한 줄 의견').waitFor()))
  await a.context().setOffline(true)
  await field(a, '한 줄 의견').fill(formula)
  await button(a, '의견 보내기').click()
  await visible(a, '아직 전송되지 않았습니다')
  assert.ok(!(await a.getByText('저장됐습니다').count()))
  assert.equal((await state()).notes.length, 0)
  await a.context().setOffline(false)
  await saved(a)
  assert.equal((await state()).notes.length, 1)
  assert.ok(!(await a.evaluate((v) => JSON.stringify(sessionStorage).includes(v), formula)))
  const draft = '다음 활동으로 전송되면 안 되는 초안'
  await b.context().setOffline(true)
  await field(b, '한 줄 의견').fill(draft)
  await button(b, '의견 보내기').click()
  await visible(b, '아직 전송되지 않았습니다')
  await phase('closed')
  await b.context().setOffline(false)
  await b.getByText('미전송 초안 1건').click()
  assert.equal(await field(b, '보관된 초안').inputValue(), draft)
  await button(b, '초안 복사').click()
  assert.equal((await state()).notes.length, 1)
  console.log('✓ 단절 중 미저장, 복구 후 한 번만 저장, 마감 후 초안 복사')

  const start = performance.now()
  const board = await open('board')
  const delays = await Promise.all(
    [a, b, display].map(async (page) => {
      await page.waitForFunction((text) => document.body.innerText.includes(text), board.question)
      return Math.ceil(performance.now() - start)
    }),
  )
  assert.ok(Math.max(...delays) <= 5000, '실시간 전환 5초 초과')
  await Promise.all([a, display].map((p) => checkFit(p, board.question)))
  const c = await device(412, 840)
  await join(c, link, 2)
  await visible(c, board.question)
  console.log('✓ 활동 전환 A/B/전자칠판 ' + delays.join('/') + 'ms, 늦은 C 동기화, 360px 및 1280×720 질문')

  const proposal = '<b id="연습">질문하는 수업</b>'
  const evidence = '스스로 해결할 문제를 정했습니다.'
  await choose(a, '이어가기')
  await field(a, '제안').fill(proposal)
  await field(a, '학생에게 나타난 변화 또는 이유').fill(evidence)
  await a.setViewportSize({ width: 360, height: 410 })
  const send = button(a, '의견 보내기')
  const box = await send.boundingBox()
  assert.ok(box && box.height >= 48 && box.y >= 0 && box.y + box.height <= 410)
  await send.evaluate((el) => {
    el.click()
    el.click()
  })
  await saved(a)
  await a.setViewportSize({ width: 360, height: 740 })
  const notes = (await state()).notes.filter((n) => n.activity === 'board')
  assert.equal(notes.length, 1)
  for (const page of [b, display]) {
    assert.ok(!(await page.content()).includes(evidence))
    assert.ok(!JSON.stringify(await state(page, page === b ? 'join' : 'screen')).includes(evidence))
  }
  await approve(notes[0].id)
  await visible(b, proposal)
  assert.equal(await b.locator('b#연습').count(), 0)
  assert.ok(!JSON.stringify(await state(c, 'join')).includes(evidence))
  assert.ok(!JSON.stringify(await state()).includes(draft))
  const recorder = await control('issue', { group: 1 })
  await open('report')
  await a.getByLabel('기록자 코드').fill(recorder.code)
  await button(a, '기록자 인증').click()
  await button(a, '이 제안 선택').click()
  assert.equal(await field(a, '핵심 제안').inputValue(), proposal)
  await field(a, '내년 실행 방법').fill('각자 탐구 질문을 정합니다.')
  await button(a, '의견 보내기').click()
  await saved(a)
  assert.equal((await state()).counts.report, 1)
  console.log('✓ 중복 방지, 승인 전 비공개, HTML 이스케이프, 모둠 기록자 의견 선택')

  await open('words')
  const words = ['가', '나', '다']
  await Promise.all(
    [a, b, c].map(async (p, i) => {
      await field(p, '핵심 낱말').fill(words[i])
      await button(p, '의견 보내기').click()
      await saved(p)
    }),
  )
  for (const n of (await state()).notes.filter((n) => n.activity === 'words')) await approve(n.id)
  await reveal()
  await open('sentence')
  await field(a, '학생의 모습').fill('스스로 질문')
  await field(a, '수업에서 실천할 일').fill('탐구 활동')
  await button(a, '의견 보내기').click()
  await saved(a)
  assert.equal((await state()).counts.sentence, 1)
  await control('poll', { target: 'priority', options: words })
  await open('priority')
  async function vote(page, ...choices) {
    await button(page, '투표하기').waitFor()
    for (const label of choices) await choose(page, label)
    await button(page, '투표하기').click()
    await saved(page)
  }
  await Promise.all([vote(a, '가', '나'), vote(b, '나', '다')])
  assert.ok(!(await state(display, 'screen')).results.priority)
  await reveal()
  assert.deepEqual((await state()).results.priority, { voters: 2, counts: [1, 2, 1] })
  await visible(display, /100(\.0)?%/)
  await visible(display, /50(\.0)?%/)
  await open('dates')
  await field(a, '자유 의견').fill('방학 기간을 더 논의해요.')
  await button(a, '의견 보내기').click()
  await saved(a)

  const sports = await open('sports')
  await visible(display, sports.question)
  await vote(a, sports.options[0])
  await button(a, '수정하기').click()
  await Promise.all([a, b].map((p) => vote(p, sports.options[1])))
  await reveal()
  assert.deepEqual((await state()).results.sports.counts, [0, 2, 0, 0])
  await visible(display, /100(\.0)?%/)
  const minority = '준비 시간을 보장해 주세요.'
  const awards = await open('awards')
  await visible(a, awards.question)
  await choose(a, '기타')
  await field(a, '기타 설명').fill('학교 축제 발표')
  await field(a, '소수 의견').fill(minority)
  await button(a, '투표하기').click()
  await saved(a)
  await reveal()
  assert.equal((await state()).results.awards.voters, 1)
  const reason = '진행자 단독 검토 과제'
  await control('decision', {
    decision: {
      activity: 'awards',
      status: '추가 협의',
      reason,
      department: '연구부',
      published: false,
    },
  })
  await open('decision')
  await reveal()
  await visible(display, '공개한 후속 조치가 없습니다')
  assert.ok(!(await display.content()).includes(reason))
  assert.ok(!JSON.stringify(await state(display, 'screen')).includes(reason))
  console.log('✓ 낱말 선택, 복수 투표, 일정 자유 의견, 단일 투표 수정, 기타 및 소수 의견')
  await checkExport(room.code, minority)
  console.log('✓ XLSX 재열기, 9개 시트, 문자열, 득표, 소수 의견, 미정리, 세션 제외 및 A4 인쇄 렌더링')
  assert.deepEqual(errors, [])
}

let room
let authenticated = false
try {
  console.log('Chromium ' + browser.version())
  await post('login', { password })
  authenticated = true
  room = await post('rooms', { mode: 'practice', name: '브라우저 검증 ' + randomUUID().slice(0, 8) })
  await run(room)
} finally {
  try {
    if (room) await post(room.code + '/delete', { name: room.name })
    if (authenticated) await post('logout', {})
  } finally {
    await browser.close()
  }
}
