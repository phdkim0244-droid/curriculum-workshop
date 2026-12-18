import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ExcelJS from 'exceljs'
import type { Note, State } from '../shared/model'
import { createData } from '../worker/room'
import { Summary, workbook } from '../src/export'

function sample(mode: 'practice' | 'tuesday' = 'practice'): State {
  const base = createData({ code: 'NOPASS', name: '연습 기록', admission: true, readOnly: false, mode })
  const data: State = {
    ...base,
    version: 1,
    revision: 1,
    now: Date.now(),
    participants: 2,
    counts: {},
    groupCounts: [],
    results: {},
    notes: [],
  }
  const note = (activity: string, fields: string[], status: Note['status'] = 'approved', category = '') =>
    data.notes.push({
      id: 'hidden-id-' + data.notes.length,
      activity,
      category,
      fields,
      status,
      group: 1,
      slot: 0,
    })
  if (mode === 'tuesday') {
    note(base.activities[0].id, ['질문', '수정 전', '보완', '적용'])
    return data
  }

  data.config.survey = [
    { question: '만족도', group: '학생', option: '만족', count: 8, total: 10, type: '단일' },
    { question: '만족도', group: '학생', option: '보통', count: 2, total: 10, type: '단일' },
  ]
  note('note', ['=1+1'])
  note('board', ['<b>질문 수업</b>', '직접 문제를 찾음'], 'approved', '더하기')
  note('words', ['배려'])
  note('words', ['배려'])
  note('words', ['숨긴 의견'], 'hidden')
  note('sentence', ['즐겁게 탐구', '질문 만들기'])
  note('awards', ['제출한 소수 의견'], 'pending', '소수 의견')
  data.decisions = [
    {
      activity: 'awards',
      status: '추가 협의',
      reason: '시간 조정',
      minority: '검토한 소수 의견',
      department: '연구부',
      due: '2027-01-05',
      published: false,
    },
  ]
  const last = data.activities.find((a) => a.id === 'awards')!
  last.phase = 'published'
  last.started = true
  last.options = ['가', '나', '다']
  last.max = 2
  data.counts.awards = 2
  data.results.awards = { voters: 2, counts: [1, 2, 1] }
  return data
}

test('저장된 XLSX를 다시 열어 사용자 문자열, 마지막 안건, 비율, 검토 상태와 비식별 처리 확인', async () => {
  const original = await workbook(sample())
  const loaded = await new ExcelJS.Workbook().xlsx.load(await original.xlsx.writeBuffer())
  assert.deepEqual(
    loaded.worksheets.map((sheet) => sheet.name),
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
  assert.equal(loaded.getWorksheet('설문 집계')!.getCell('G2').value, 0.8)
  const first = loaded.getWorksheet('설문 한 줄 의견')!.getCell('E2')
  assert.equal(first.value, '=1+1')
  assert.equal(first.type, ExcelJS.ValueType.String)
  assert.equal(loaded.getWorksheet('비전 낱말')!.getCell('D2').value, 2)
  const poll = loaded.getWorksheet('안건별 득표')!
  assert.equal(poll.lastRow!.getCell('A').value, '교내 대회')
  for (const [offset, rate] of [0.5, 1, 0.5].entries()) {
    const row = poll.getRow(poll.rowCount - 2 + offset)
    assert.equal(row.getCell('F').value, 2)
    assert.equal(row.getCell('G').value, 4)
    assert.equal(row.getCell('I').value, rate)
  }
  const values = JSON.stringify(loaded.worksheets.map((sheet) => sheet.getSheetValues()))
  assert.match(values, /제출한 소수 의견/)
  assert.match(values, /검토한 소수 의견/)
  assert.match(values, /미정리/)
  assert.doesNotMatch(values, /hidden-id-|NOPASS|session|ballot/i)
})

test('인쇄본의 문구와 순서, 태그 이스케이프, 미승인 의견 제외', () => {
  const html = renderToStaticMarkup(createElement(Summary, { state: sample() }))
  assert.match(html, /워크숍 결과.*2026-12-21.*응답 수.*주요 제안.*표결.*미결 과제/s)
  assert.match(html, /&lt;b&gt;질문 수업&lt;\/b&gt;/)
  assert.match(html, /나 2표 \(100.0%\)/)
  assert.match(html, /검토한 소수 의견/)
  assert.doesNotMatch(html, /숨긴 의견|제출한 소수 의견|hidden-id-/)
})

test('화요일 기록은 월요일 자료와 분리한다', async () => {
  const book = await workbook(sample('tuesday'))
  assert.deepEqual(
    book.worksheets.map((sheet) => sheet.name),
    ['컨설팅 기록', '후속 조치'],
  )
  assert.equal(book.getWorksheet('컨설팅 기록')!.getCell('H2').value, '적용')
})

test('마감 후 공개 전에는 참여 인원 외 개표 수치를 인쇄물과 XLSX에 담지 않는다', async () => {
  const s = sample()
  s.activities.find((a) => a.id === 'awards')!.phase = 'closed'
  const last = (await workbook(s)).getWorksheet('안건별 득표')!.lastRow!
  assert.equal(last.getCell('F').value, 2)
  for (const col of ['G', 'H', 'I']) assert.equal(last.getCell(col).value, null)
  const html = renderToStaticMarkup(createElement(Summary, { state: s }))
  assert.match(html, /투표자 2명/)
  assert.doesNotMatch(html, /총 4개 선택|나 2표/)
})
