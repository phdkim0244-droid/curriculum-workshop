import { randomBytes } from 'node:crypto'
import { writeFileSync, existsSync } from 'node:fs'
if (!existsSync('.dev.vars')) {
  const password = process.env.ADMIN_PASSWORD || randomBytes(18).toString('base64url')
  if (password.length < 8 || /[\n\r]/.test(password)) throw Error('관리자 암호를 8자 이상으로 정해 주세요.')
  writeFileSync('.dev.vars', 'ADMIN_PASSWORD=' + JSON.stringify(password) + '\n', { flag: 'wx', mode: 0o600 })
  console.log('로컬 진행자 암호를 .dev.vars에 저장했습니다. 이 파일은 공유하지 마세요.')
} else console.log('기존 .dev.vars를 유지합니다.')
