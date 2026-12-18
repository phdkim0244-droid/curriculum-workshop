import { useEffect, useRef, useState, type FormEvent } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import {
  ArrowLeft,
  ArrowRight,
  ArchiveRestore,
  Check,
  ChevronRight,
  ClipboardList,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  ListChecks,
  LockKeyhole,
  LogOut,
  Monitor,
  MonitorOff,
  Pause,
  Play,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Settings2,
  Square,
  Trash2,
  UserRoundCheck,
  UsersRound,
} from 'lucide-react'
import {
  currentActivity,
  currentStage,
  type Activity,
  type Mode,
  type Note,
  type Room,
  type State,
} from '../shared/model'
import { api, useLive } from './api'
import { Brand, Connection, Modal, noteText, Practice, Timer } from './ui'
import { joinURL, Projection } from './Screen'
import Settings, { type SettingsTab } from './Settings'
import { printSummary, saveXlsx } from './export'
import './host.css'

function Login({ done, message }: { done: () => void; message: string }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    try {
      await api('login', { password: new FormData(e.currentTarget).get('password') })
      done()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="simple host-login">
      <Brand />
      <form onSubmit={login} className="card">
        <div className="host-symbol">
          <LockKeyhole />
        </div>
        <h1>진행자 로그인</h1>
        <p className="muted">회차를 관리하고 워크숍을 진행하려면 관리자 비밀번호를 입력해 주세요.</p>
        <label>
          관리자 비밀번호
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            placeholder="비밀번호 입력"
            required
          />
        </label>
        {(error || message) && (
          <p role="alert" className="error">
            {error || message}
          </p>
        )}
        <button disabled={busy} className="btn primary">
          로그인 <ArrowRight size={19} />
        </button>
      </form>
      <a href="/" className="btn">
        <ArrowLeft size={18} />
        참여 화면으로 돌아가기
      </a>
    </main>
  )
}

const modeNames = { practice: '연습', live: '본행사', tuesday: '화요일 컨설팅' }
const names = { practice: '워크숍 연습', live: '강진중앙교육 2027 본행사', tuesday: '화요일 컨설팅' }
function RoomManager({ rooms }: { rooms: Room[] }) {
  const [restore, setRestore] = useState(false)
  const [mode, setMode] = useState<Mode>('practice')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    setBusy(true)
    try {
      const name = data.get('name')
      const room = restore
        ? await api<Room>('restore', { name, backup: JSON.parse(await (data.get('backup') as File).text()) })
        : await api<Room>('rooms', { name, mode, code: data.get('code') })
      location.assign('/host?room=' + room.code)
    } catch (e) {
      setError(e instanceof SyntaxError ? '백업 JSON 파일을 확인해 주세요.' : (e as Error).message)
      setBusy(false)
    }
  }
  return (
    <main className="room-manager">
      <div className="room-intro">
        <h1>워크숍 회차 관리</h1>
        <p className="muted">연습과 본행사의 참여 기록은 각각 저장됩니다.</p>
      </div>
      <div className="manager-columns">
        <section className="card">
          <h2>
            <ClipboardList />
            저장된 회차
          </h2>
          {!rooms.length && (
            <div className="host-empty">
              <ListChecks size={38} />새 회차를 만들면 이곳에 표시됩니다.
            </div>
          )}
          {rooms.map((r) => (
            <a key={r.code} className="room-link" href={'/host?room=' + r.code}>
              <div>
                <b>{r.name}</b> <Practice room={r} />
                <p>
                  {r.code} · {r.readOnly ? '백업 복원' : r.admission ? '입장 가능' : '입장 마감'}
                </p>
              </div>
              <ChevronRight />
            </a>
          ))}
        </section>
        <section className="card">
          <div className="manager-mode">
            <button
              aria-pressed={!restore}
              onClick={() => {
                setRestore(false)
                setError('')
              }}
            >
              <Plus />새 회차
            </button>
            <button
              aria-pressed={restore}
              onClick={() => {
                setRestore(true)
                setError('')
              }}
            >
              <ArchiveRestore />
              백업 복원
            </button>
          </div>
          <form key={String(restore)} onSubmit={create}>
            {restore ? (
              <>
                <p>기존 회차는 유지되며, 새 읽기 전용 회차로 복원합니다.</p>
                <label>
                  JSON 백업 파일
                  <input type="file" name="backup" accept=".json" required />
                </label>
              </>
            ) : (
              <label>
                회차 유형
                <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
                  {Object.entries(modeNames).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              회차명
              <input
                key={mode}
                name="name"
                defaultValue={restore ? '워크숍 복원본' : names[mode]}
                maxLength={80}
                required
              />
            </label>
            {!restore && (
              <label>
                방 코드 (선택)
                <input
                  name="code"
                  placeholder="비워 두면 무작위로 생성됩니다"
                  pattern="[a-zA-Z0-9]{6}"
                  maxLength={6}
                />
                <small>영문 또는 숫자 6자리</small>
              </label>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="btn primary" disabled={busy}>
              {restore ? '새 회차로 복원' : '회차 만들기'}
              <ArrowRight size={19} />
            </button>
          </form>
        </section>
      </div>
    </main>
  )
}

const phaseLabels = { waiting: '대기', open: '입력 중', closed: '마감', published: '공개' }
function Agenda({ s, move }: { s: State; move: (a: Activity) => void }) {
  const stage = currentStage(s)
  const [picked, setPicked] = useState(stage.id)
  useEffect(() => setPicked(stage.id), [stage.id])
  return (
    <nav className="card host-agenda">
      <h2>진행 순서</h2>
      {s.config.stages.map((st, i) => (
        <section key={st.id}>
          <button
            aria-expanded={picked === st.id}
            className={stage.id === st.id ? 'now' : ''}
            onClick={() => setPicked(st.id)}
          >
            <b>{i + 1}</b>
            <span>
              <small>
                {st.start} – {st.end}
              </small>
              {st.title}
            </span>
          </button>
          {st.id === picked && (
            <div>
              {s.activities
                .filter((a) => a.stage === picked)
                .map((a) => (
                  <button
                    key={a.id}
                    className={a.id === s.current ? 'active' : ''}
                    disabled={a.held || a.id === s.current}
                    onClick={() => move(a)}
                  >
                    {a.title}
                    <small>{a.held ? '보류' : phaseLabels[a.phase]}</small>
                  </button>
                ))}
            </div>
          )}
        </section>
      ))}
    </nav>
  )
}
type Perform = (action: string, params?: Record<string, unknown>) => Promise<any>
function Moderation({ s, perform }: { s: State; perform: Perform }) {
  const [status, set] = useState<Note['status']>('pending')
  const [filter, select] = useState('all')
  const notes = s.notes.filter((n) => filter === 'all' || n.activity === filter)
  return (
    <section className="card host-review">
      <div className="host-flex">
        <h2>의견 검토</h2>
        <select aria-label="활동별 의견 보기" value={filter} onChange={(e) => select(e.target.value)}>
          <option value="all">모든 활동</option>
          {s.activities.map((a) => (
            <option value={a.id} key={a.id}>
              {a.title}
            </option>
          ))}
        </select>
      </div>
      <div className="host-filter">
        {(['pending', 'approved', 'hidden'] as const).map((key) => (
          <button key={key} aria-pressed={status === key} onClick={() => set(key)}>
            {{ pending: '승인 대기', approved: '승인', hidden: '숨김' }[key]}{' '}
            {notes.filter((n) => n.status === key).length}
          </button>
        ))}
      </div>
      <p className="muted">
        승인한 개인 회고는 같은 모둠에만 보입니다. 그 외 의견은 승인 후 결과를 공개할 때 공유됩니다.
      </p>
      {!notes.some((n) => n.status === status) && <div className="host-empty">해당하는 의견이 없습니다.</div>}
      {notes
        .filter((n) => n.status === status)
        .map((n) => {
          const a = s.activities.find((a) => a.id === n.activity)!
          const mark = (status: string) => perform('moderate', { id: n.id, status })
          return (
            <article key={n.id}>
              <strong>
                {a.title} · {n.group}모둠 {n.category}
              </strong>
              <p>{noteText(n, a, s.config.stages.find((st) => st.id === a.stage)?.sentence)}</p>
              {!s.room.readOnly && (
                <div className="host-actions">
                  {status !== 'approved' && (
                    <button className="btn small soft" onClick={() => mark('approved')}>
                      <Check size={17} />
                      승인
                    </button>
                  )}
                  {status === 'hidden' ? (
                    <button className="btn small" onClick={() => mark('pending')}>
                      대기로 복원
                    </button>
                  ) : (
                    <button className="btn small" onClick={() => mark('hidden')}>
                      <EyeOff size={17} />
                      숨기기
                    </button>
                  )}
                </div>
              )}
            </article>
          )
        })}
    </section>
  )
}

function Dashboard({ code, expired }: { code: string; expired: () => void }) {
  const [view, setView] = useState<string>()
  const { state: raw, online, remaining, refresh, error } = useLive(code, 'host')
  const [tab, setTab] = useState<SettingsTab | null>(null)
  const [modal, open] = useState<'qr' | 'delete' | 'recorder' | null>(null)
  const [message, setMessage] = useState('')
  const [notice, notify] = useState('')
  const [confirmName, confirm] = useState('')
  const [recorder, setRecorder] = useState<{ group: number; code: string }>()
  const busy = useRef(false)
  useEffect(() => {
    if (error?.status === 401) expired()
  }, [error])
  useEffect(() => {
    const t = setTimeout(() => notify(''), 3500)
    return () => clearTimeout(t)
  }, [notice])
  const s =
    raw?.room.readOnly && view
      ? {
          ...raw,
          current: view,
          groupCounts: Array.from(
            { length: raw.config.groups },
            (_, i) => raw.notes.filter((n) => n.activity === view && n.group === i + 1).length,
          ),
        }
      : raw
  if (!s)
    return (
      <main className="simple">
        {error ? (
          <>
            <p>{error.message}</p>
            <button className="btn" onClick={refresh}>
              다시 시도
            </button>
            <a className="btn" href="/host">
              회차 목록
            </a>
          </>
        ) : (
          '회차를 불러오고 있습니다.'
        )}
      </main>
    )
  const a = currentActivity(s)
  const next = s.activities.slice(s.activities.indexOf(a) + 1).find((act) => !act.held)
  const room = s.room
  const locked = room.readOnly
  const control: Perform = async (action, params = {}) => {
    if (busy.current) throw Error('앞선 변경 사항을 반영하고 있습니다. 잠시 후 다시 시도해 주세요.')
    busy.current = true
    try {
      const res = await api(code + '/control', { activity: a.id, version: s.version, action, ...params })
      await refresh()
      return res
    } finally {
      busy.current = false
    }
  }
  async function handle(task: () => Promise<unknown>) {
    setMessage('')
    try {
      return await task()
    } catch (e) {
      setMessage((e as Error).message)
      await refresh()
    }
  }
  const perform: Perform = (action, params) => handle(() => control(action, params))
  const phase = (phase: string) => perform('phase', { phase })
  const move = (target: Activity) => {
    if (locked) {
      setView(target.id)
      return
    }
    if (
      a.phase === 'open' &&
      !window.confirm(
        '현재 활동을 마감하고 ‘' +
          target.title +
          '’ 활동으로 이동할까요? 마감하면 입력을 다시 열 수 없습니다.',
      )
    )
      return
    perform('move', { target: target.id, close: true })
  }
  function presentation() {
    const tab = window.open('about:blank', '_blank')
    if (tab) tab.opener = null
    handle(async () => {
      try {
        await api(code + '/screen', {})
        const path = '/screen/' + code
        if (tab) tab.location.replace(path)
        else window.location.assign(path)
      } catch (e) {
        tab?.close()
        throw e
      }
    })
  }
  function backup() {
    return handle(async () => {
      const data = await api(code + '/backup')
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      link.download = (room.mode === 'practice' ? '연습-' : '') + code + '-backup.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 5000)
    })
  }
  async function issue(group: number) {
    if (
      s!.recorderGroups?.includes(group) &&
      !window.confirm('기존 기록자 권한을 해제하고 코드를 교체할까요?')
    )
      return
    const res = await perform('issue', { group })
    if (res) {
      setRecorder({ group, code: res.code })
      open('recorder')
    }
  }
  const infoOnly = ['slides', 'compare', 'decision'].includes(a.kind)
  const approvedNotes = s.notes.filter((n) => n.status === 'approved' && n.activity !== 'board')
  const preview = { ...s, notes: approvedNotes, decisions: s.decisions.filter((d) => d.published) }
  return (
    <main className="host-room">
      <div className="host-flex host-title">
        <div>
          <a href="/host">
            <ArrowLeft size={16} /> 회차 목록
          </a>
          <h1>
            {room.name} <Practice room={room} />
          </h1>
        </div>
        <div className="host-actions">
          <Connection online={online} />
          {!locked && (
            <>
              <button className="btn" onClick={() => open('qr')}>
                <QrCode size={20} />
                {room.code}
              </button>
              <button className="btn primary" onClick={presentation}>
                <Monitor size={20} />
                발표 화면 열기
                <ExternalLink size={16} />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="host-tabs">
        <button aria-pressed={!tab} onClick={() => setTab(null)}>
          <Monitor size={20} />
          워크숍 진행
        </button>
        <button aria-pressed={!!tab} onClick={() => setTab('basic')}>
          <Settings2 size={20} />
          자료 및 설정
        </button>
      </div>
      {message && (
        <div className="host-alert" role="alert">
          {message}
          <button onClick={() => setMessage('')}>닫기</button>
        </div>
      )}
      {notice && (
        <div className="host-toast" role="status">
          {notice}
        </div>
      )}
      {tab ? (
        <Settings state={s} control={control} initialTab={tab} key={tab} />
      ) : (
        <>
          <div className="host-columns">
            <Agenda s={s} move={move} />
            <section className="card host-preview">
              <div className="host-flex">
                <h2>전자칠판 미리보기</h2>
                <span>
                  {a.title} · {phaseLabels[a.phase]}
                </span>
              </div>
              <Projection
                state={preview}
                remaining={remaining}
                online={online}
                preview
                changePage={locked ? undefined : (page) => perform('page', { page })}
              />
              <div className="host-flex host-toolbar">
                <span>
                  <UsersRound size={18} /> {s.participants}명 참여
                </span>
                {!locked && (
                  <button
                    className="btn small"
                    onClick={() => perform('admission', { enabled: !room.admission })}
                  >
                    {room.admission ? '입장 닫기' : '입장 열기'}
                  </button>
                )}
                {!locked && (
                  <button
                    className="btn small"
                    onClick={() =>
                      handle(async () => {
                        await api(code + '/screen/end', {})
                        notify('발표 세션을 종료했습니다.')
                      })
                    }
                  >
                    <MonitorOff size={16} />
                    발표 종료
                  </button>
                )}
              </div>
            </section>
            <section className="card host-controls">
              <h2>진행 제어</h2>
              <div className="host-timer">
                <Timer ms={remaining} />
                {!locked && (
                  <div className="host-actions">
                    <button
                      title={s.timer.end ? '일시정지' : '타이머 시작'}
                      className="btn small icon"
                      onClick={() => perform('timer', { op: s.timer.end ? 'pause' : 'start' })}
                    >
                      {s.timer.end ? <Pause size={17} /> : <Play size={17} />}
                    </button>
                    <button
                      className="btn small"
                      onClick={() => perform('timer', { op: 'extend', seconds: 60 })}
                    >
                      +1분
                    </button>
                    <button
                      className="btn small icon"
                      title="시간 초기화"
                      onClick={() => perform('timer', { op: 'reset' })}
                    >
                      <RotateCcw size={17} />
                    </button>
                  </div>
                )}
              </div>
              {locked ? (
                <p>복원한 회차입니다. 저장한 결과를 확인하거나 파일로 내려받을 수 있습니다.</p>
              ) : (
                <>
                  <button
                    className="btn primary"
                    disabled={a.phase !== 'waiting' || a.held}
                    onClick={() => phase('open')}
                  >
                    <Play size={18} />
                    {infoOnly ? '자료 공유 시작' : '입력 열기'}
                  </button>
                  <button className="btn" disabled={a.phase !== 'open'} onClick={() => phase('closed')}>
                    <Square size={17} />
                    마감
                  </button>
                  <button
                    className="btn soft"
                    disabled={a.phase !== 'closed'}
                    onClick={() => phase('published')}
                  >
                    <Eye size={18} />
                    결과 공개
                  </button>
                  <button className="btn" disabled={!next} onClick={() => next && move(next)}>
                    다음 활동
                    <ArrowRight size={18} />
                  </button>
                  {a.kind === 'poll' && a.phase === 'waiting' && (
                    <button className="host-hint" onClick={() => setTab('polls')}>
                      투표 보기 확인
                      <ChevronRight size={16} />
                    </button>
                  )}
                  {a.kind === 'decision' && (
                    <button className="host-hint" onClick={() => setTab('decisions')}>
                      후속 조치 정리
                      <ChevronRight size={16} />
                    </button>
                  )}
                </>
              )}
            </section>
          </div>
          <div className="host-below">
            <div className="host-left">
              <section className="card host-status">
                <div className="host-flex">
                  <h2>제출 현황</h2>
                  <b>
                    {a.title} {s.counts[a.id] || 0}건
                  </b>
                </div>
                {!locked && (
                  <>
                    <p className="muted">
                      {s.groupCounts.filter((x) => x > 0).length} / {s.config.groups}모둠 제출
                    </p>
                    <div className="host-group-grid">
                      {s.groupCounts.map((n, i) => (
                        <div key={i} className={n ? 'submitted' : ''}>
                          <span>{i + 1}모둠</span>
                          <strong>{n}건</strong>
                        </div>
                      ))}
                    </div>
                  </>
                )}
                {!locked && s.room.mode !== 'tuesday' && (
                  <details>
                    <summary>
                      <KeyRound size={18} /> 기록자 코드 발급 · 교체
                    </summary>
                    <p className="muted">해당 모둠의 기록자 한 명에게만 전달해 주세요.</p>
                    <div className="host-actions">
                      {s.groupCounts.map((_, i) => (
                        <button key={i} className="btn small" onClick={() => issue(i + 1)}>
                          {i + 1}모둠 {s.recorderGroups?.includes(i + 1) ? '교체' : '발급'}
                        </button>
                      ))}
                    </div>
                  </details>
                )}
              </section>
              <section className="card host-files">
                <h2>결과 저장</h2>
                {s.activities.some(
                  (item) => item.phase !== 'published' && item.kind === 'poll' && s.counts[item.id] > 0,
                ) && (
                  <p className="muted">
                    공개 전 투표의 득표수는 저장되지 않습니다. 공개 후 파일을 저장해 주세요.
                  </p>
                )}
                <div className="host-actions">
                  <button className="btn soft" onClick={() => handle(() => saveXlsx(s))}>
                    <FileSpreadsheet size={18} />
                    XLSX 저장
                  </button>
                  <button className="btn" onClick={() => printSummary(s)}>
                    <Printer size={18} />
                    A4 요약 인쇄
                  </button>
                  <button className="btn" onClick={backup}>
                    <Download size={18} />
                    JSON 백업
                  </button>
                </div>
              </section>
            </div>
            <Moderation s={s} perform={perform} />
          </div>
          <button
            className="host-delete"
            onClick={() => {
              confirm('')
              open('delete')
            }}
          >
            <Trash2 size={17} />
            회차 삭제
          </button>
        </>
      )}
      {modal === 'qr' && (
        <Modal title="참여용 QR" close={() => open(null)}>
          <div className="host-qr">
            <Practice room={room} />
            <QRCodeSVG value={joinURL(code)} marginSize={4} size={256} />
            <h2>{code}</h2>
            <a href={'/join/' + code} target="_blank" rel="noopener">
              {joinURL(code)}
            </a>
            {['localhost', '127.0.0.1', '0.0.0.0'].includes(location.hostname) && (
              <p className="error">
                이 주소는 다른 기기에서 열 수 없습니다. 학교망 IP 주소로 진행자 화면에 다시 접속해 주세요.
              </p>
            )}
          </div>
        </Modal>
      )}
      {modal === 'recorder' && recorder && (
        <Modal
          title={recorder.group + '모둠 기록자 코드'}
          close={() => {
            open(null)
            setRecorder(undefined)
          }}
        >
          <div className="host-qr">
            <UserRoundCheck size={32} />
            <h2>{recorder.code}</h2>
            <p>한 번만 표시됩니다. 기록자 한 명에게만 알려 주세요.</p>
          </div>
        </Modal>
      )}
      {modal === 'delete' && (
        <Modal title="회차를 삭제할까요?" close={() => open(null)}>
          <div className="host-erase">
            <p>
              응답과 설정을 지우면 되돌릴 수 없습니다. 먼저 백업하고 회차명 <b>{room.name}</b>을 정확하게
              입력해 주세요.
            </p>
            <button className="btn" onClick={backup}>
              <Download size={18} />
              JSON 백업
            </button>
            <input
              aria-label="삭제할 회차명"
              value={confirmName}
              onChange={(e) => confirm(e.target.value)}
              placeholder="회차명 다시 입력"
            />
            {message && <p className="error">{message}</p>}
            <button
              className="btn danger"
              disabled={confirmName !== room.name}
              onClick={() =>
                handle(async () => {
                  await api(code + '/delete', { name: confirmName })
                  location.assign('/host')
                })
              }
            >
              모든 자료 삭제
            </button>
          </div>
        </Modal>
      )}
    </main>
  )
}

export default function Host() {
  const [rooms, update] = useState<Room[] | null>()
  const [message, setMessage] = useState('')
  const code = new URLSearchParams(location.search).get('room') || ''
  async function load() {
    try {
      update((await api<{ rooms: Room[] }>('rooms')).rooms)
    } catch (e) {
      if ((e as any).status !== 401) setMessage((e as Error).message)
      update(null)
    }
  }
  useEffect(() => {
    load()
  }, [])
  if (rooms === undefined) return <div className="loader">진행자 권한을 확인하고 있습니다.</div>
  if (!rooms) return <Login done={load} message={message} />
  return (
    <div className="host">
      <header className="host-nav">
        <div>
          <Brand />
          <span>진행자</span>
          <button
            onClick={async () => {
              try {
                await api('logout', {})
                update(null)
              } catch {
                window.alert('연결을 확인한 후 다시 시도해 주세요.')
              }
            }}
          >
            <LogOut size={17} />
            로그아웃
          </button>
        </div>
      </header>
      {code && /^[A-Z0-9]{6}$/.test(code) ? (
        <Dashboard code={code} expired={() => update(null)} />
      ) : (
        <RoomManager rooms={rooms} />
      )}
    </div>
  )
}
