import { QRCodeSVG } from 'qrcode.react'
import { Clock3, UsersRound, ScanLine } from 'lucide-react'
import { currentActivity, currentStage, type State } from '../shared/model'
import { useLive } from './api'
import { Connection, PageControl, displayQuestion, Logo, Materials, Practice, Results, Timer } from './ui'
import './screen.css'

export function joinURL(code: string) {
  return location.origin + '/join/' + code
}
const phases = { waiting: '대기 중', open: '입력 중', closed: '마감', published: '결과 공개' }
export function Projection({
  state: s,
  online,
  remaining,
  preview = false,
  changePage,
}: {
  state: State
  online: boolean
  remaining: number
  preview?: boolean
  changePage?: (page: number) => void
}) {
  const a = currentActivity(s)
  const stage = currentStage(s)
  const wait = a.phase === 'waiting'
  const voting = a.kind === 'poll' && a.options.length >= 2
  const materialOnly = ['slides', 'compare'].includes(a.kind)
  const count = s.counts[a.id] || 0
  const showResults = a.phase === 'published' && !materialOnly
  const question = displayQuestion(a)
  const url = joinURL(s.room.code)
  return (
    <PageControl.Provider value={{ page: s.page || 0, change: changePage, preview }}>
      <div className={'projection' + (preview ? ' preview' : '')}>
        <div className={'projector' + (wait ? ' waiting' : '')}>
          <header>
            <span>
              <Logo />
              {s.config.title} <Practice room={s.room} />
            </span>
            <Connection online={online} />
          </header>
          <main>
            <div className="proj-main" key={s.current + a.phase}>
              <div className="proj-step">
                <span>
                  {s.config.stages.indexOf(stage) + 1} / {s.config.stages.length}
                </span>
                {a.title}
                <span>{materialOnly && a.phase === 'open' ? '자료 공유 중' : phases[a.phase]}</span>
              </div>
              <h1>
                {wait && a.id === 'slides' ? (
                  <>
                    교육과정 워크숍에
                    <br />
                    오신 것을 환영합니다
                  </>
                ) : (
                  question
                )}
              </h1>
              {wait ? (
                <div className="proj-welcome">
                  <p>
                    {s.room.admission
                      ? '휴대전화로 QR을 스캔하고 모둠을 골라 주세요.'
                      : '지금은 새로 입장할 수 없습니다.'}
                  </p>
                  <div>
                    <ScanLine />방 코드 <strong>{s.room.code}</strong>
                  </div>
                  <p>{url}</p>
                </div>
              ) : showResults ? (
                <Results state={s} activity={a} screen key={a.id + 'r'} />
              ) : voting ? (
                <div className="proj-count">
                  <b>{count}명</b> 투표 완료
                </div>
              ) : (
                <>
                  <Materials state={s} activity={a} screen key={a.id} />
                  {!materialOnly && a.kind !== 'decision' && (
                    <div className="proj-count">
                      <b>{count}건</b> 제출 완료
                    </div>
                  )}
                </>
              )}
            </div>
            <aside>
              <div className="proj-stats">
                <div>
                  <span>
                    <UsersRound />
                    참여 인원
                  </span>
                  <b>{s.participants}명</b>
                </div>
                <div>
                  <span>
                    <Clock3 />
                    남은 시간
                  </span>
                  <Timer ms={remaining} />
                </div>
              </div>
              <div className="proj-qr">
                {s.room.admission && (
                  <QRCodeSVG value={url} title="참여 주소 QR" marginSize={4} level="M" size={360} />
                )}
                {!wait && <strong>{s.room.admission ? s.room.code : '입장 마감'}</strong>}
              </div>
            </aside>
          </main>
        </div>
      </div>
    </PageControl.Provider>
  )
}
export default function Screen({ code }: { code: string }) {
  const { state, online, remaining, error, refresh } = useLive(code, 'screen')
  if (!state)
    return (
      <div className="simple">
        <div className="card">
          <Logo />
          <h1>워크숍 발표 화면</h1>
          <p>
            {error
              ? error.status
                ? '발표 화면 이용 권한이 필요합니다. 진행자에게 화면 열기를 요청해 주세요.'
                : '연결 확인 중'
              : '발표 화면을 준비하고 있습니다.'}
          </p>
          {error && (
            <button className="btn" onClick={refresh}>
              다시 시도
            </button>
          )}
        </div>
      </div>
    )
  return <Projection state={state} online={online} remaining={remaining} />
}
