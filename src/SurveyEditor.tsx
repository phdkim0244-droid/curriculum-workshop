import { useRef, useState } from 'react'
import { Download, FileUp, Plus, Trash2 } from 'lucide-react'
import {
  MAX_SURVEY_ROWS,
  SURVEY_COLUMNS,
  SURVEY_GROUPS,
  SURVEY_TYPES,
  parseSurveyCSV,
  percent,
  validateSurvey,
  type SurveyRow,
} from '../shared/survey'
import './reports.css'

type Draft = Omit<SurveyRow, 'count' | 'total'> & { count: string; total: string }
type Props = { rows: SurveyRow[]; onSave: (rows: SurveyRow[]) => Promise<unknown> }
const drafts = (rows: SurveyRow[]) =>
  rows.map((row) => ({
    ...row,
    total: String(row.total),
    count: String(row.count),
  }))
const integer = (v: string) => (/^\d+$/.test(v) ? Number(v) : NaN)

async function loadCSV(file: File) {
  if (!file.name.toLowerCase().endsWith('.csv') || file.size > 512 * 1024) {
    throw new Error('512KB 이하의 설문 집계 CSV를 선택해 주세요.')
  }
  const bytes = await file.arrayBuffer()
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // Korean versions of Excel may save CSV as CP949.
    text = new TextDecoder('euc-kr').decode(bytes)
  }
  return parseSurveyCSV(text)
}

function Preview({ rows }: { rows: SurveyRow[] }) {
  return (
    <div className="survey-preview" tabIndex={0} role="region" aria-label="설문 집계 미리보기">
      <table>
        <thead>
          <tr>
            {[...SURVEY_COLUMNS, '비율'].map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{r.question}</td>
              <td>{r.group}</td>
              <td>{r.option}</td>
              <td>{r.count}</td>
              <td>{r.total}</td>
              <td>{r.type}</td>
              <td>{percent(r.count, r.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function SurveyEditor({ rows, onSave }: Props) {
  const [edited, setEdited] = useState<Draft[] | null>(null)
  const [preview, setPreview] = useState<SurveyRow[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const original = useRef('')
  const snapshot = JSON.stringify(rows)
  const conflict = (edited || preview) && !busy && original.current !== snapshot
  const items = edited ?? drafts(rows)

  function change(next: Draft[] | null) {
    if (!edited) original.current = snapshot
    setEdited(next)
    setError('')
    setMessage('')
  }
  function add() {
    const last = items[items.length - 1]
    change([
      ...items,
      {
        question: last?.question ?? '',
        option: '',
        group: last?.group ?? '학생',
        count: '',
        total: last?.total ?? '',
        type: last?.type ?? '단일',
      },
    ])
    requestAnimationFrame(() => {
      document.getElementById('survey-question-' + items.length)?.focus()
    })
  }
  async function choose(file: File) {
    if (!edited) original.current = snapshot
    setBusy(true)
    setError('')
    setMessage('')
    try {
      setPreview(await loadCSV(file))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV를 읽을 수 없습니다.')
    } finally {
      setBusy(false)
    }
  }
  async function save() {
    if (busy || conflict) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const data =
        preview ??
        validateSurvey(
          items.map((r) => ({
            ...r,
            count: integer(r.count),
            total: integer(r.total),
          })),
        )
      if (
        rows.length &&
        !data.length &&
        !window.confirm('저장된 설문 집계를 모두 지우고 외부 발표자료로 전환할까요?')
      )
        return
      await onSave(data)
      setEdited(null)
      setPreview(null)
      setMessage(
        data.length ? '설문 집계 ' + data.length + '행을 저장했습니다.' : '외부 발표자료로 공유합니다.',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : '저장하지 못했습니다. 다시 시도해 주세요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="survey-editor">
      <div className="survey-import">
        <div>
          <strong>{rows.length ? '저장된 집계 ' + rows.length + '행' : '외부 발표자료로 공유'}</strong>
          <p className="muted">
            문항별로 각 집단의 보기 하나를 한 행에 입력하세요. 참여자 정보나 원본 응답은 제외해 주세요.
          </p>
        </div>
        {!preview && (
          <div className="survey-buttons">
            <a className="btn" href="/survey.csv" download>
              <Download size={18} />
              CSV 양식
            </a>
            <button
              type="button"
              className="btn soft"
              disabled={busy}
              onClick={() => picker.current?.click()}
            >
              <FileUp size={18} />
              CSV 불러오기
            </button>
            <input
              hidden
              ref={picker}
              type="file"
              accept=".csv"
              aria-label="설문 집계 CSV 파일"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void choose(file)
              }}
            />
          </div>
        )}
      </div>
      {preview ? (
        <>
          <div>
            <strong>CSV 미리보기 · {preview.length}행</strong>
            <p className="muted">가져오면 현재 집계와 작성 중인 내용을 아래 자료로 모두 교체합니다.</p>
          </div>
          <Preview rows={preview} />
        </>
      ) : (
        <>
          {!!items.length && (
            <p className="muted">
              같은 문항·집단의 유효응답수와 응답유형은 모두 같아야 합니다. 단일응답은 선택인원의 합계도
              확인하세요.
            </p>
          )}
          <fieldset className="survey-rows" disabled={busy}>
            {items.map((row, i) => {
              const update = (patch: Partial<Draft>) =>
                change(items.map((r, j) => (i === j ? { ...r, ...patch } : r)))
              const count = integer(row.count)
              const total = integer(row.total)
              return (
                <div className="survey-line" key={i}>
                  <div className="survey-row-key">
                    <strong>{i + 2}행</strong>
                    {count <= total && <span>{percent(count, total)}</span>}
                    <button
                      type="button"
                      className="btn icon"
                      aria-label={i + 2 + '행 삭제'}
                      onClick={() => change(items.filter((_, j) => j !== i))}
                      disabled={busy}
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                  <label className="survey-name">
                    문항
                    <input
                      id={'survey-question-' + i}
                      value={row.question}
                      maxLength={200}
                      onChange={(e) => update({ question: e.target.value })}
                    />
                  </label>
                  <label>
                    집단
                    <select
                      value={row.group}
                      onChange={(e) => update({ group: e.target.value as Draft['group'] })}
                    >
                      {SURVEY_GROUPS.map((g) => (
                        <option key={g}>{g}</option>
                      ))}
                    </select>
                  </label>
                  <label className="survey-option">
                    보기
                    <input
                      value={row.option}
                      maxLength={100}
                      onChange={(e) => update({ option: e.target.value })}
                    />
                  </label>
                  <label>
                    선택인원
                    <input
                      inputMode="numeric"
                      value={row.count}
                      maxLength={16}
                      onChange={(e) => update({ count: e.target.value })}
                    />
                  </label>
                  <label>
                    유효응답수
                    <input
                      inputMode="numeric"
                      value={row.total}
                      maxLength={16}
                      onChange={(e) => update({ total: e.target.value })}
                    />
                  </label>
                  <label>
                    응답유형
                    <select
                      value={row.type}
                      onChange={(e) => update({ type: e.target.value as Draft['type'] })}
                    >
                      {SURVEY_TYPES.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                </div>
              )
            })}
          </fieldset>
        </>
      )}
      {conflict && (
        <div className="survey-error" role="alert">
          다른 화면에서 설문 집계를 변경했습니다. 수정을 취소하고 최신 자료를 확인해 주세요.
        </div>
      )}
      {error && (
        <div className="survey-error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <p role="status" className="survey-success">
          {message}
        </p>
      )}
      <div className="survey-buttons">
        {!preview && (
          <button
            type="button"
            className="btn"
            onClick={add}
            disabled={busy || items.length >= MAX_SURVEY_ROWS}
          >
            <Plus size={18} />
            {items.length ? '행 추가' : '직접 입력'}
          </button>
        )}
        {(preview || edited) && (
          <>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                if (preview) {
                  setPreview(null)
                  setError('')
                } else change(null)
              }}
            >
              {preview ? '가져오기 취소' : '수정 취소'}
            </button>
            <button type="button" className="btn primary" disabled={!!conflict || busy} onClick={save}>
              {preview ? '가져와서 저장' : items.length ? '설문 집계 저장' : '외부 자료로 전환'}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
