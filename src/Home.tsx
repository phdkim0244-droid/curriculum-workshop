import { useState, type FormEvent } from 'react'
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  CalendarRange,
  ChartColumn,
  ChevronDown,
  CircleHelp,
  Clock3,
  Hash,
  Lightbulb,
  Monitor,
  ShieldCheck,
  UsersRound,
} from 'lucide-react'
import seed from '../shared/workshop.json'
import { Logo, Modal } from './ui'
import { api } from './api'
import './home.css'

const day =
  new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: seed.timezone,
  }).format(new Date(seed.date)) +
  ' (' +
  new Intl.DateTimeFormat('ko-KR', { weekday: 'short', timeZone: seed.timezone }).format(
    new Date(seed.date),
  ) +
  ')'
const icons = [ChartColumn, BookOpen, Lightbulb, CalendarRange]
const time = (s: string) => parseInt(s) * 60 + Number(s.slice(-2))
const start = seed.stages[0].start,
  end = seed.stages.at(-1)!.end

function Schedule() {
  const [selected, select] = useState('')
  return (
    <section className="home-schedule card">
      <div className="home-schedule-title">
        <h2>워크숍 일정</h2>
        <span>총 {time(end) - time(start)}분</span>
      </div>
      <ol>
        {seed.stages.map((stage, i) => {
          const Icon = icons[i]
          const open = stage.id === selected
          return (
            <li key={stage.id}>
              <button aria-expanded={open} onClick={() => select(open ? '' : stage.id)}>
                <span className={'program-icon prog-' + i}>
                  <Icon strokeWidth={2.1} />
                </span>
                <span className="program-time">
                  {stage.start} – {stage.end}
                </span>
                <span className="program-name">{stage.title}</span>
                <ChevronDown className="program-down" size={19} />
              </button>
              {open && <p>{stage.question}</p>}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
function Entry() {
  const [code, setCode] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!/^[0-9A-Z]{6}$/.test(code)) {
      setMessage('영문 또는 숫자로 6자리를 입력해 주세요.')
      return
    }
    setBusy(true)
    try {
      await api(code + '/info')
      location.assign('/join/' + code)
    } catch (e) {
      setMessage((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <section className="home-entry card">
      <h2>
        <UsersRound size={25} />
        워크숍 참여
      </h2>
      <p>진행자가 안내한 방 코드를 입력해 주세요.</p>
      <form onSubmit={submit}>
        <label>
          <Hash size={22} strokeWidth={2} />
          <input
            placeholder="방 코드 6자리"
            aria-label="방 코드 6자리"
            maxLength={6}
            value={code}
            aria-invalid={!!message}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase().replace(/\s/g, ''))
              setMessage('')
            }}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        {message && <div role="alert">{message}</div>}
        <button disabled={busy} className="btn primary">
          {busy ? '방 확인 중…' : '참여하기'}
          <ArrowRight size={21} />
        </button>
      </form>
      <div className="home-anon">
        <ShieldCheck size={18} />
        이름 없이 참여하는 의견 조사입니다.
      </div>
    </section>
  )
}
export default function Home() {
  const [guide, showGuide] = useState(false)
  return (
    <div className="home">
      <header className="home-header">
        <div className="home-wrap">
          <a href="/" className="brand">
            <Logo />
            {seed.school}
          </a>
          <nav>
            <button onClick={() => showGuide(true)} aria-label="이용 안내">
              <CircleHelp size={19} />
              <span>이용 안내</span>
            </button>
            <a className="btn" href="/host">
              <Monitor size={18} />
              진행자 화면
            </a>
          </nav>
        </div>
      </header>
      <main className="home-wrap">
        <section className="home-hero">
          <div className="home-landscape" />
          <div className="home-heading">
            <h1>
              {seed.title.split(' ')[0]} <span>{seed.title.split(' ')[1]}</span>
              <br />
              교육과정 워크숍
            </h1>
            <div className="home-meta">
              <span>
                <CalendarDays />
                {day}
              </span>
              <i />
              <span>
                <Clock3 />
                {start} – {end}
              </span>
            </div>
          </div>
        </section>
        <div className="home-panels">
          <Schedule />
          <Entry />
        </div>
      </main>
      {guide && (
        <Modal title="워크숍 이용 안내" close={() => showGuide(false)}>
          <ol className="home-guide">
            <li>전자칠판의 QR을 찍거나 방 코드 6자리를 입력하세요.</li>
            <li>앉아 계신 모둠을 선택하면 진행자가 여는 활동이 자동으로 표시됩니다.</li>
            <li>의견을 보낸 뒤 ‘저장됐습니다’를 확인해 주세요. 마감 전에는 수정할 수 있습니다.</li>
          </ol>
          <p className="muted">
            학생과 교직원의 실명은 적지 마세요. 이름 없이 참여하는 의견 조사로, 공식 선거나 출석 확인에는 쓰지
            않습니다. 같은 브라우저에서 계속 참여해 주세요.
          </p>
        </Modal>
      )}
    </div>
  )
}
