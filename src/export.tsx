import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { Activity, Note, State } from '../shared/model'
import { percent } from '../shared/survey'

const review = { approved: '승인', pending: '승인 대기', hidden: '숨김' }
const modes = { practice: '연습', live: '본행사', tuesday: '화요일' }
const phase = { waiting: '대기', open: '입력 중', closed: '마감', published: '공개' }
const multiple = '복수응답이므로 비율의 합계가 100%를 넘을 수 있습니다.'
type Cell = string | number | null

function sentence(s: State, note: Note) {
  const frame = s.config.stages.find((stage) => stage.id === 'vision')?.sentence
  if (!frame) return note.fields.join(' ')
  const [start, mid, end] = frame.split('___')
  return start + note.fields[0] + mid + note.fields[1] + end
}

function actionItems(s: State) {
  return s.activities.flatMap((activity) => {
    const d = s.decisions.find((item) => item.activity === activity.id)
    if (!d && ['slides', 'compare', 'decision'].includes(activity.kind)) return []
    return [{ activity, decision: d, status: d?.status ?? '미정리' }]
  })
}

function freeResponse(a: Activity) {
  return a.source === 'calendarProposals' && a.options.length < 2
}

function tally(s: State, a: Activity) {
  // Even a locally generated export must not put a count next to an unopened option.
  const result = a.phase === 'published' && !freeResponse(a) ? s.results[a.id] : undefined
  return {
    voters: result?.voters ?? s.counts[a.id] ?? 0,
    counts: result?.counts,
    selections: result?.counts.reduce((sum, n) => sum + n, 0),
  }
}

function label(s: State) {
  return modes[s.room.mode] + (s.room.readOnly ? ' · 복원' : '')
}

// ExcelJS is loaded only when the host clicks the download button.
export async function workbook(s: State) {
  const { default: ExcelJS } = await import('exceljs')
  const book = new ExcelJS.Workbook()
  book.creator = s.config.school
  book.title = s.config.title + ' · ' + label(s)
  const byId = new Map(s.activities.map((a) => [a.id, a]))
  const notesOf = (kind: Activity['kind']) => s.notes.filter((n) => byId.get(n.activity)?.kind === kind)
  const noteInfo = (n: Note): Cell[] => [
    byId.get(n.activity)!.title,
    n.category || '—',
    review[n.status],
    n.group + '모둠',
  ]
  const columns = ['활동', '영역', '검토 상태', '모둠']
  const widths = [20, 16, 15, 12]
  const sheet = (title: string, headings: string[], sizes: number[], data: Cell[][]) => {
    const ws = book.addWorksheet(title, {
      views: [{ state: 'frozen', ySplit: 1 }],
      pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    })
    ws.pageSetup.printTitlesRow = '1:1'
    ws.columns = [...sizes, 28, 16].map((width) => ({ width }))
    const headers = [...headings, '회차명 (' + label(s) + ')', '워크숍 일자']
    const head = ws.addRow(headers)
    head.height = 30
    head.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17384B' } }
      cell.alignment = { vertical: 'middle', horizontal: 'center' }
    })
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } }
    for (const values of data) {
      // Explicit scalar values only. In particular, never pass an ExcelJS formula object.
      const row = ws.addRow([...values, s.room.name, s.config.date])
      let lines = 1
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        const value = cell.value
        if (typeof value === 'string') {
          cell.numFmt = '@'
          const width = ws.getColumn(col).width ?? 20
          const wrap = value
            .split('\n')
            .reduce((n, line) => n + Math.max(1, Math.ceil((line.length * 2.2) / (width - 2))), 0)
          lines = Math.max(lines, wrap)
        } else if (headers[col - 1] === '비율') cell.numFmt = '0.0%'
        cell.alignment = { vertical: 'middle', wrapText: true, indent: 1 }
        if (row.number % 2 === 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F7F5' } }
        }
      })
      row.height = Math.min(405, 12 + 17 * lines)
    }
  }

  if (s.room.mode === 'tuesday') {
    sheet(
      '컨설팅 기록',
      [...columns, '컨설팅 질문', '수정 전', '보완 내용', '공개수업 적용 방안'],
      [...widths, 40, 40, 40, 40],
      notesOf('consult').map((n) => [...noteInfo(n), ...n.fields]),
    )
  } else {
    sheet(
      '설문 집계',
      ['문항', '집단', '보기', '선택인원', '유효응답수', '응답유형', '비율'],
      [46, 14, 36, 14, 16, 14, 13],
      s.config.survey.map((r) => [
        r.question,
        r.group,
        r.option,
        r.count,
        r.total,
        r.type,
        r.total ? r.count / r.total : null,
      ]),
    )
    sheet(
      '설문 한 줄 의견',
      [...columns, '의견'],
      [...widths, 70],
      notesOf('note').map((n) => [...noteInfo(n), n.fields[0]]),
    )
    sheet(
      '개인 회고',
      [...columns, '제안', '학생에게 나타난 변화 또는 이유'],
      [...widths, 40, 56],
      notesOf('board').map((n) => [...noteInfo(n), ...n.fields]),
    )
    sheet(
      '모둠 제안',
      [...columns, '핵심 제안', '근거', '내년 실행 방법'],
      [...widths, 42, 42, 46],
      notesOf('report').map((n) => [...noteInfo(n), ...n.fields]),
    )

    const words = new Map<string, { note: Note; count: number }>()
    for (const n of notesOf('words')) {
      const key = JSON.stringify([n.activity, n.status, n.fields[0]])
      const item = words.get(key) ?? { note: n, count: 0 }
      item.count++
      words.set(key, item)
    }
    sheet(
      '비전 낱말',
      ['활동', '검토 상태', '낱말', '언급 수'],
      [24, 16, 28, 14],
      [...words.values()]
        .sort((a, b) => b.count - a.count)
        .map(({ note: n, count }) => [byId.get(n.activity)!.title, review[n.status], n.fields[0], count]),
    )
    sheet(
      '목표 문장',
      [...columns, '학생의 모습', '수업에서의 실천', '완성 문장'],
      [...widths, 30, 40, 58],
      notesOf('sentence').map((n) => [...noteInfo(n), ...n.fields, sentence(s, n)]),
    )

    const rows: Cell[][] = []
    for (const a of s.activities.filter((a) => a.kind === 'poll')) {
      const { voters, counts, selections } = tally(s, a)
      const voting = !freeResponse(a)
      const options = voting && a.options.length ? a.options : ['']
      options.forEach((option, i) => {
        const count = counts?.[i]
        const info = voting ? (a.max > 1 ? multiple : '') : '비교안 2개 미만으로 자유 의견 수렴'
        rows.push([
          a.title,
          a.question,
          a.held ? '보류' : phase[a.phase],
          voting ? a.max : null,
          option,
          voting ? voters : null,
          selections ?? null,
          count ?? null,
          count != null && voters ? count / voters : null,
          info,
        ])
      })
    }
    sheet(
      '안건별 득표',
      [
        '활동',
        '안건',
        '진행 상태',
        '최대 선택 수',
        '보기',
        '투표자 수',
        '총 선택 수',
        '득표 수',
        '비율',
        '안내',
      ],
      [25, 42, 16, 18, 30, 16, 16, 14, 14, 38],
      rows,
    )
  }

  sheet(
    '후속 조치',
    ['활동', '안건', '정리 상태', '근거', '소수 의견', '담당 부서', '검토 기한', '발표 공개'],
    [25, 42, 16, 46, 46, 22, 18, 14],
    actionItems(s).map(({ activity: a, decision: d, status }) => [
      a.title,
      a.question,
      status,
      d?.reason ?? '',
      d?.minority ?? '',
      d?.department ?? '',
      d?.due ?? '',
      d?.published ? '공개' : '비공개',
    ]),
  )
  if (s.room.mode !== 'tuesday') {
    // Keep write-ins separate from votes, with no group, slot, session or ballot key.
    sheet(
      '기타 의견',
      ['활동', '안건', '영역', '검토 상태', '의견'],
      [25, 42, 18, 16, 56],
      notesOf('poll').map((n) => {
        const a = byId.get(n.activity)!
        return [a.title, a.question, n.category || '자유 의견', review[n.status], n.fields[0]]
      }),
    )
  }
  return book
}

export async function saveXlsx(s: State) {
  const book = await workbook(s)
  const bytes = await book.xlsx.writeBuffer()
  const url = URL.createObjectURL(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download =
    [s.config.title, s.config.date, label(s), s.room.name].join('_').replace(/[\\/:*?"<>|]/g, '_') + '.xlsx'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function Proposals({ state: s }: { state: State }) {
  const approved = s.notes.filter((n) => n.status === 'approved')
  const groups = approved.filter((n) => n.activity === 'report')
  const examples = groups.length ? groups : approved.filter((n) => n.activity === 'board').slice(0, 6)
  const goals = approved.filter((n) => n.activity === 'sentence')
  if (s.room.mode === 'tuesday') {
    return approved.length ? (
      approved.map((n) => (
        <article key={n.id}>
          <strong>
            {s.activities.find((a) => a.id === n.activity)?.title} · {n.group}모둠
          </strong>
          {['컨설팅 질문', '수정 전', '보완 내용', '공개수업 적용 방안'].map((title, i) => (
            <p key={title}>
              <b>{title}</b> {n.fields[i]}
            </p>
          ))}
        </article>
      ))
    ) : (
      <p>승인된 컨설팅 기록이 없습니다.</p>
    )
  }
  const survey = approved.filter((n) => n.activity === 'note').slice(0, 2)
  const words = new Map<string, number>()
  for (const n of approved.filter((n) => n.activity === 'words')) {
    words.set(n.fields[0], (words.get(n.fields[0]) ?? 0) + 1)
  }
  if (!survey.length && !examples.length && !goals.length && !words.size)
    return <p>승인된 제안이 없습니다.</p>
  return (
    <>
      {survey.map((n) => (
        <article key={n.id}>
          <strong>설문 의견</strong> {n.fields[0]}
        </article>
      ))}
      {examples.map((n) => (
        <article key={n.id}>
          <strong>
            {n.group}모둠 · {n.activity === 'report' ? '모둠 제안' : '개인 회고'}
            {n.category && ' · ' + n.category}
          </strong>
          <p>{n.fields[0]}</p>
          <p>
            <b>근거</b> {n.fields[1]}
          </p>
          {n.fields[2] && (
            <p>
              <b>내년 실행 방법</b> {n.fields[2]}
            </p>
          )}
        </article>
      ))}
      {!!words.size && (
        <article>
          <strong>비전 낱말 · 언급 수 상위 10개</strong>
          <p>
            {[...words.entries()]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 10)
              .map(([word, n]) => word + ' ' + n + '회')
              .join('  /  ')}
          </p>
        </article>
      )}
      {goals.map((n) => (
        <article key={n.id}>
          <strong>{n.group}모둠 · 목표 문장</strong> {sentence(s, n)}
        </article>
      ))}
    </>
  )
}

export function Summary({ state: s }: { state: State }) {
  const polls = s.activities.filter((a) => a.kind === 'poll' && !freeResponse(a))
  const responses = s.activities.filter(
    (a) => a.started && !['slides', 'compare', 'decision'].includes(a.kind),
  )
  const { config } = s
  return (
    <main className="workshop-report" lang="ko">
      <header>
        <p>
          {config.school} · {label(s)} · {s.room.name}
        </p>
        <h1>{config.title} 워크숍 결과</h1>
        <p>
          {config.date}　{config.stages[0]?.start} – {config.stages.at(-1)?.end}　|　진행자용 · 내부 자료
        </p>
      </header>
      <h2>01　응답 수</h2>
      <p>
        <b>참여 {s.participants}명</b>　
        {responses
          .map(
            (a) =>
              a.title + ' ' + (s.counts[a.id] ?? 0) + (a.kind === 'poll' && !freeResponse(a) ? '명' : '건'),
          )
          .join('　·　')}
      </p>

      <h2>02　주요 제안</h2>
      <Proposals state={s} />

      <h2>03　표결</h2>
      {!polls.length && <p>투표 안건이 없습니다.</p>}
      {polls.map((a) => {
        const { voters, counts, selections } = tally(s, a)
        return (
          <article key={a.id}>
            <strong>
              {a.title} · {a.held ? '보류' : phase[a.phase]}
            </strong>{' '}
            {a.question}
            {a.started && (
              <p>
                투표자 {voters}명{counts && ' · 총 ' + selections + '개 선택'}
              </p>
            )}
            {counts && (
              <p>
                {a.options
                  .map((option, i) => {
                    const rate = percent(counts[i], voters)
                    return option + ' ' + counts[i] + '표' + (rate ? ' (' + rate + ')' : '')
                  })
                  .join('　/　')}
              </p>
            )}
          </article>
        )
      })}
      {polls.some((a) => a.max > 1 && a.phase === 'published') && <p>{multiple}</p>}

      <h2>04　후속 조치와 미결 과제</h2>
      {actionItems(s).map(({ activity: a, decision: d, status }) => (
        <article key={a.id}>
          <strong>
            {a.title} · {status}
          </strong>
          {d && (
            <span>
              　{d.department || '담당 부서 미정'} · {d.due || '검토 기한 미정'} ·{' '}
              {d.published ? '공개' : '비공개'}
            </span>
          )}
          {d?.reason && (
            <p>
              <b>근거</b> {d.reason}
            </p>
          )}
          {d?.minority && (
            <p>
              <b>소수 의견</b> {d.minority}
            </p>
          )}
        </article>
      ))}
    </main>
  )
}

export function printSummary(state: State) {
  const mount = document.createElement('div')
  mount.id = 'workshop-print'
  document.body.appendChild(mount)
  const root = createRoot(mount)
  flushSync(() => root.render(<Summary state={state} />))
  const cleanup = () => {
    window.removeEventListener('afterprint', cleanup)
    root.unmount()
    mount.remove()
  }
  window.addEventListener('afterprint', cleanup)
  try {
    window.print()
  } catch (err) {
    cleanup()
    throw err
  }
}
