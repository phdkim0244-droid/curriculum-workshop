import type { SurveyRow } from './survey'
export type Role = 'host' | 'join' | 'screen'
export type Phase = 'waiting' | 'open' | 'closed' | 'published'
export type Mode = 'live' | 'practice' | 'tuesday'
export type Kind =
  | 'slides'
  | 'note'
  | 'board'
  | 'report'
  | 'words'
  | 'sentence'
  | 'poll'
  | 'compare'
  | 'decision'
  | 'consult'
export interface Stage {
  id: string
  title: string
  question: string
  start: string
  end: string
  tools: string[]
  categories?: string[]
  sentence?: string
}
export interface Activity {
  id: string
  stage: string
  kind: Kind
  title: string
  question: string
  phase: Phase
  options: string[]
  max: number
  held: boolean
  source?: string
  started: boolean
}
export interface Proposal {
  name: string
  vacation: string
  holidays: string
  days: number
  pros: string
  cautions: string
}
export interface Config {
  title: string
  school: string
  date: string
  timezone: string
  groups: number
  stages: Stage[]
  survey: SurveyRow[]
  currentVision: string
  cases: string
  calendarProposals: Proposal[]
}
export interface Room {
  code: string
  name: string
  mode: Mode
  readOnly: boolean
  admission: boolean
}
export interface Note {
  id: string
  activity: string
  group: number
  slot: number
  fields: string[]
  category: string
  status: 'pending' | 'approved' | 'hidden'
  mine?: boolean
}
export interface Vote {
  choices: string[]
  other?: string
  minority?: string
}
export interface Result {
  voters: number
  counts: number[]
}
export interface Decision {
  activity: string
  status: '미정리' | '초안 반영' | '추가 협의' | '여건 검토' | '보류'
  reason: string
  minority: string
  department: string
  due: string
  published: boolean
}
export interface State {
  room: Room
  page?: number
  config: Config
  activities: Activity[]
  current: string
  version: number
  revision: number
  now: number
  timer: { end: number | null; remaining: number }
  participants: number
  counts: Record<string, number>
  groupCounts: number[]
  notes: Note[]
  decisions: Decision[]
  results: Record<string, Result>
  group?: number
  recorder?: boolean
  ballot?: Vote
  recorderGroups?: number[]
}
export const currentActivity = (s: State) => s.activities.find((a) => a.id === s.current)!
export const currentStage = (s: State) => s.config.stages.find((a) => a.id === currentActivity(s).stage)!
