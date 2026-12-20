import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { markLowPerf } from './app/perf'
import { stripCacheBustParam } from './app/refresh'
import './styles/base.css'
import './styles/threads.css'
import './styles/x.css'
import './styles/weibo.css'

// 刷新键带 ?v= 参数重载拉新版，启动后抹掉参数，地址栏保持干净
try { stripCacheBustParam(window.location, window.history) } catch { /* 忽略 */ }
markLowPerf()
// 生词同步（手机+文石统一 Gitee）：已设口令且有生词才加载同步代码，
// 打开时补词义并重传续期；没设好的设备零负担（key 与 vocab.ts 一致）
try {
  const hasWords = (localStorage.getItem('doomread:vocab') ?? '[]').length > 2
  if (hasWords && localStorage.getItem('doomread:syncPassphrase'))
    import('./app/vocab').then((m) => m.vocabOnOpen()).catch(() => {})
} catch {
  // localStorage 不可用时跳过，不影响阅读
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
