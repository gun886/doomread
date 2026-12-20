// 生词同步设置行（文石）：同一同步口令 + Gitee 用户名/token，存词自动加密
// 上传到 Gitee 私有仓库 doomread-vocab。手机走 VocabSync（GitHub），不加载
// 这个模块。填好/导入后立即同步，本机已存的生词自动补传。

import { useEffect, useRef, useState } from 'react'
import { useT } from '../i18n'
import { useToast } from './toast'
import { getPassphrase, loadSyncState, loadVocab, setPassphrase, syncVocab } from '../app/vocab'
import { getGiteeOwner, getGiteeToken, parseGiteeConfig, setGiteeOwner, setGiteeToken } from '../app/vocabGitee'

/** 生词同步（文石）：输一次口令+Gitee 用户名/token，之后存词自动加密上传；
 *  状态可见，失败不静默 */
export default function VocabSyncGiteeRow() {
  const t = useT()
  const toast = useToast()
  const tokenFile = useRef<HTMLInputElement>(null)
  const [pass, setPass] = useState(getPassphrase())
  const [owner, setOwner] = useState(getGiteeOwner())
  const [token, setToken] = useState(getGiteeToken())
  const [, force] = useState(0)
  useEffect(() => {
    const on = () => force((n) => n + 1)
    window.addEventListener('doomread:vocab-sync', on)
    return () => window.removeEventListener('doomread:vocab-sync', on)
  }, [])
  const state = loadSyncState()
  const count = loadVocab().length
  const status = state.lastError
    ? t('vocabSyncFail', { msg: state.lastError, n: count })
    : state.lastOk
      ? t('vocabSyncOk', { time: new Date(state.lastOk).toLocaleString(), n: count })
      : t('vocabSyncNone', { n: count })
  return (
    <div className="settings-row">
      <div className="settings-label">{t('vocabSync')}</div>
      <input
        className="text-input"
        type="password"
        value={pass}
        onChange={(e) => {
          setPass(e.target.value)
          setPassphrase(e.target.value.trim())
        }}
        onBlur={() => void syncVocab()}
        placeholder={t('vocabSyncPlaceholder')}
        aria-label={t('vocabSync')}
        autoComplete="off"
      />
      <input
        className="text-input"
        type="text"
        value={owner}
        onChange={(e) => {
          setOwner(e.target.value)
          setGiteeOwner(e.target.value)
        }}
        onBlur={() => void syncVocab()}
        placeholder={t('vocabGiteeOwnerPlaceholder')}
        aria-label={t('vocabGiteeOwner')}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
      />
      <input
        className="text-input"
        type="password"
        value={token}
        onChange={(e) => {
          setToken(e.target.value)
          setGiteeToken(e.target.value)
        }}
        onBlur={() => void syncVocab()}
        placeholder={t('vocabGiteeTokenPlaceholder')}
        aria-label={t('vocabGiteeToken')}
        autoComplete="off"
      />
      <p className="settings-hint">{t('vocabGiteeHint')}</p>
      <p className="settings-hint">{status}</p>
      <div className="presets">
        <button className="chip" onClick={() => tokenFile.current?.click()}>
          {t('vocabTokenImport')}
        </button>
        <button className="chip" onClick={() => void syncVocab()}>
          {t('vocabSyncNow')}
        </button>
        <input
          ref={tokenFile}
          type="file"
          accept=".md,.txt,text/markdown,text/plain"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            const text = await file.text()
            const found = parseGiteeConfig(text)
            if (!found.owner && !found.token) {
              toast(t('vocabGiteeNotFound'))
              return
            }
            if (found.owner) {
              setOwner(found.owner)
              setGiteeOwner(found.owner)
            }
            if (found.token) {
              setToken(found.token)
              setGiteeToken(found.token)
            }
            toast(t('vocabTokenImported'))
            void syncVocab()
          }}
        />
      </div>
    </div>
  )
}
