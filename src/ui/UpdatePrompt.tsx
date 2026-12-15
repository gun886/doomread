// 离线缓存：新版本下载好后提示刷新，不自动重载（读到一半被刷新会丢失选区和输入）

import { useRegisterSW } from 'virtual:pwa-register/react'
import { useT } from '../i18n'

export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW()
  const t = useT()
  if (!needRefresh) return null
  return (
    <div className="update-bar" role="status">
      <span>{t('newVersion')}</span>
      <button className="update-go" onClick={() => updateServiceWorker(true)}>
        {t('refresh')}
      </button>
      <button className="update-later" onClick={() => setNeedRefresh(false)}>
        {t('later')}
      </button>
    </div>
  )
}
