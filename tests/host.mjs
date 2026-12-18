// Drive the actual host controls. API use is limited to verification and failure cleanup.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:3000').origin
const password = process.env.ADMIN_PASSWORD
assert.ok(password, 'npm run setup으로 관리자 비밀번호를 먼저 설정하세요.')
const desktop = { width: 1440, height: 960 }
const mobile = { width: 360, height: 740 }
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
const context = await browser.newContext({ viewport: desktop })
context.setDefaultTimeout(9000)
const errors = []
context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
const host = await context.newPage()
const name = '진행자 검증 ' + randomUUID().slice(0, 8)
let room

const button = (label) => host.getByRole('button', { name: label, exact: typeof label === 'string' })
const click = (label) => button(label).click()
const field = (label) => host.getByRole('textbox', { name: label, exact: true })
const visible = (label) => host.getByText(label, { exact: true }).first().waitFor()
const endpoint = (route) => base + '/api/' + room.code + '/' + route
async function snapshot() {
  const res = await host.request.get(endpoint('state?role=host'))
  assert.equal(res.status(), 200)
  return res.json()
}
async function checkWidth(section) {
  const extra = await host.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert.ok(extra <= 1, section + ' 화면 가로 넘침 ' + extra + 'px')
}
async function checkMobile(section) {
  await host.setViewportSize(mobile)
  await checkWidth(section)
  await host.setViewportSize(desktop)
}
async function createPractice() {
  await host.goto(base + '/host')
  await host.getByLabel('관리자 비밀번호').fill(password)
  await click('로그인')
  await host.getByRole('heading', { name: '워크숍 회차 관리' }).waitFor()
  await checkMobile('회차 관리')
  await host.getByRole('combobox', { name: '회차 유형' }).selectOption('practice')
  await field('회차명').fill(name)
  const [response] = await Promise.all([
    host.waitForResponse((r) => r.url() === base + '/api/rooms' && r.request().method() === 'POST'),
    click('회차 만들기'),
  ])
  assert.equal(response.status(), 200)
  await host.waitForURL(
    (url) => url.pathname === '/host' && /^[A-Z0-9]{6}$/.test(url.searchParams.get('room')),
  )
  const code = new URL(host.url()).searchParams.get('room')
  room = (await (await host.request.get(base + '/api/' + code + '/info')).json()).room
  assert.equal(room.mode, 'practice')
  assert.equal(room.name, name)
  await host.waitForURL(base + '/host?room=' + room.code)
  await visible('설문 공유 · 대기')
  await checkWidth('진행자')
  await checkMobile('진행자')
}
async function settings() {
  await click('자료 및 설정')
  await click('연구학교·비전')
  const topic = '연습용 연구학교 수업 나눔'
  const vision = '서로 질문하고 함께 배우는 우리'
  await field('연구학교 수업 장면').fill(topic)
  await field('현행 교육비전').fill(vision)
  await click('발표 자료 저장')
  await host
    .getByText(/저장 완료/)
    .first()
    .waitFor()
  const { config } = await snapshot()
  assert.equal(config.currentVision, vision)
  assert.equal(config.cases, topic)
  await host.setViewportSize(mobile)
  for (const tab of ['기본 설정', '설문 집계', '연구학교·비전', '학사일정', '투표 안건', '후속 조치']) {
    await click(tab)
    await checkWidth(tab)
  }
  await host.setViewportSize(desktop)
  await click('워크숍 진행')
  return topic
}
async function conduct(topic) {
  const [screen] = await Promise.all([context.waitForEvent('page'), click('발표 화면 열기')])
  await screen.waitForURL(base + '/screen/' + room.code)
  await screen.getByText(room.code, { exact: true }).waitFor()
  assert.equal(await screen.getByRole('button', { name: '입력 열기' }).count(), 0)

  await host.getByText(/기록자 코드 발급/).click()
  await click('1모둠 발급')
  const dialog = host.getByRole('dialog', { name: '1모둠 기록자 코드' })
  await dialog.getByText(/^\d{6}$/).waitFor()
  await dialog.getByRole('button', { name: '닫기' }).click()
  await button('1모둠 교체').waitFor()
  assert.deepEqual((await snapshot()).recorderGroups, [1])

  await click(/연구학교 성과와 내년 수업/)
  await click(/개인 회고 대기/)
  await visible('개인 회고 · 대기')
  await click('입력 열기')
  await visible('개인 회고 · 입력 중')
  await host.getByTitle('일시정지').click()
  await host.getByTitle('타이머 시작').waitFor()
  const before = await snapshot()
  assert.equal(before.current, 'board')
  assert.equal(before.timer.end, null)
  await click('+1분')
  const seconds = Math.ceil((before.timer.remaining + 60000) / 1000)
  const clock =
    String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
  await host.locator('.host-timer').getByText(clock, { exact: true }).waitFor()
  assert.equal((await snapshot()).timer.remaining, before.timer.remaining + 60000)
  await host.getByTitle('타이머 시작').click()
  await host.getByTitle('일시정지').waitFor()
  assert.ok((await snapshot()).timer.end > 0)
  await screen.getByText(topic, { exact: true }).waitFor()
  await checkMobile('회고 입력')
  await click('마감')
  await visible('개인 회고 · 마감')
  await click('결과 공개')
  await visible('개인 회고 · 공개')
  await click('다음 활동')
  await visible('모둠 제안 · 대기')
  assert.equal((await snapshot()).activities.find((a) => a.id === 'board').phase, 'published')
  await click('입장 닫기')
  await button('입장 열기').waitFor()
  assert.equal((await snapshot()).room.admission, false)
  await click('발표 종료')
  await screen.getByText(/발표 화면 이용 권한/).waitFor()
  await screen.close()
}
async function removePractice() {
  await click('회차 삭제')
  const dialog = host.getByRole('dialog', { name: '회차를 삭제할까요?' })
  const remove = dialog.getByRole('button', { name: '모든 자료 삭제' })
  await dialog.getByLabel('삭제할 회차명').fill(name + '1')
  assert.ok(await remove.isDisabled())
  const [download] = await Promise.all([
    host.waitForEvent('download'),
    dialog.getByRole('button', { name: 'JSON 백업' }).click(),
  ])
  const backup = JSON.parse(await readFile(await download.path(), 'utf8'))
  assert.equal(backup.name, name)
  assert.equal(backup.mode, 'practice')
  assert.equal(backup.current, 'report')
  assert.ok(!('recorderGroups' in backup))
  await dialog.getByLabel('삭제할 회차명').fill(name)
  await remove.click()
  await host.waitForURL(base + '/host')
  await host.getByRole('heading', { name: '워크숍 회차 관리' }).waitFor()
  assert.equal(await host.getByText(name, { exact: true }).count(), 0)
  assert.equal((await host.request.get(endpoint('info'))).status(), 404)
  room = null
  await click('로그아웃')
  await button('로그인').waitFor()
}
try {
  console.log('Chromium ' + browser.version())
  await createPractice()
  console.log('✓ 진행자 로그인 및 새 연습 회차 생성')
  const topic = await settings()
  console.log('✓ 수업 사례와 교육비전 저장, 360px 설정 6개 탭 가로 넘침 확인')
  await conduct(topic)
  console.log(
    '✓ 기록자 코드 발급, 발표 화면 연결, 활동 이동, 일시정지·연장·재시작, 마감·공개, 입장 및 발표 종료',
  )
  await removePractice()
  console.log('✓ 백업 JSON 검증, 회차명 재입력 삭제 및 로그아웃')
  assert.deepEqual(errors, [])
} finally {
  try {
    if (room?.name === name && room.mode === 'practice') {
      await host.request.post(endpoint('delete'), { data: { name }, headers: { Origin: base } })
    }
  } finally {
    await browser.close()
  }
}
