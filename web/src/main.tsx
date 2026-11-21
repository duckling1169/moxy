import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from '@/App'
import '@/index.css'
import { followViewport } from '@/lib/viewport'

const stopFollowingViewport = followViewport()
if (import.meta.hot) import.meta.hot.dispose(stopFollowingViewport)

createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
