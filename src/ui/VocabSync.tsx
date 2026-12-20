// 生词同步设置行（手机）：口令 + GitHub token，存词自动加密上传。
// 文石走 VocabSyncGitee（Gitee），不加载这个模块，省内存。

import { useEffect, useRef, useState } from 'react'
import { useT } from '../i18n'
import { useToast } from './toast'
import { extractToken, getPassphrase, loadSyncState, loadVocab, setPassphrase, syncVocab } from '../app/vocab'
import { getGithubToken, setGithubToken } from '../app/vocabGithub'

/** 生词同步：输一次口令，之后存词自动加密上传；状态可见，失败不静默 */
export default function VocabSyncRow() {
  const t = useT()
  const toast = useToast()
  const tokenFile = useRef<HTMLInputElement>(null)
  const [pass, setPass] = useState(getPassphrase())
  const [token, setToken] = useState(getGithubToken())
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
        type="password"
        value={token}
        onChange={(e) => {
          setToken(e.target.value)
          setGithubToken(e.target.value)
        }}
        onBlur={() => void syncVocab()}
        placeholder={t('vocabTokenPlaceholder')}
        aria-label={t('vocabToken')}
        autoComplete="off"
      />
      <p className="settings-hint">{t('vocabSyncHint')}</p>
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
            const foundToken = extractToken(text)
            if (!foundToken) {
              toast(t('vocabTokenNotFound'))
              return
            }
            setToken(foundToken)
            setGithubToken(foundToken)
            toast(t('vocabTokenImported'))
            void syncVocab()
          }}
        />
      </div>
    </div>
  )
}
