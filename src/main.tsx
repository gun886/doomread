import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { markLowPerf } from './app/perf'
import './styles/base.css'
import './styles/threads.css'
import './styles/x.css'
import './styles/weibo.css'

markLowPerf()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
