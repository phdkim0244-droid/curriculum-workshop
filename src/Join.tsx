import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleMinus,
  CirclePlus,
  Clock3,
  Copy,
  FilePenLine,
  KeyRound,
  LoaderCircle,
  Pencil,
  RefreshCw,
  Repeat2,
  Send,
  ShieldCheck,
  UsersRound,
  WifiOff,
} from 'lucide-react'
import {
  currentActivity,
  currentStage,
  type Activity,
  type Room,
  type State,
  type Vote,
} from '../shared/model'
import { api, ApiError, useLive } from './api'
import { Brand, Connection, displayQuestion, Materials, Practice, Results, Timer } from './ui'
import './join.css'

function Field({
  label,
  value,
  set,
  max,
  rows = 2,
  placeholder,
  optional,
  word,
}: {
  label: string
  value: string
  set: (value: string) => void
  max: number
  rows?: number
  placeholder?: string
  optional?: boolean
  word?: boolean
}) {
  const length = [...(word ? normalizeWord(value) : value)].length
  const over = length > max
  const props = {
    value,
    required: !optional,
    'aria-label': label,
    'aria-invalid': over,
    placeholder,
    onChange: (event: { target: { value: string } }) => set(event.target.value),
    onBlur: () => {
      if (word && value !== normalizeWord(value)) set(normalizeWord(value))
    },
  }
  return (
    <label className="j-field">
      <span>
        <span>
          {label} {optional && <small>선택</small>}
        </span>
        <small className={over ? 'j-invalid' : ''}>
          {length} / {max}
        </small>
      </span>
      {rows === 1 ? <input {...props} /> : <textarea {...props} rows={rows} />}
    </label>
  )
}

// Safari may leave the layout viewport behind the keyboard.
function ActionBar({ children }: { children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const align = () => {
      const offset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      bar.current?.style.setProperty('bottom', viewport.scale === 1 ? offset + 'px' : '0')
    }
    const resize = () => {
      align()
      // An input near the bottom may end up behind the action bar on resize.
      const field = document.activeElement
      if (!field?.matches('.j-field input, .j-field textarea') || viewport.scale !== 1 || !bar.current) return
      const rect = field.getBoundingClientRect()
      const obscured = rect.bottom - bar.current.getBoundingClientRect().top + 10
      if (obscured > 0) window.scrollBy(0, Math.min(obscured, Math.max(0, rect.top - viewport.offsetTop)))
    }
    align()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', align)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', align)
    }
  }, [])
  return (
    <div className="j-action" ref={bar}>
      <div>{children}</div>
    </div>
  )
}

function CopyDraft({ text }: { text: string }) {
  const target = useRef<HTMLTextAreaElement>(null)
  const [message, setMessage] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setMessage('복사했습니다.')
    } catch {
      target.current?.focus()
      target.current?.select()
      setMessage('선택한 내용을 복사해 주세요.')
    }
  }
  return (
    <div className="j-copy">
      <textarea ref={target} value={text} readOnly aria-label="보관된 초안" rows={3} />
      <button type="button" className="j-link" onClick={copy}>
        <Copy size={18} />
        초안 복사
      </button>
      <small role="status">{message}</small>
    </div>
  )
}

type Live = ReturnType<typeof useLive>
type Info = { room: Room; groups: number }
type Entry = Partial<Vote> & { fields?: string[]; category?: string; slot: number }
type Draft = { title: string; entry: Entry; pending?: string }
const normalizeWord = (s: string) => s.normalize('NFC').trim().replace(/\s+/gu, ' ')
const problem = (error: unknown) => (error instanceof Error ? error.message : '다시 시도해 주세요.')
const storageKey = (room: string, id = '') => 'gangjin:draft:' + room + ':' + id
const compact = (entry: Entry) =>
  [
    entry.category,
    ...(entry.fields || []),
    ...(entry.choices || []).filter((v) => v !== '기타' || !entry.other),
    entry.other && '기타 · ' + entry.other,
    entry.minority && '소수 의견 · ' + entry.minority,
  ]
    .filter(Boolean)
    .join('\n')

function readDraft(key: string): Draft | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}

function saveDraft(key: string, draft: Draft | null) {
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft))
    else sessionStorage.removeItem(key)
  } catch {
    /* Browsers that disable storage can still submit from memory. */
  }
}

function ArchivedDrafts({ state, activeForm }: { state: State; activeForm: boolean }) {
  const keys = state.activities.filter((a) => a.id !== state.current || !activeForm)
  const drafts = keys.map((a) => readDraft(storageKey(state.room.code, a.id))).filter((d): d is Draft => !!d)
  if (!drafts.length) return null
  return (
    <details className="j-notice">
      <summary>
        미전송 초안 {drafts.length}건<ChevronDown size={18} />
      </summary>
      <p>입력이 종료되었습니다. 초안은 이 탭에만 보관되며 다음 활동에 전송되지 않습니다.</p>
      {drafts.map((draft, index) => (
        <div key={index}>
          <strong>{draft.title}</strong>
          <CopyDraft text={compact(draft.entry)} />
        </div>
      ))}
    </details>
  )
}

function Admission({ code, refresh }: { code: string; refresh: Live['refresh'] }) {
  const [input, setInput] = useState('')
  const [info, setInfo] = useState<Info | null>(null)
  const [group, setGroup] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!code) return
    let active = true
    api<Info>(code + '/info')
      .then((result) => {
        if (active) setInfo(result)
      })
      .catch((error) => {
        if (active) setError(problem(error))
      })
    return () => {
      active = false
    }
  }, [code])
  async function enter(event: FormEvent) {
    event.preventDefault()
    if (!code) {
      if (!/^[A-Z0-9]{6}$/.test(input)) return setError('방 코드 6자리를 확인해 주세요.')
      location.assign('/join/' + input)
    } else if (group && !busy) {
      setBusy(true)
      setError('')
      try {
        await api(code + '/join', { group })
        await refresh()
      } catch (e) {
        setError(problem(e))
      } finally {
        setBusy(false)
      }
    }
  }
  return (
    <div className="j-gate">
      <Brand />
      <form className="card j-stack" onSubmit={enter}>
        {!code ? (
          <>
            <h1>워크숍 참여하기</h1>
            <label className="j-field">
              방 코드
              <input
                className="j-code"
                value={input}
                autoCapitalize="characters"
                autoComplete="off"
                maxLength={6}
                onChange={(e) => setInput(e.target.value.toUpperCase().trim())}
                placeholder="6자리 코드"
                required
              />
            </label>
            <button className="btn primary j-send" disabled={input.length !== 6}>
              다음
              <ArrowRight size={20} />
            </button>
          </>
        ) : (
          <>
            <div className="j-row">
              <a href="/join" className="j-link">
                방 코드 {code}
                <Pencil size={16} />
              </a>
              {info && <Practice room={info.room} />}
            </div>
            {info?.room.admission && !info.room.readOnly ? (
              <>
                <div>
                  <h1>모둠을 선택해 주세요</h1>
                  <p className="j-sub">{info.room.name}</p>
                </div>
                <div className="j-groups" role="radiogroup" aria-label="모둠 선택">
                  {Array.from({ length: info.groups }, (_, i) => i + 1).map((n) => (
                    <label key={n} className={group === n ? 'is-selected' : ''}>
                      <input
                        className="sr-only"
                        type="radio"
                        name="group"
                        checked={group === n}
                        onChange={() => setGroup(n)}
                      />
                      {n}모둠
                    </label>
                  ))}
                </div>
                <div className="j-anon">
                  <ShieldCheck size={21} />
                  <div>
                    <strong>이름 없이 참여하는 의견 조사</strong>
                    <p>학생이나 교직원의 실명은 적지 마세요. 참여 중에는 같은 브라우저를 사용해 주세요.</p>
                  </div>
                </div>
                <button type="submit" className="btn primary j-send" disabled={!group || busy}>
                  {busy ? '입장 중…' : '입장하기'}
                  <ArrowRight size={20} />
                </button>
              </>
            ) : info || error ? (
              <>
                <h1>{info ? '현재 입장이 닫혀 있어요' : '입장할 수 없어요'}</h1>
                <button className="btn" type="button" onClick={() => location.reload()}>
                  <RefreshCw size={18} />
                  다시 시도
                </button>
              </>
            ) : (
              <p role="status">워크숍을 확인하고 있습니다.</p>
            )}
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>
      <a className="j-link" href="/">
        처음으로
      </a>
    </div>
  )
}

function Recorder({ state, refresh }: { state: State; refresh: Live['refresh'] }) {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function claim(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api(state.room.code + '/recorder', { code: input })
      await refresh()
    } catch (e) {
      setError(problem(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="card j-box j-stack" onSubmit={claim}>
      <div>
        <h2>
          <UsersRound size={22} />
          {state.group}모둠과 함께 이야기해 보세요
        </h2>
        <p className="j-sub">모둠에서 정한 내용을 기록자 한 분이 대표로 제출합니다.</p>
      </div>
      <label className="j-field">
        기록자 코드
        <input
          inputMode="numeric"
          autoComplete="off"
          placeholder="진행자에게 받은 6자리"
          value={input}
          maxLength={6}
          onChange={(e) => setInput(e.target.value.replace(/\D/g, ''))}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="btn soft" disabled={busy || input.length !== 6}>
        <KeyRound size={19} />
        기록자 인증
      </button>
    </form>
  )
}

function GroupBoard({ state, pick }: { state: State; pick?: (entry: Entry) => void }) {
  const notes = state.notes.filter(
    (n) => n.activity === 'board' && n.group === state.group && n.status === 'approved',
  )
  return (
    <section className="j-group">
      <h2>
        <UsersRound size={22} />
        우리 모둠의 개인 제안 <span>{notes.length}</span>
      </h2>
      {!notes.length && <p className="j-sub">진행자가 승인한 우리 모둠의 의견이 여기에 표시됩니다.</p>}
      {notes.map((n) => (
        <div className="card j-box" key={n.id}>
          <div className="j-row">
            <span className="j-label">{n.category}</span>
            {pick && (
              <button className="j-link" type="button" onClick={() => pick({ fields: n.fields, slot: 0 })}>
                <FilePenLine size={18} />이 제안 선택
              </button>
            )}
          </div>
          <strong>{n.fields[0]}</strong>
          <p>{n.fields[1]}</p>
        </div>
      ))}
    </section>
  )
}

function VoteFields({
  activity: a,
  entry,
  patch,
}: {
  activity: Activity
  entry: Entry
  patch: (part: Partial<Entry>) => void
}) {
  const choices = entry.choices || []
  const multi = a.max > 1
  function choose(option: string, on: boolean) {
    const next = multi ? (on ? choices.filter((v) => v !== option) : [...choices, option]) : [option]
    patch({ choices: next, other: !a.source && next.includes('기타') ? entry.other : undefined })
  }
  return (
    <>
      <fieldset className="j-options">
        <legend>
          {multi ? '최대 ' + a.max + '개 선택' : '한 가지 선택'}
          <span>
            {choices.length} / {a.max}
          </span>
        </legend>
        {a.options.map((option) => {
          const on = choices.includes(option)
          return (
            <label className={on ? 'is-selected' : ''} key={option}>
              <input
                type={multi ? 'checkbox' : 'radio'}
                name="option"
                checked={on}
                disabled={multi && !on && choices.length >= a.max}
                onChange={() => choose(option, on)}
              />
              {option}
            </label>
          )
        })}
      </fieldset>
      {!a.source && choices.includes('기타') && (
        <Field label="기타 설명" value={entry.other || ''} set={(other) => patch({ other })} max={80} />
      )}
      <Field
        label="소수 의견"
        value={entry.minority || ''}
        set={(minority) => patch({ minority })}
        max={160}
        placeholder="따로 고려하면 좋을 점을 적어 주세요."
        optional
      />
    </>
  )
}

const fieldSpecs: Record<string, [string, number][]> = {
  note: [['한 줄 의견', 160]],
  poll: [['자유 의견', 160]],
  board: [
    ['제안', 80],
    ['학생에게 나타난 변화 또는 이유', 120],
  ],
  report: [
    ['핵심 제안', 120],
    ['근거', 160],
    ['내년 실행 방법', 160],
  ],
  sentence: [
    ['학생의 모습', 60],
    ['수업에서 실천할 일', 120],
  ],
  words: [['핵심 낱말', 12]],
  consult: [
    ['컨설팅 질문', 200],
    ['수정 전', 200],
    ['보완 내용', 200],
    ['공개수업 적용 방안', 200],
  ],
}

function Fields({
  state,
  entry,
  patch,
}: {
  state: State
  entry: Entry
  patch: (part: Partial<Entry>) => void
}) {
  const a = currentActivity(state)
  const stage = currentStage(state)
  const values = entry.fields || []
  const words = a.kind === 'words'
  if (a.kind === 'poll' && a.options.length >= 2)
    return <VoteFields activity={a} entry={entry} patch={patch} />
  const parts = stage.sentence?.split('___')
  return (
    <>
      {a.kind === 'poll' && (
        <p className="j-anon">일정안이 두 개 이상 준비되기 전에는 자유 의견을 받습니다.</p>
      )}
      {a.kind === 'board' && (
        <fieldset className="j-category">
          <legend>
            회고 영역 <small>개인 제안 {entry.slot + 1} / 3</small>
          </legend>
          <div>
            {stage.categories?.map((category, i) => {
              const Icon = [ArrowRight, CircleMinus, Repeat2, CirclePlus][i] ?? Check
              return (
                <label key={category} className={category === entry.category ? 'is-selected' : ''}>
                  <input
                    className="sr-only"
                    type="radio"
                    name="category"
                    checked={category === entry.category}
                    onChange={() => patch({ category })}
                  />
                  <Icon size={19} />
                  {category}
                </label>
              )
            })}
          </div>
        </fieldset>
      )}
      {a.kind === 'sentence' && parts && (
        <p className="j-sentence">
          {parts[0]}
          <strong>{values[0] || '___'}</strong>
          {parts[1]}
          <strong>{values[1] || '___'}</strong>
          {parts[2]}
        </p>
      )}
      {fieldSpecs[a.kind]?.map(([label, max], i) => (
        <Field
          label={label}
          key={label}
          value={values[i] || ''}
          max={max}
          word={words}
          rows={words ? 1 : ['note', 'poll'].includes(a.kind) ? 4 : 2}
          placeholder={words ? '공백 포함 12자 이내' : undefined}
          set={(text) => {
            const fields = [...values]
            fields[i] = text
            patch({ fields })
          }}
        />
      ))}
    </>
  )
}

function validate(a: Activity, entry: Entry) {
  if (a.kind === 'poll' && a.options.length >= 2) {
    if (!entry.choices?.length) return '보기를 선택해 주세요.'
    if (!a.source && entry.choices.includes('기타') && !entry.other?.trim()) return '기타 설명을 적어 주세요.'
    if ([...(entry.other || '')].length > 80 || [...(entry.minority || '')].length > 160)
      return '글자 수를 확인해 주세요.'
  } else {
    if (a.kind === 'board' && !entry.category) return '회고 영역을 하나 선택해 주세요.'
    for (const [i, [label, max]] of fieldSpecs[a.kind].entries()) {
      const value = entry.fields?.[i]
      if (!value?.trim()) return '‘' + label + '’ 항목을 작성해 주세요.'
      if ([...value].length > max) return '‘' + label + '’ 항목은 ' + max + '자까지 적을 수 있습니다.'
    }
  }
  return ''
}

// getRandomValues also works on a phone testing over a local HTTP connection.
function requestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  )
}

function ResponseForm({
  state,
  online,
  refresh,
}: {
  state: State
  online: boolean
  refresh: Live['refresh']
}) {
  const a = currentActivity(state)
  const key = storageKey(state.room.code, a.id)
  const isVote = a.kind === 'poll' && a.options.length >= 2
  const [draft, setDraft] = useState<Draft | null>(() => readDraft(key))
  const [editing, setEditing] = useState<Entry | null>(null)
  const [confirmed, setConfirmed] = useState<Entry | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  const entry = draft?.entry ?? editing ?? { slot: 0 }
  const saved: Entry[] = isVote
    ? state.ballot
      ? [{ ...state.ballot, slot: 0 }]
      : []
    : state.notes
        .filter((n) => n.activity === a.id && n.mine)
        .map(({ fields, slot, category }) => ({ fields, slot, ...(category ? { category } : {}) }))
  if (confirmed && !saved.some((item) => item.slot === confirmed.slot)) saved.push(confirmed)
  saved.sort((x, y) => x.slot - y.slot)
  const showForm = !!draft || !!editing || !saved.length
  function update(next: Draft | null) {
    saveDraft(key, next)
    setDraft(next)
    setError('')
  }
  function patch(part: Partial<Entry>) {
    const next = { ...entry, ...part }
    update(compact(next).trim() ? { title: a.title, entry: next } : null)
    setEditing(next)
  }
  function edit(next: Entry | null) {
    update(null)
    setEditing(next)
    requestAnimationFrame(() => {
      if (a.kind === 'report') form.current?.scrollIntoView({ block: 'start' })
      else window.scrollTo(0, 0)
    })
  }
  async function send(next: Draft) {
    if (locked.current || !next.pending) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      await api(state.room.code + '/submit', {
        activity: a.id,
        version: state.version,
        requestId: next.pending,
        ...next.entry,
      })
      // Only a server acknowledgement can clear a queued submission.
      if (readDraft(key)?.pending === next.pending) saveDraft(key, null)
      setDraft(null)
      setConfirmed(next.entry)
      setEditing(null)
      await refresh()
      window.scrollTo(0, 0)
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
        update({ title: next.title, entry: next.entry })
        setError(problem(e))
      }
      void refresh()
    } finally {
      locked.current = false
      setBusy(false)
    }
  }
  // Mounted only for the matching, open activity. A restored draft without a
  // pending request ID was never submitted and requires an explicit tap.
  useEffect(() => {
    if (online && draft?.pending) void send(draft)
  }, [online, draft?.pending])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (locked.current) return
    const cleaned =
      a.kind === 'words' ? { ...entry, fields: [normalizeWord(entry.fields?.[0] ?? '')] } : entry
    const message = validate(a, cleaned)
    if (message) {
      setError(message)
      const target =
        a.kind === 'board' && !entry.category
          ? '.j-category'
          : isVote && !entry.choices?.length
            ? '.j-options'
            : '[aria-invalid="true"], :invalid'
      form.current?.querySelector(target)?.scrollIntoView({ block: 'center' })
      return
    }
    const next = { title: a.title, entry: cleaned, pending: draft?.pending || requestId() }
    update(next)
    if (online) void send(next)
    else void refresh()
  }
  const addSlot = [0, 1, 2].find((slot) => !saved.some((e) => e.slot === slot))
  return (
    <>
      {a.kind === 'report' && showForm && (
        <GroupBoard
          state={state}
          pick={
            !busy
              ? (item) => {
                  patch({ fields: [item.fields![0], item.fields![1], entry.fields?.[2] || ''] })
                  form.current?.scrollIntoView({ block: 'start' })
                }
              : undefined
          }
        />
      )}
      {showForm ? (
        <form ref={form} className="j-response j-stack" onSubmit={submit} noValidate>
          <fieldset className="j-stack" disabled={busy}>
            <Fields state={state} entry={entry} patch={patch} />
            <small className="j-helper">
              <ShieldCheck size={18} />
              학생과 교직원의 실명은 적지 마세요.
            </small>
            {saved.length > 0 && (
              <button className="j-link" type="button" onClick={() => edit(null)}>
                작성 취소
              </button>
            )}
          </fieldset>
          <ActionBar>
            {(!online || (draft?.pending && !busy)) && (
              <div role="alert" className="j-retry">
                <span>연결 확인 중 · 아직 전송되지 않았습니다</span>
                <button
                  type="button"
                  className="j-link"
                  onClick={() => {
                    void refresh()
                    if (online && draft?.pending) void send(draft)
                  }}
                >
                  다시 시도
                </button>
              </div>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="btn primary j-send" disabled={busy}>
              {busy ? (
                <>
                  <LoaderCircle size={20} />
                  전송 중…
                </>
              ) : (
                <>
                  <Send size={20} />
                  {isVote ? '투표하기' : '의견 보내기'}
                </>
              )}
            </button>
          </ActionBar>
        </form>
      ) : (
        <section className="card j-box j-saved">
          <h2 role="status">
            <CheckCircle2 size={24} />
            저장됐습니다
          </h2>
          {saved.map((item) => (
            <div key={item.slot}>
              <p>{compact(item)}</p>
              <button className="j-link" type="button" onClick={() => edit(item)}>
                <Pencil size={17} />
                수정하기
              </button>
            </div>
          ))}
          {a.kind === 'board' && addSlot !== undefined && (
            <button type="button" className="btn soft" onClick={() => edit({ slot: addSlot })}>
              <CirclePlus size={19} />
              제안 더하기 ({saved.length}/3)
            </button>
          )}
        </section>
      )}
      {a.kind === 'board' && <GroupBoard state={state} />}
    </>
  )
}

function Next({ state }: { state: State }) {
  const a = currentActivity(state)
  const next =
    a.phase === 'waiting'
      ? a
      : state.activities
          .slice(state.activities.indexOf(a) + 1)
          .find((item) => !item.held && item.phase === 'waiting')
  const stage = state.config.stages.find((s) => s.id === next?.stage)
  return (
    <section className="card j-box j-next">
      <Clock3 size={24} />
      <div>
        {next && stage ? (
          <>
            <small>
              다음 일정 · {stage.start}–{stage.end}
            </small>
            <h2>{next.title}</h2>
            <p>진행자가 열면 자동으로 시작합니다.</p>
          </>
        ) : (
          <>
            <h2>참여해 주셔서 감사합니다</h2>
            <p>진행자가 공유하는 결과를 확인해 주세요.</p>
          </>
        )}
      </div>
    </section>
  )
}

function Workshop({ live, state }: { live: Live; state: State }) {
  const { remaining, online, refresh } = live
  const a = currentActivity(state)
  const stage = currentStage(state)
  const stages = state.config.stages
  const index = stages.indexOf(stage)
  const groupTool = a.kind === 'report' || a.kind === 'sentence'
  const readOnly = ['slides', 'compare', 'decision'].includes(a.kind)
  const activeForm = !readOnly && (!groupTool || !!state.recorder) && a.phase === 'open'
  const phase = {
    waiting: '대기 중',
    open: readOnly ? '자료 공유 중' : '입력 중',
    closed: '마감',
    published: '결과 공개',
  }[a.phase]
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [a.id, a.phase])
  return (
    <>
      <header className="j-header">
        <div className="j-shell">
          <div className="j-row">
            <div className="j-brand">
              <Brand />
              <span>
                · {index + 1}/{stages.length}
              </span>
            </div>
            <Practice room={state.room} />
          </div>
          <div className="j-row j-meta">
            <div>
              <strong>
                {state.group}모둠{state.recorder && ' 기록자'}
              </strong>
              <Connection online={online} />
            </div>
            <span className="j-time">
              <Clock3 size={17} />
              <span className="sr-only">남은 시간</span>
              <Timer ms={remaining} />
            </span>
          </div>
          <div className="j-steps" aria-hidden="true">
            {stages.map((s, i) => (
              <div className={i <= index ? 'is-done' : ''} key={s.id} />
            ))}
          </div>
        </div>
      </header>
      <main className={'j-shell j-body j-stack' + (activeForm ? ' j-has-action' : '')}>
        {!online && !activeForm && (
          <div className="j-notice j-row">
            <WifiOff size={18} />
            연결 확인 중
            <button type="button" className="j-link" onClick={refresh}>
              다시 시도
            </button>
          </div>
        )}
        <div aria-live="polite" className="j-question">
          <div className="j-row">
            <span>{a.title}</span>
            <span className="j-label">{phase}</span>
          </div>
          <h1>{displayQuestion(a) || stage.title}</h1>
        </div>
        <ArchivedDrafts state={state} activeForm={activeForm} />
        {a.phase === 'waiting' && <Next state={state} />}
        {a.phase !== 'waiting' &&
          (readOnly ? (
            <Materials state={state} activity={a} />
          ) : (
            <Reference key={'ref-' + a.id} state={state} />
          ))}
        {a.phase === 'open' && groupTool && !state.recorder && (
          <>
            <Recorder state={state} refresh={refresh} />
            {a.kind === 'report' && <GroupBoard state={state} />}
          </>
        )}
        {activeForm && <ResponseForm key={a.id} state={state} online={online} refresh={refresh} />}
        {a.phase === 'published' && <Results state={state} activity={a} />}
        {(a.phase === 'closed' || a.phase === 'published') && <Next state={state} />}
      </main>
    </>
  )
}

function Reference({ state }: { state: State }) {
  const a = currentActivity(state)
  const { survey, cases, currentVision, calendarProposals } = state.config
  const title =
    a.stage === 'survey' && survey.length
      ? '설문 결과'
      : a.stage === 'research' && cases
        ? '수업 사례'
        : a.stage === 'vision' && currentVision
          ? '현재 교육비전'
          : a.source === 'calendarProposals' && calendarProposals.length
            ? '학사일정 비교'
            : ''
  if (!title) return null
  return (
    <details className="card j-reference" open={a.source === 'calendarProposals'}>
      <summary>
        {title}
        <ChevronDown size={18} />
      </summary>
      <Materials state={state} activity={a} />
    </details>
  )
}

export default function Join({ code }: { code: string }) {
  const room = code.toUpperCase()
  const valid = /^[A-Z0-9]{6}$/.test(room)
  const live = useLive(room, 'join', valid)
  return (
    <div className="join">
      {live.state ? (
        <Workshop state={live.state} live={live} />
      ) : !valid || live.error ? (
        <Admission code={valid ? room : ''} refresh={live.refresh} />
      ) : (
        <div className="j-gate" role="status">
          <Brand />
          워크숍에 연결하고 있습니다.
        </div>
      )}
    </div>
  )
}
