// 离线缓存：新版本下载好后提示刷新，不自动重载（读到一半被刷新会丢失选区和输入）

import { useRegisterSW } from 'virtual:pwa-register/react'

export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW()
  if (!needRefresh) return null
  return (
    <div className="update-bar" role="status">
      <span>有新版本</span>
      <button className="update-go" onClick={() => updateServiceWorker(true)}>
        刷新
      </button>
      <button className="update-later" onClick={() => setNeedRefresh(false)}>
        稍后
      </button>
    </div>
  )
}
