import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { lowPerfDevice, markLowPerf } from './app/perf'
import './styles/base.css'
import './styles/threads.css'
import './styles/x.css'
import './styles/weibo.css'

markLowPerf()
// 生词同步只在手机：打开时补词义并重传续期。文石纯看书，不加载生词代码
if (!lowPerfDevice()) import('./app/vocab').then((m) => m.vocabOnOpen()).catch(() => {})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
