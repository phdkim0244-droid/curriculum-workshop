import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { parseSurveyCSV, percent, validateSurvey } from '../shared/survey'

const header = readFileSync(new URL('../public/survey.csv', import.meta.url), 'utf8').trim()
const first = '만족도,학생,만족,8,10,단일'
const next = '만족도,학생,보통,2,10,단일'
const csv = (...lines: string[]) => [header, ...lines].join('\r\n')

test('설문 비율은 집단별 분모를 유지하고 0명인 경우 비워 둔다', () => {
  const rows = parseSurveyCSV(
    '\uFEFF' + csv(first, next, '만족도,학부모,만족,7,7,단일', '만족도,교직원,만족,0,0,단일'),
  )
  assert.deepEqual(
    rows.map((r) => percent(r.count, r.total)),
    ['80.0%', '20.0%', '100.0%', ''],
  )
  assert.deepEqual(validateSurvey(rows), rows)
  assert.deepEqual(validateSurvey([]), [])
})

test('복수응답 합계는 분모를 넘을 수 있고 따옴표 안의 쉼표도 보존한다', () => {
  const rows = parseSurveyCSV(csv('"오늘, 내일",학생,가,8,10,복수', '"오늘, 내일",학생,나,7,10,복수'))
  assert.equal(rows[0].question, '오늘, 내일')
  assert.deepEqual(
    rows.map((r) => percent(r.count, r.total)),
    ['80.0%', '70.0%'],
  )
})

test('유효하지 않은 집계 한 행도 반영하지 않고 실제 행 번호를 알린다', () => {
  const bad: [string, RegExp][] = [
    ['만족도,학생,만족,2,10,단일', /4행.*중복/],
    ['만족도,학생,보통,-1,10,단일', /4행.*정수/],
    ['만족도,학생,보통,,10,단일', /4행.*정수/],
    ['만족도,학생,보통,11,10,단일', /4행.*많습니다/],
    ['만족도,학생,보통,2,11,단일', /4행.*유효응답수/],
    ['만족도,학생,보통,3,10,단일', /2, 4행.*합계/],
    ['만족도,학생,보통,2,10,복수', /4행.*응답유형/],
    ['만족도,학생,보통,2,10,단일,기타', /4행.*6개 열/],
  ]
  for (const [row, message] of bad) assert.throws(() => parseSurveyCSV(csv(first, '', row)), message)
  assert.throws(() => parseSurveyCSV('문항,집단\n1,2'), /1행/)
  assert.throws(() => parseSurveyCSV(header), /2행/)
})

test('서버 재검증은 잘못된 유형을 거부하고 집계 외의 필드는 제거한다', () => {
  const [a, b] = parseSurveyCSV(csv(first, next))
  assert.throws(() => validateSurvey([{ ...a, count: '8' }, b]), /2행/)
  assert.throws(() => validateSurvey([{ ...a, total: -1 }, b]), /2행/)
  assert.throws(() => validateSurvey([{ ...a, group: '기타' }, b]), /2행/)
  assert.throws(() => validateSurvey([null]), /2행/)
  assert.deepEqual(validateSurvey([{ ...a, memo: '제외할 내용' }, b]), [a, b])
})
