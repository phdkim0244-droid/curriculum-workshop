import { useCallback, useEffect, useRef, useState } from 'react'
import type { Role, State } from '../shared/model'

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  const abort = new AbortController()
  const timeout = setTimeout(() => abort.abort(), 12000)
  try {
    const response = await fetch('/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: abort.signal,
    })
    const result = (await response.json()) as T & { error?: string }
    if (!response.ok) throw new ApiError(response.status, result.error || '다시 시도해 주세요.')
    return result
  } catch (e) {
    if (e instanceof ApiError) throw e
    throw new ApiError(0, '연결 확인 중 · 아직 전송되지 않았습니다')
  } finally {
    clearTimeout(timeout)
  }
}

export function useLive(code: string, role: Role, enabled = true) {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [clock, setClock] = useState(Date.now)
  const data = useRef<State | null>(null)
  const offset = useRef(0)
  const sequence = useRef(0)
  const refresh = useCallback(async () => {
    if (!code || !enabled) return
    const seq = ++sequence.current
    const after = data.current?.revision
    try {
      const incoming = await api<State | Pick<State, 'now' | 'revision'>>(
        code + '/state?role=' + role + (after === undefined ? '' : '&revision=' + after),
      )
      if (seq !== sequence.current) return
      offset.current = incoming.now - Date.now()
      setClock(incoming.now)
      if ('room' in incoming) {
        data.current = incoming
        setState(incoming)
      }
      setError(null)
    } catch (e) {
      if (seq !== sequence.current) return
      const err = e as ApiError
      if ([401, 403, 404].includes(err.status)) {
        data.current = null
        setState(null)
      }
      setError(err)
    }
  }, [code, role, enabled])
  const blocked = !!error && [401, 403, 404].includes(error.status)
  useEffect(() => {
    data.current = null
    setState(null)
    setError(null)
    refresh()
    return () => {
      sequence.current++
    }
  }, [refresh])
  useEffect(() => {
    if (!code || !enabled || blocked) return
    let stopped = false
    let timeout: number
    const poll = async () => {
      if (document.visibilityState !== 'hidden') await refresh()
      if (!stopped) timeout = window.setTimeout(poll, 2100)
    }
    timeout = window.setTimeout(poll, 2100)
    const tick = setInterval(() => setClock(Date.now() + offset.current), 500)
    const resume = () => {
      if (!document.hidden) refresh()
    }
    const disconnect = () => setError(new ApiError(0, '연결 확인 중 · 아직 전송되지 않았습니다'))
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)
    window.addEventListener('offline', disconnect)
    window.addEventListener('pageshow', resume)
    return () => {
      stopped = true
      clearTimeout(timeout)
      clearInterval(tick)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('offline', disconnect)
      window.removeEventListener('pageshow', resume)
    }
  }, [refresh, code, enabled, blocked])
  const remaining = state
    ? Math.max(0, state.timer.end === null ? state.timer.remaining : state.timer.end - clock)
    : 0
  return { state, online: !error || !!error.status, error, refresh, remaining }
}
