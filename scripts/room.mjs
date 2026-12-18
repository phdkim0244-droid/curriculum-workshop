import { parseArgs } from 'node:util'
const {
  values: { name, mode, code },
} = parseArgs({
  options: {
    name: { type: 'string' },
    mode: { type: 'string', default: 'practice' },
    code: { type: 'string' },
  },
})
const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:3000').origin
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname))
  throw Error('로컬 주소만 지원합니다.')
let cookie = ''
async function post(path, body) {
  const res = await fetch(base + '/api/' + path, {
    method: 'POST',
    redirect: 'error',
    headers: { origin: base, 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
  const data = await res.json()
  if (!res.ok) throw Error(data.error)
  if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
  return data
}
await post('login', { password: process.env.ADMIN_PASSWORD })
try {
  const room = await post('rooms', {
    name:
      name || { practice: '워크숍 연습', live: '강진중앙교육 2027 본행사', tuesday: '화요일 컨설팅' }[mode],
    mode,
    code,
  })
  console.log(
    room.name,
    room.code,
    '\n참여',
    base + '/join/' + room.code,
    '\n진행',
    base + '/host?room=' + room.code,
    '\n발표 (진행자 화면에서 먼저 열기)',
    base + '/screen/' + room.code,
  )
} finally {
  await post('logout', {})
}
