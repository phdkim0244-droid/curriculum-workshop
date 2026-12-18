import { createRoot } from 'react-dom/client'
import { lazy, Suspense } from 'react'
import './base.css'
import Home from './Home'
const Join = lazy(() => import('./Join'))
const Host = lazy(() => import('./Host'))
const Screen = lazy(() => import('./Screen'))

function App() {
  const [route, id = ''] = location.pathname.split('/').filter(Boolean)
  const code = /^[a-z0-9]{6}$/i.test(id) ? id.toUpperCase() : ''
  if (route === 'screen' && code) return <Screen code={code} />
  if (route === 'host') return <Host />
  if (route === 'join') return <Join code={code} />
  return <Home />
}
createRoot(document.getElementById('root')!).render(
  <Suspense fallback={<div className="loader">잠시만 기다려 주세요.</div>}>
    <App />
  </Suspense>,
)
