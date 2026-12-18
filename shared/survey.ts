import Papa from 'papaparse'

export const SURVEY_GROUPS = ['학생', '학부모', '교직원'] as const
export const SURVEY_TYPES = ['단일', '복수'] as const
export interface SurveyRow {
  question: string
  group: (typeof SURVEY_GROUPS)[number]
  option: string
  count: number
  total: number
  type: (typeof SURVEY_TYPES)[number]
}

export const SURVEY_COLUMNS = ['문항', '집단', '보기', '선택인원', '유효응답수', '응답유형']
export const MAX_SURVEY_ROWS = 300
export function percent(count: number, total: number) {
  return total ? ((count / total) * 100).toFixed(1) + '%' : ''
}

function clean(value: unknown) {
  return typeof value === 'string' ? value.normalize('NFC').trim() : ''
}

function checkRows(input: unknown, lines?: number[]): SurveyRow[] {
  if (!Array.isArray(input)) throw new Error('설문 집계를 목록으로 보내 주세요.')
  if (input.length > MAX_SURVEY_ROWS) throw new Error(`설문 집계는 최대 ${MAX_SURVEY_ROWS}행입니다.`)

  const rows: SurveyRow[] = []
  const errors: string[] = []
  const batches = new Map<
    string,
    {
      total: number
      sum: number
      type: SurveyRow['type']
      options: Map<string, number>
      first: number
    }
  >()
  for (const [i, row] of input.entries()) {
    const line = lines?.[i] ?? i + 2 // The heading occupies row 1 in the editor and CSV.
    const question = clean(row?.question)
    const option = clean(row?.option)
    const { group, type, count, total } = row ?? {}
    const reasons: string[] = []
    if (!question || question.length > 200) reasons.push('문항은 1~200자로 입력해 주세요.')
    if (!option || option.length > 100) reasons.push('보기는 1~100자로 입력해 주세요.')
    if (!SURVEY_GROUPS.includes(group)) reasons.push('집단은 학생·학부모·교직원 중 하나입니다.')
    if (!SURVEY_TYPES.includes(type)) reasons.push('응답유형은 단일 또는 복수입니다.')
    if (![count, total].every((n) => Number.isSafeInteger(n) && n >= 0))
      reasons.push('선택인원과 유효응답수에 0 이상의 정수를 입력해 주세요.')
    else if (count > total) reasons.push('선택인원이 유효응답수보다 많습니다.')
    if (reasons.length) {
      errors.push(`${line}행 · ${reasons.join(' ')}`)
      continue
    }

    // Never pool denominators across questions or respondent populations.
    const key = JSON.stringify([question, group])
    const batch = batches.get(key) ?? { total, type, sum: 0, options: new Map(), first: line }
    const duplicate = batch.options.get(option)
    if (duplicate) errors.push(`${line}행 · ${duplicate}행과 문항, 집단, 보기가 중복됩니다.`)
    if (total !== batch.total) errors.push(`${line}행 · ${batch.first}행과 유효응답수가 다릅니다.`)
    if (type !== batch.type) errors.push(`${line}행 · ${batch.first}행과 응답유형이 다릅니다.`)
    batch.options.set(option, line)
    batch.sum += count
    batches.set(key, batch)
    rows.push({ question, group, option, count, total, type })
  }

  if (!errors.length) {
    for (const { options, total, sum, type } of batches.values()) {
      if (type === '단일' && sum !== total) {
        errors.push(
          `${[...options.values()].join(', ')}행 · 단일응답 선택인원 합계(${sum})와 유효응답수(${total})가 다릅니다.`,
        )
      }
    }
  }
  if (errors.length) throw new Error(errors.join('\n'))
  return rows
}

/** Validate the entire replacement on the server too, regardless of the source. */
export function validateSurvey(input: unknown): SurveyRow[] {
  return checkRows(input)
}

export function parseSurveyCSV(csv: string): SurveyRow[] {
  const result = Papa.parse<string[]>(csv.replace(/^\uFEFF/, ''), { delimiter: ',' })
  if (result.errors.length) {
    throw new Error(`${(result.errors[0].row ?? 0) + 1}행 · CSV 따옴표와 쉼표를 확인해 주세요.`)
  }
  const [header, ...data] = result.data
  if (header?.length !== SURVEY_COLUMNS.length || header.some((cell, i) => clean(cell) !== SURVEY_COLUMNS[i]))
    throw new Error('1행 · CSV 양식의 열 이름과 순서를 확인해 주세요. ' + SURVEY_COLUMNS.join(', '))

  const lines: number[] = []
  const rows = []
  const integer = (cell: string) => (/^\d+$/.test(cell) ? Number(cell) : NaN)
  let line = 2
  for (const cells of data) {
    if (cells.length !== 1 || cells[0].trim()) {
      if (cells.length !== 6) throw new Error(`${line}행 · 양식에 맞춰 6개 열을 입력해 주세요.`)
      const [question, group, option, count, total, type] = cells.map(clean)
      rows.push({ question, group, option, count: integer(count), total: integer(total), type })
      lines.push(line)
    }
    line += 1 + (cells.join('').match(/\r\n|\r|\n/g)?.length ?? 0)
  }
  if (!rows.length) throw new Error('2행부터 집계 결과를 입력한 뒤 다시 불러와 주세요.')
  return checkRows(rows, lines)
}
