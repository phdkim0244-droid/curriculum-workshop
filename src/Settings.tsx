import type { Activity, Config, Decision, Proposal, State } from '../shared/model'
import { useState, type FormEvent, type ReactNode } from 'react'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  CalendarDays,
  Check,
  ClipboardCheck,
  LockKeyhole,
  PenLine,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
  Vote,
} from 'lucide-react'
import SurveyEditor from './SurveyEditor'
import { wordCounts } from './ui'
import './settings.css'

// Polling may replace the room object while a form is open. Keep local input
// until acknowledged and compare only the part this form is going to write.
function useDraft<T>(source: T, save: (value: T) => Promise<unknown>) {
  const [draft, setDraft] = useState<{ value: T; original: string }>()
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')
  const snapshot = JSON.stringify(source)
  const changed = !!draft && snapshot !== JSON.stringify(draft.value)
  const conflict = changed && draft.original !== snapshot && !busy
  function update(value: T) {
    setDraft(
      JSON.stringify(value) === snapshot ? undefined : { value, original: draft?.original ?? snapshot },
    )
    setError('')
    setSaved('')
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!draft || busy || conflict || !changed) return
    setBusy(true)
    setError('')
    try {
      await save(draft.value)
      setDraft(undefined)
      setSaved(new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }))
    } catch (err) {
      setError(err instanceof Error ? err.message : '저장할 수 없습니다. 연결을 확인하고 다시 시도해 주세요.')
    } finally {
      setBusy(false)
    }
  }
  return {
    value: draft ? draft.value : source,
    update,
    changed,
    conflict,
    busy,
    saved,
    error,
    submit,
    reset: () => update(source),
  }
}

type DraftState = Omit<ReturnType<typeof useDraft>, 'value' | 'update'>

function Editor({
  state,
  label,
  children,
  locked = false,
}: {
  state: DraftState
  label: string
  children: ReactNode
  locked?: boolean
}) {
  return (
    <form className="setup-form" onSubmit={state.submit}>
      <fieldset disabled={locked || state.busy}>{children}</fieldset>
      {!locked && (
        <div className="setup-save">
          {(state.conflict || state.error) && (
            <p className="setup-error" role="alert">
              <AlertCircle size={18} />
              {state.conflict
                ? '다른 화면에서 이 자료를 수정했습니다. 변경 취소 후 최신 자료를 확인해 주세요.'
                : state.error}
            </p>
          )}
          <span role="status">
            {state.saved && (
              <>
                <Check size={17} /> {state.saved} 저장 완료
              </>
            )}
          </span>
          {state.changed && (
            <button type="button" onClick={state.reset} disabled={state.busy}>
              변경 취소
            </button>
          )}
          <button
            type="submit"
            className="setup-primary"
            disabled={state.busy || state.conflict || !state.changed}
          >
            <Save size={18} />
            {state.busy ? '저장 중…' : label}
          </button>
        </div>
      )}
    </form>
  )
}

function replaceAt<T>(values: T[], index: number, item: T) {
  return values.map((value, i) => (index === i ? item : value))
}

function move<T>(values: T[], index: number, step: number) {
  const result = values.slice()
  result.splice(index + step, 0, ...result.splice(index, 1))
  return result
}

function MoveButtons({
  name,
  first,
  last,
  onMove,
  onRemove,
}: {
  name: string
  first: boolean
  last: boolean
  onMove: (step: number) => void
  onRemove?: () => void
}) {
  return (
    <div className="setup-tools">
      <button
        type="button"
        aria-label={name + ' 위로'}
        title="위로"
        disabled={first}
        onClick={() => onMove(-1)}
      >
        <ArrowUp size={18} />
      </button>
      <button
        type="button"
        aria-label={name + ' 아래로'}
        title="아래로"
        disabled={last}
        onClick={() => onMove(1)}
      >
        <ArrowDown size={18} />
      </button>
      {onRemove && (
        <button
          type="button"
          className="setup-remove"
          aria-label={name + ' 삭제'}
          title="삭제"
          onClick={onRemove}
        >
          <Trash2 size={17} />
        </button>
      )}
    </div>
  )
}

function Heading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="setup-heading">
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  )
}

const sections = [
  { key: 'basic', title: '기본 설정', icon: SlidersHorizontal },
  { key: 'survey', title: '설문 집계', icon: BarChart3 },
  { key: 'vision', title: '연구학교·비전', icon: PenLine },
  { key: 'calendar', title: '학사일정', icon: CalendarDays },
  { key: 'polls', title: '투표 안건', icon: Vote },
  { key: 'decisions', title: '후속 조치', icon: ClipboardCheck },
] as const

export type SettingsTab = (typeof sections)[number]['key']
type Props = {
  state: State
  control: (action: string, params?: Record<string, unknown>) => Promise<unknown>
  initialTab?: SettingsTab
}
type ConfigProps = { state: State; apply: (patch: Partial<Config>) => Promise<unknown> }

export default function Settings({ state, control, initialTab = 'basic' }: Props) {
  const [tab, setTab] = useState<SettingsTab>(initialTab)
  const apply = (patch: Partial<Config>) => control('config', { patch })
  const visible =
    state.room.mode === 'tuesday'
      ? sections.filter((s) => s.key === 'basic' || s.key === 'decisions')
      : sections
  const selected = visible.find((s) => s.key === tab)?.key ?? 'basic'
  // Keep in-progress edits when a host checks a different section.
  return (
    <div className="setup" key={state.room.code}>
      <nav className="setup-nav" aria-label="워크숍 준비">
        {visible.map(({ key, title, icon: Icon }) => (
          <button key={key} type="button" aria-pressed={selected === key} onClick={() => setTab(key)}>
            <Icon size={19} />
            {title}
          </button>
        ))}
      </nav>
      {state.room.readOnly && (
        <p className="setup-info">
          <LockKeyhole size={18} />
          복원한 회차입니다. 자료를 읽을 수만 있습니다.
        </p>
      )}
      <div className="setup-pages">
        {visible.map(({ key, title }) => (
          <section key={key} aria-label={title} hidden={selected !== key}>
            {key === 'basic' && <Basics state={state} apply={apply} />}
            {key === 'survey' && (
              <fieldset disabled={state.room.readOnly}>
                <SurveyEditor rows={state.config.survey} onSave={(survey) => apply({ survey })} />
              </fieldset>
            )}
            {key === 'vision' && <MaterialsEditor state={state} apply={apply} />}
            {key === 'calendar' && <Calendar state={state} apply={apply} />}
            {key === 'polls' && <Agenda state={state} control={control} />}
            {key === 'decisions' && <Agenda state={state} control={control} decisions />}
          </section>
        ))}
      </div>
    </div>
  )
}

function Basics({ state, apply }: ConfigProps) {
  const { config } = state
  const form = useDraft({ groups: config.groups, stages: config.stages }, (value) =>
    apply(value.groups === config.groups ? { stages: value.stages } : value),
  )
  const { groups, stages } = form.value
  return (
    <>
      <Heading title="모둠과 단계별 질문">
        {config.school} · {config.date} · {stages[0]?.start}–{stages.at(-1)?.end}
      </Heading>
      <Editor state={form} label="기본 설정 저장" locked={state.room.readOnly}>
        <div className="setup-groups">
          <label>
            모둠 수
            <input
              required
              type="number"
              disabled={!!state.participants}
              min={1}
              max={30}
              inputMode="numeric"
              value={groups || ''}
              onChange={(e) => form.update({ groups: Number(e.target.value), stages })}
            />
          </label>
          <p>
            {state.participants
              ? '이미 입장한 참여자가 있어 모둠 수를 변경할 수 없습니다.'
              : '참여자가 입장할 때 소속 모둠을 선택합니다. 1~30개의 모둠을 운영할 수 있습니다.'}
          </p>
        </div>
        <div className="setup-grid">
          {stages.map((stage, i) => {
            const editStage = (delta: Partial<typeof stage>) =>
              form.update({
                groups,
                stages: replaceAt(stages, i, { ...stage, ...delta }),
              })
            return (
              <div className="setup-block" key={stage.id}>
                <strong className="setup-order">
                  {i + 1}단계{' '}
                  <span>
                    {stage.start}–{stage.end}
                  </span>
                </strong>
                <label>
                  단계 이름
                  <input
                    required
                    maxLength={80}
                    value={stage.title}
                    onChange={(e) => editStage({ title: e.target.value })}
                  />
                </label>
                <label>
                  질문
                  <textarea
                    required
                    rows={3}
                    maxLength={240}
                    value={stage.question}
                    onChange={(e) => editStage({ question: e.target.value })}
                  />
                </label>
                {stage.sentence !== undefined && (
                  <label>
                    목표 문장 틀
                    <textarea
                      required
                      rows={2}
                      maxLength={240}
                      value={stage.sentence}
                      onChange={(e) => editStage({ sentence: e.target.value })}
                    />
                    <small>기록자가 채울 빈칸 두 곳을 각각 밑줄 세 개(___)로 표시해 주세요.</small>
                  </label>
                )}
              </div>
            )
          })}
        </div>
      </Editor>
    </>
  )
}

function MaterialsEditor({ state: { config, room }, apply }: ConfigProps) {
  const form = useDraft({ cases: config.cases, currentVision: config.currentVision }, apply)
  return (
    <>
      <Heading title="연구학교 사례와 현행 교육비전">
        해당 단계에서 함께 읽을 자료입니다. 학생이나 교직원의 실명을 적지 마세요.
      </Heading>
      <Editor state={form} label="발표 자료 저장" locked={room.readOnly}>
        <label>
          연구학교 수업 장면
          <textarea
            rows={5}
            maxLength={800}
            value={form.value.cases}
            placeholder="HTHT 수업, 학생 성찰, 수업 나눔 등에서 직접 관찰한 장면을 적어 주세요."
            onChange={(e) => form.update({ ...form.value, cases: e.target.value })}
          />
        </label>
        <label>
          현행 교육비전
          <textarea
            rows={3}
            maxLength={800}
            value={form.value.currentVision}
            placeholder="현재 학교 교육비전 문구를 입력해 주세요."
            onChange={(e) => form.update({ ...form.value, currentVision: e.target.value })}
          />
        </label>
      </Editor>
    </>
  )
}

type CalendarDraft = Omit<Proposal, 'vacation' | 'holidays'> & { periods: string[][]; holidays: string[] }

function fromProposal({ vacation, holidays, ...rest }: Proposal): CalendarDraft {
  return {
    ...rest,
    periods: vacation.split(/\s*,\s*/).map((range) => range.split(/\s*~\s*/)),
    holidays: holidays ? holidays.split(/\s*,\s*/) : [],
  }
}

function Calendar({ state, apply }: ConfigProps) {
  const locked =
    state.room.readOnly || state.activities.some((a) => a.source === 'calendarProposals' && a.started)
  const form = useDraft(state.config.calendarProposals.map(fromProposal), (drafts) => {
    if (new Set(drafts.map((p) => p.name.trim())).size !== drafts.length) {
      throw new Error('각 안을 구분할 수 있도록 다른 이름을 사용해 주세요.')
    }
    const calendarProposals = drafts.map(({ periods, holidays, ...rest }) => ({
      ...rest,
      vacation: periods.map((range) => range.join(' ~ ')).join(', '),
      holidays: holidays.join(', '),
    }))
    return apply({ calendarProposals })
  })
  const plans = form.value
  return (
    <>
      <Heading title={`학사일정 비교안 · ${plans.length}개`}>
        {locked
          ? '저장된 학사일정 비교안입니다.'
          : plans.length < 2
            ? '비교안이 2개 미만이면 투표 대신 자유 의견을 받습니다.'
            : '저장하면 각 안의 이름이 학사일정 투표의 보기가 됩니다. 의견 조사를 시작하면 수정할 수 없습니다.'}
      </Heading>
      <Editor state={form} label="학사일정 저장" locked={locked}>
        <div className="setup-grid">
          {plans.map((plan, i) => {
            const patch = (delta: Partial<CalendarDraft>) =>
              form.update(replaceAt(plans, i, { ...plan, ...delta }))
            return (
              <div className="setup-block" key={i}>
                <div className="setup-row">
                  <strong className="setup-order">{i + 1}안</strong>
                  {!locked && (
                    <MoveButtons
                      name={`${i + 1}안`}
                      first={i === 0}
                      last={i === plans.length - 1}
                      onMove={(step) => form.update(move(plans, i, step))}
                      onRemove={() => form.update(plans.filter((_, idx) => i !== idx))}
                    />
                  )}
                </div>
                <label>
                  안 이름
                  <input
                    required
                    maxLength={60}
                    value={plan.name}
                    onChange={(e) => patch({ name: e.target.value })}
                  />
                </label>
                <div className="setup-dates">
                  <div className="setup-row">
                    <strong>방학 기간</strong>
                    {!locked && plan.periods.length < 6 && (
                      <button type="button" onClick={() => patch({ periods: [...plan.periods, ['', '']] })}>
                        <Plus size={16} />
                        기간 추가
                      </button>
                    )}
                  </div>
                  {plan.periods.map(([start, end], j) => {
                    const name = `${i + 1}안 방학 ${j + 1}`
                    return (
                      <div className="setup-date" key={j}>
                        <input
                          type="date"
                          required
                          aria-label={name + ' 시작일'}
                          value={start}
                          onChange={(e) =>
                            patch({ periods: replaceAt(plan.periods, j, [e.target.value, end]) })
                          }
                        />
                        <span>~</span>
                        <input
                          type="date"
                          required
                          aria-label={name + ' 종료일'}
                          value={end}
                          min={start}
                          onChange={(e) =>
                            patch({ periods: replaceAt(plan.periods, j, [start, e.target.value]) })
                          }
                        />
                        {!locked && plan.periods.length > 1 && (
                          <button
                            type="button"
                            className="setup-remove"
                            aria-label={name + ' 삭제'}
                            onClick={() => patch({ periods: plan.periods.filter((_, idx) => idx !== j) })}
                          >
                            <Trash2 size={17} />
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
                <div className="setup-dates">
                  <div className="setup-row">
                    <strong>재량휴업일</strong>
                    {!locked && plan.holidays.length < 13 && (
                      <button type="button" onClick={() => patch({ holidays: [...plan.holidays, ''] })}>
                        <Plus size={16} />
                        날짜 추가
                      </button>
                    )}
                  </div>
                  {!plan.holidays.length && <small>없음</small>}
                  {plan.holidays.map((day, j) => {
                    const name = `${i + 1}안 재량휴업일 ${j + 1}`
                    return (
                      <div className="setup-date" key={j}>
                        <input
                          type="date"
                          required
                          aria-label={name}
                          value={day}
                          onChange={(e) => patch({ holidays: replaceAt(plan.holidays, j, e.target.value) })}
                        />
                        {!locked && (
                          <button
                            type="button"
                            className="setup-remove"
                            aria-label={name + ' 삭제'}
                            onClick={() => patch({ holidays: plan.holidays.filter((_, idx) => idx !== j) })}
                          >
                            <Trash2 size={17} />
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
                <label>
                  검토한 수업일수 (수동 입력)
                  <input
                    required
                    type="number"
                    min={1}
                    max={365}
                    inputMode="numeric"
                    value={plan.days || ''}
                    onChange={(e) => patch({ days: Number(e.target.value) })}
                  />
                </label>
                <label>
                  장점
                  <textarea
                    required
                    rows={2}
                    maxLength={240}
                    value={plan.pros}
                    onChange={(e) => patch({ pros: e.target.value })}
                  />
                </label>
                <label>
                  유의점
                  <textarea
                    required
                    rows={2}
                    maxLength={240}
                    value={plan.cautions}
                    onChange={(e) => patch({ cautions: e.target.value })}
                  />
                </label>
              </div>
            )
          })}
        </div>
        {!locked && plans.length < 10 && (
          <button
            type="button"
            className="setup-add"
            onClick={() =>
              form.update([
                ...plans,
                {
                  name: '',
                  periods: [['', '']],
                  holidays: [],
                  days: 0,
                  pros: '',
                  cautions: '',
                },
              ])
            }
          >
            <Plus size={18} />
            비교안 추가
          </button>
        )}
      </Editor>
    </>
  )
}

type AgendaProps = Props & { decisions?: boolean }
type ItemProps = Props & { item: Activity }
const phaseTitle = { waiting: '대기', open: '입력 중', closed: '마감', published: '공개' }

function Agenda({ state, control, decisions }: AgendaProps) {
  const items = state.activities.filter((a) =>
    decisions ? !['decision', 'slides', 'compare'].includes(a.kind) : a.kind === 'poll',
  )
  const [choice, setChoice] = useState<string>()
  const active = items.find((a) => a.id === (choice ?? state.current)) ?? items[0]
  const label = (a: Activity) => {
    if (decisions) {
      const decision = state.decisions.find((d) => d.activity === a.id)
      return (decision?.status ?? '미정리') + (decision?.published ? ' · 공개' : '')
    }
    return a.held ? '보류' : phaseTitle[a.phase]
  }
  if (!active) return null

  return (
    <>
      {decisions ? (
        <Heading title="안건별 후속 조치">
          최다 득표 안은 자동으로 확정되지 않습니다. 협의한 내용을 기록하고 공유할 항목만 공개해 주세요.
        </Heading>
      ) : (
        <Heading title="투표 안건과 진행 순서">
          개시 전에 보기와 질문을 확인해 주세요. 보류한 안건은 다음 활동으로 넘어갈 때 건너뜁니다.
        </Heading>
      )}
      <div className="setup-agenda">
        <div className="setup-index">
          {items.map((item, i) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={active.id === item.id}
              onClick={() => setChoice(item.id)}
            >
              <span>
                {i + 1}. {item.title}
              </span>
              <small>{label(item)}</small>
            </button>
          ))}
        </div>
        <select
          aria-label={decisions ? '정리할 안건' : '편집할 투표 안건'}
          value={active.id}
          onChange={(e) => setChoice(e.target.value)}
        >
          {items.map((item, i) => (
            <option key={item.id} value={item.id}>
              {i + 1}. {item.title} · {label(item)}
            </option>
          ))}
        </select>
        <div className="setup-detail">
          {items.map((item) => (
            <div key={item.id} hidden={active.id !== item.id}>
              {decisions ? (
                <FollowUp state={state} item={item} control={control} />
              ) : (
                <Poll state={state} item={item} control={control} />
              )}
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

function Poll({ state, control, item }: ItemProps) {
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = state.room.readOnly || item.started
  const dates = item.source === 'calendarProposals'
  const words = item.source === 'selectedWords'
  const order = state.activities.filter((a) => a.stage === 'calendar' && a.kind === 'poll').map((a) => a.id)
  const index = order.indexOf(item.id)
  const form = useDraft({ question: item.question, options: item.options, max: item.max }, (value) => {
    const params = dates ? { question: value.question } : value
    return control('poll', { target: item.id, ...params })
  })
  const { options, max, question } = form.value
  const updateOptions = (next: string[]) => form.update({ ...form.value, options: next })
  async function send(action: string, params: Record<string, unknown>, success: string) {
    if (busy || form.busy) return
    setBusy(true)
    setNotice('')
    setError('')
    try {
      await control(action, params)
      setNotice(success)
    } catch (e) {
      setError(e instanceof Error ? e.message : '변경하지 못했습니다. 다시 시도해 주세요.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="setup-row setup-item">
        <h4>{item.title}</h4>
        {!state.room.readOnly && (
          <fieldset disabled={busy || form.busy} className="setup-tools">
            {index !== -1 && (
              <MoveButtons
                name={item.title + ' 순서'}
                first={index === 0}
                last={index === order.length - 1}
                onMove={(step) =>
                  send('order', { ids: move(order, index, step) }, '안건 순서를 변경했습니다.')
                }
              />
            )}
            {!locked && (
              <button
                type="button"
                onClick={() =>
                  send(
                    'poll',
                    { target: item.id, held: !item.held },
                    item.held ? '보류를 해제했습니다.' : '이 안건을 보류했습니다.',
                  )
                }
              >
                {item.held ? '보류 해제' : '안건 보류'}
              </button>
            )}
            {['closed', 'published'].includes(item.phase) && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('기존 응답을 보존한 채 같은 질문으로 새 안건을 만들까요?')) {
                    void send('revote', { target: item.id }, '이 안건 다음에 재투표 안건을 추가했습니다.')
                  }
                }}
              >
                <RotateCcw size={17} />
                재투표 만들기
              </button>
            )}
          </fieldset>
        )}
      </div>
      {error && (
        <p className="setup-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="setup-info" role="status">
          {notice}
        </p>
      )}
      {item.started && (
        <p className="setup-info">
          <LockKeyhole size={16} />
          이미 시작한 안건은 수정할 수 없습니다.
        </p>
      )}
      <Editor state={form} label={words ? '후보 낱말 저장' : '투표 안건 저장'} locked={locked}>
        <label>
          투표 질문
          <textarea
            required
            rows={2}
            maxLength={240}
            value={question}
            onChange={(e) => form.update({ ...form.value, question: e.target.value })}
          />
        </label>
        {dates ? (
          <div className="setup-dates">
            <strong>학사일정 보기</strong>
            {options.map((option) => (
              <p key={option}>{option}</p>
            ))}
            <small>
              {options.length < 2
                ? '비교안이 2개 미만이라 자유 의견으로 진행합니다.'
                : '‘학사일정’에서 비교안을 관리합니다.'}
            </small>
          </div>
        ) : words ? (
          <Candidates state={state} options={options} update={updateOptions} locked={locked} />
        ) : (
          <div className="setup-dates">
            <strong>보기</strong>
            {options.map((option, i) => (
              <div key={i} className="setup-option">
                <input
                  required
                  maxLength={80}
                  aria-label={`보기 ${i + 1}`}
                  value={option}
                  onChange={(e) => updateOptions(replaceAt(options, i, e.target.value))}
                />
                {!locked && (
                  <MoveButtons
                    name={`보기 ${i + 1}`}
                    first={i === 0}
                    last={i === options.length - 1}
                    onMove={(step) => updateOptions(move(options, i, step))}
                    onRemove={
                      options.length > 2 ? () => updateOptions(options.filter((_, j) => i !== j)) : undefined
                    }
                  />
                )}
              </div>
            ))}
            {!locked && options.length < 20 && (
              <button className="setup-add" type="button" onClick={() => updateOptions([...options, ''])}>
                <Plus size={18} />
                보기 추가
              </button>
            )}
            <small>‘기타’를 선택한 참여자에게는 짧은 설명도 받습니다.</small>
          </div>
        )}
        {!dates && (
          <label>
            최대 선택 수
            <select value={max} onChange={(e) => form.update({ ...form.value, max: Number(e.target.value) })}>
              <option value={1}>1개 · 단일 선택</option>
              <option value={2}>2개 · 복수 선택</option>
              <option value={3}>3개 · 복수 선택</option>
            </select>
            {!locked && <small>질문에 적은 선택 수와 같은지 확인해 주세요.</small>}
          </label>
        )}
      </Editor>
    </>
  )
}

function Candidates({
  state,
  options,
  update,
  locked,
}: {
  state: State
  options: string[]
  update: (words: string[]) => void
  locked: boolean
}) {
  const counts = new Map(
    wordCounts(state.notes.filter((n) => n.activity === 'words' && n.status === 'approved')),
  )
  const words = locked ? options : [...counts.keys(), ...options.filter((o) => !counts.has(o))]
  return (
    <div className="setup-dates">
      <strong>후보 낱말 · {options.length}개 선택</strong>
      {!locked && <small>승인한 낱말 중 2~20개를 골라 주세요. 숫자는 낱말이 언급된 횟수입니다.</small>}
      {!words.length && <p className="setup-info">아직 승인한 낱말이 없습니다. 제출 의견을 검토해 주세요.</p>}
      {!locked && options.some((word) => !counts.has(word)) && (
        <p className="setup-error">승인이 해제된 낱말은 후보에서 빼거나 다시 승인해야 합니다.</p>
      )}
      <div className="setup-chips">
        {words.map((word) => {
          const checked = options.includes(word)
          return (
            <button
              key={word}
              type="button"
              aria-pressed={checked}
              disabled={!checked && options.length >= 20}
              onClick={() => update(checked ? options.filter((o) => o !== word) : [...options, word])}
            >
              {checked && <Check size={17} />}
              {word} <small>{counts.has(word) ? counts.get(word) + '회' : '승인 해제'}</small>
            </button>
          )
        })}
      </div>
    </div>
  )
}

const statuses: Decision['status'][] = ['미정리', '초안 반영', '추가 협의', '여건 검토', '보류']

function FollowUp({ state, control, item }: ItemProps) {
  const original = state.decisions.find((d) => d.activity === item.id) ?? {
    activity: item.id,
    status: '미정리',
    reason: '',
    minority: '',
    department: '',
    due: '',
    published: false,
  }
  const form = useDraft<Decision>(original, (decision) => control('decision', { decision }))
  const update = (patch: Partial<Decision>) => form.update({ ...form.value, ...patch })
  const value = form.value
  const comments = state.notes.filter(
    (n) => n.activity === item.id && n.category === '소수 의견' && n.status !== 'hidden',
  )
  return (
    <>
      <div className="setup-item">
        <h4>
          {item.title} · 제출 {state.counts[item.id] ?? 0}건
        </h4>
        <p>{item.question}</p>
      </div>
      {state.results[item.id] && (
        <div className="setup-votes">
          {item.options.map((option, i) => (
            <span key={option}>
              {option} <b>{state.results[item.id].counts[i]}표</b>
            </span>
          ))}
        </div>
      )}
      <Editor
        state={form}
        locked={state.room.readOnly}
        label={value.published ? '저장하고 공개' : '비공개로 저장'}
      >
        <label>
          정리 상태
          <select
            value={value.status}
            onChange={(e) => update({ status: e.target.value as Decision['status'] })}
          >
            {statuses.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          검토 근거
          <textarea
            rows={3}
            maxLength={400}
            value={value.reason}
            placeholder="참여 의견과 논의한 근거를 함께 적어 주세요."
            onChange={(e) => update({ reason: e.target.value })}
          />
        </label>
        {comments.length > 0 && (
          <details>
            <summary>접수한 소수 의견 {comments.length}건 보기 · 진행자용</summary>
            {comments.map((n) => (
              <p key={n.id}>{n.fields[0]}</p>
            ))}
          </details>
        )}
        <label>
          소수 의견
          <textarea
            rows={2}
            maxLength={400}
            value={value.minority}
            placeholder="다른 관점과 고려할 조건을 정리해 주세요."
            onChange={(e) => update({ minority: e.target.value })}
          />
        </label>
        <div className="setup-pair">
          <label>
            담당 부서
            <input
              maxLength={80}
              value={value.department}
              onChange={(e) => update({ department: e.target.value })}
            />
          </label>
          <label>
            검토 기한
            <input type="date" value={value.due} onChange={(e) => update({ due: e.target.value })} />
          </label>
        </div>
        <label className="setup-share">
          <input
            type="checkbox"
            checked={value.published}
            onChange={(e) => update({ published: e.target.checked })}
          />
          <span>
            발표용 요약에 공개
            <small>이 안건의 근거와 소수 의견을 포함해 작성한 내용 전체가 공유됩니다.</small>
          </span>
        </label>
      </Editor>
    </>
  )
}
