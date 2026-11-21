import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from '@/App'
import '@/index.css'
import { followViewport } from '@/lib/viewport'

const stopFollowingViewport = followViewport()
if (import.meta.hot) import.meta.hot.dispose(stopFollowingViewport)

const root = document.getElementById('app')
if (!root) throw new Error('Missing #app root element')
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
