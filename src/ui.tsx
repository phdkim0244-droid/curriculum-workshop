import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { percent, SURVEY_GROUPS } from '../shared/survey'
import type { Activity, Note, Room, State } from '../shared/model'
import './display.css'

export function Logo() {
  return <img src="/logo.svg" alt="" width="38" height="38" />
}
export function Brand() {
  return (
    <a className="brand" href="/">
      <Logo />
      강진중앙교육 2027
    </a>
  )
}
export function Practice({ room }: { room: Room }) {
  return (
    <>
      {room.mode !== 'live' && (
        <span className={'mode-badge ' + room.mode}>{room.mode === 'practice' ? '연습' : '화요일'}</span>
      )}
      {room.readOnly && <span className="mode-badge">읽기 전용</span>}
    </>
  )
}
export function Timer({ ms }: { ms: number }) {
  const secs = Math.ceil(Math.max(ms, 0) / 1000)
  return (
    <b className="work-timer">
      {String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')}
    </b>
  )
}
export function Connection({ online }: { online: boolean }) {
  return <span className={'connected' + (online ? '' : ' off')}>{online ? '연결됨' : '연결 확인 중'}</span>
}
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog ref={ref} onCancel={close} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button aria-label="닫기" className="btn small icon" onClick={close}>
          <X size={20} />
        </button>
      </header>
      {children}
    </dialog>
  )
}
type Props = { state: State; activity: Activity; screen?: boolean }
function Bar({
  label,
  n,
  total,
  tone = 0,
  poll = false,
}: {
  label: string
  n: number
  total: number
  tone?: number
  poll?: boolean
}) {
  return (
    <div className={'bar-row tone-' + tone}>
      <span>{label}</span>
      <b>
        {poll ? n + '표' : n + '/' + total} {total > 0 && <strong>{percent(n, total)}</strong>}
      </b>
      <div>
        <div style={{ width: total ? (n / total) * 100 + '%' : 0 }} />
      </div>
    </div>
  )
}
export const PageControl = createContext<{
  page: number
  change?: (page: number) => void
  preview: boolean
} | null>(null)
export function Pages({ pages, keys = false }: { pages: ReactNode[]; keys?: boolean }) {
  const remote = useContext(PageControl)
  const [idx, setIdx] = useState(remote?.page || 0)
  useEffect(() => setIdx(remote?.page || 0), [remote?.page])
  function change(page: number) {
    if (remote?.change) remote.change(page)
    else setIdx(page)
  }
  const page = Math.min(idx, pages.length - 1)
  useEffect(() => {
    if (!keys || remote?.preview) return
    function press(e: KeyboardEvent) {
      if (e.key === 'ArrowRight') setIdx((i) => Math.min(i + 1, pages.length - 1))
      if (e.key === 'ArrowLeft') setIdx((i) => Math.max(i - 1, 0))
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [keys, pages.length, remote?.preview])
  if (!pages.length) return null
  return (
    <div className="work-pages">
      {pages[page]}
      {pages.length > 1 && (
        <div className="work-pager">
          <button
            className="btn icon"
            disabled={!page}
            aria-label="이전 페이지"
            onClick={() => change(page - 1)}
          >
            <ChevronLeft />
          </button>
          {page + 1} / {pages.length}
          <button
            className="btn icon"
            disabled={page >= pages.length - 1}
            aria-label="다음 페이지"
            onClick={() => change(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </div>
  )
}
function chunks<T>(arr: T[], size: number) {
  return Array.from({ length: Math.ceil(arr.length / size) }, (_, i) => arr.slice(size * i, size * (i + 1)))
}
function materialPages({ state: { config: c }, activity: a, screen }: Props): ReactNode[] {
  if (a.stage === 'survey') {
    if (!c.survey.length) return [<div className="display-empty">자료 없음 · 외부 발표자료로 공유</div>]
    const keys = new Map(c.survey.map((r) => [JSON.stringify([r.question, r.option]), r]))
    return [...keys.values()].map(({ question, option }) => (
      <div className="display-panel">
        <h3>{question}</h3>
        <p>{option}</p>
        {SURVEY_GROUPS.map((g, i) => {
          const row = c.survey.find((r) => r.group === g && r.question === question && r.option === option)
          return row ? (
            <Bar
              key={g}
              label={g + (row.type === '복수' ? ' (복수)' : '')}
              n={row.count}
              total={row.total}
              tone={i}
            />
          ) : (
            <p className="muted" key={g}>
              {g} · 자료 없음
            </p>
          )
        })}
      </div>
    ))
  }
  if (a.stage === 'research' && c.cases)
    return chunks([...c.cases], screen ? 90 : 800).map((text) => (
      <div className="display-panel">
        <h3>수업 사례</h3>
        <p>{text.join('')}</p>
      </div>
    ))
  if (a.stage === 'vision' && c.currentVision)
    return chunks([...c.currentVision], screen ? 100 : 800).map((text) => (
      <div className="display-panel">
        <h3>현행 교육비전</h3>
        <p>{text.join('')}</p>
      </div>
    ))
  if (a.kind === 'compare' || a.source === 'calendarProposals' || a.id === 'dates') {
    if (!c.calendarProposals.length)
      return [<div className="display-empty">일정안이 준비되기 전에는 자유 의견을 받습니다.</div>]
    return chunks(c.calendarProposals, screen ? 2 : c.calendarProposals.length).map((part) => (
      <div className="proposal-grid">
        {part.map((p, i) => (
          <div className="display-panel" key={i}>
            <h3>{p.name}</h3>
            <p>
              <b>방학</b> {p.vacation}
            </p>
            <p>
              <b>재량휴업일</b> {p.holidays || '없음'}
            </p>
            <p>
              <b>수업일수</b> {p.days}일 (수동 입력)
            </p>
            <p>
              <b>장점</b> {p.pros}
            </p>
            <p>
              <b>유의점</b> {p.cautions}
            </p>
          </div>
        ))}
      </div>
    ))
  }
  return []
}
export function Materials(props: Props) {
  return <Pages pages={materialPages(props)} keys={props.screen} />
}
export function wordCounts(notes: Note[]) {
  const counts = new Map<string, number>()
  for (const n of notes) counts.set(n.fields[0], (counts.get(n.fields[0]) || 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'))
}
export function noteText(n: Note, a: Activity, stageSentence?: string) {
  if (a.kind === 'sentence') {
    const parts = (stageSentence || '우리는 ___하는 학생을 기르기 위해 수업에서 ___을 실천합니다.').split(
      '___',
    )
    return parts[0] + n.fields[0] + parts[1] + n.fields[1] + parts[2]
  }
  const titles =
    a.kind === 'report'
      ? ['핵심 제안', '근거', '내년 실행 방법']
      : a.kind === 'consult'
        ? ['컨설팅 질문', '수정 전', '보완 내용', '공개수업 적용 방안']
        : a.kind === 'board'
          ? ['제안', '근거']
          : []
  return n.fields.map((f, i) => (titles[i] ? titles[i] + ' · ' : '') + f).join('\n')
}
function resultPages({ state, activity: a, screen }: Props): ReactNode[] {
  if (a.phase !== 'published') return []
  const pages: ReactNode[] = []
  const tally = state.results[a.id]
  const notes = state.notes.filter((n) => n.activity === a.id && n.status === 'approved')
  if (a.kind === 'decision') {
    const published = state.decisions.filter((d) => d.published)
    for (const d of published)
      pages.push(
        <div className="display-panel">
          <h3>{state.activities.find((x) => x.id === d.activity)?.question}</h3>
          <b>{d.status}</b>
          {d.reason && <p>근거 · {d.reason}</p>}
          {d.minority && <p>소수 의견 · {d.minority}</p>}
          <p>
            {d.department || '담당 부서 미정'} · {d.due || '검토 기한 미정'}
          </p>
        </div>,
      )
    return pages.length ? pages : [<p className="display-empty">공개한 후속 조치가 없습니다.</p>]
  }
  if (tally) {
    for (const [i, options] of chunks(a.options, screen ? 4 : 100).entries()) {
      pages.push(
        <section className="display-panel">
          <h3>
            {tally.voters}명 투표 · {tally.counts.reduce((n, x) => n + x, 0)}개 선택
          </h3>
          {options.map((opt, index) => (
            <Bar key={opt} label={opt} n={tally.counts[i * 4 + index]} total={tally.voters} poll />
          ))}
          {a.max > 1 && <p className="muted">복수응답으로 합계가 100%를 넘을 수 있습니다.</p>}
        </section>,
      )
    }
  }
  if (a.kind === 'words' && notes.length) {
    const words = wordCounts(notes)
    for (const part of chunks(words, screen ? 10 : 40))
      pages.push(
        <div className="display-panel">
          <h3>낱말 언급 수</h3>
          <div className="word-cloud">
            {part.map(([word, n], i) => (
              <span
                key={word}
                style={{ fontSize: 1 + Math.min(0.9, (n - 1) * 0.22) + 'em' }}
                className={'tone-' + (i % 3)}
              >
                {word} <small>{n}회</small>
              </span>
            ))}
          </div>
        </div>,
      )
    for (const [i, part] of chunks(words.slice(0, 10), 5).entries())
      pages.push(
        <div className="display-panel">
          <h3>상위 10개 낱말</h3>
          {part.map(([word, n], j) => (
            <p key={word}>
              {i * 5 + j + 1}. {word} · {n}회
            </p>
          ))}
        </div>,
      )
    return pages
  }
  const sentence = state.config.stages.find((s) => s.id === a.stage)?.sentence
  const notesPerPage = notes.some((n) => n.fields.join('').length > 60) ? 1 : 3
  for (const part of chunks(notes, notesPerPage))
    pages.push(
      <div className="display-notes">
        {part.map((n) => (
          <div className="display-panel" key={n.id}>
            <b>{['report', 'sentence'].includes(a.kind) ? n.group + '모둠' : n.category}</b>
            <p>{noteText(n, a, sentence)}</p>
          </div>
        ))}
      </div>,
    )
  return pages.length ? pages : [<div className="display-empty">공개된 의견이 없습니다.</div>]
}
export function Results(props: Props) {
  return <Pages pages={resultPages(props)} keys={props.screen} />
}

export function displayQuestion(a: Activity) {
  return a.kind === 'decision'
    ? '안건별 후속 조치를 함께 확인해 주세요.'
    : a.kind === 'report'
      ? '우리 모둠의 핵심 제안과 근거, 내년 실행 방법을 정리해 주세요.'
      : a.kind === 'sentence'
        ? '우리 모둠의 교육목표 문장을 완성해 주세요.'
        : a.source === 'calendarProposals' && a.options.length < 2
          ? '일정을 정할 때 피해야 할 시기와 이유를 적어 주세요.'
          : a.question
}
