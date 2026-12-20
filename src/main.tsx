import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { markLowPerf } from './app/perf'
import './styles/base.css'
import './styles/threads.css'
import './styles/x.css'
import './styles/weibo.css'

markLowPerf()
// 生词同步：打开时补词义并重传续期（无口令/无生词时跳过）
import('./app/vocab').then((m) => m.vocabOnOpen()).catch(() => {})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
