// 阅读器自己的外围结构：顶栏、设置面板、目录栏 / 抽屉。不还原平台导航。

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { exportBackup, importBackup } from '../app/db'
import type { LoadedBook } from '../app/library'
import { useUserData } from '../app/userdata'
import { goBack, href } from '../app/router'
import { DENSITY_MAX, DENSITY_MIN, DENSITY_PRESETS, DENSITY_STEP, FONT_SIZE_PRESETS, useSettings, type Skin, type Theme } from '../app/settings'
import { LOCALES, useT, type LangSetting, type MessageKey } from '../i18n'
import { BackIcon, CloseIcon, HomeIcon, MenuIcon, RefreshIcon, SettingsIcon } from './icons'
import { refreshApp } from '../app/refresh'
import { chapterLabel } from './labels'
import { useToast } from './toast'
import { extractOwner, extractToken, getGiteeOwner, getGiteeToken, getPassphrase, loadSyncState, loadVocab, setGiteeOwner, setGiteeToken, setPassphrase, syncVocab } from '../app/vocab'

export function TopBar({ title, back, onMenu, home }: { title: string; back?: string; onMenu?: () => void; home?: boolean }) {
  const [open, setOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const t = useT()
  return (
    <header className="topbar">
      <div className="topbar-side">
        {back && (
          // 有应用内的上一页就返回（保留首页的滚动位置）；直接打开的链接则去 back
          <a
            className="icon-btn"
            href={back}
            aria-label={t('back')}
            onClick={(e) => {
              e.preventDefault()
              goBack(back)
            }}
          >
            <BackIcon />
          </a>
        )}
        {home && (
          // 直接回书架（关注列表）换书，不用一章一章往回退
          <a className="icon-btn" href={href.following()} aria-label={t('home')} title={t('home')}>
            <HomeIcon />
          </a>
        )}
        {onMenu && (
          <button className="icon-btn menu-btn" onClick={onMenu} aria-label={t('toc')}>
            <MenuIcon />
          </button>
        )}
      </div>
      <div className="topbar-title">{title}</div>
      <div className="topbar-side right">
        <button
          className="refresh-btn"
          disabled={refreshing}
          aria-label={t('refresh')}
          title={t('refresh')}
          onClick={() => {
            setRefreshing(true)
            void refreshApp()
          }}
        >
          <RefreshIcon width={16} height={16} className={refreshing ? 'refresh-spin' : undefined} />
          <span>{refreshing ? t('refreshing') : t('refresh')}</span>
        </button>
        <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-label={t('settings')} aria-expanded={open}>
          <SettingsIcon />
        </button>
      </div>
      {open && <SettingsPanel onClose={() => setOpen(false)} />}
    </header>
  )
}

/** 首页的两个标签：推荐 / 关注 */
export function HomeTabs({ active }: { active: 'home' | 'following' }) {
  const t = useT()
  return (
    <nav className="home-tabs">
      <a className={active === 'home' ? 'home-tab active' : 'home-tab'} href={href.home()} aria-current={active === 'home' ? 'page' : undefined}>
        <span>{t('tabForYou')}</span>
      </a>
      <a className={active === 'following' ? 'home-tab active' : 'home-tab'} href={href.following()} aria-current={active === 'following' ? 'page' : undefined}>
        <span>{t('tabFollowing')}</span>
      </a>
    </nav>
  )
}

function Chips<V extends string>({ value, options, onChange }: { value: V; options: [V, string][]; onChange: (v: V) => void }) {
  return (
    <div className="presets">
      {options.map(([v, l]) => (
        <button key={v} className={value === v ? 'chip active' : 'chip'} aria-pressed={value === v} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  )
}

function SettingsPanel({ onClose }: { onClose: () => void }) {
  const [settings, update] = useSettings()
  const t = useT()
  // 拖动时只更新显示的数值，松手后才重新切分
  const [draft, setDraft] = useState(settings.limit)
  useEffect(() => setDraft(settings.limit), [settings.limit])
  const commit = () => draft !== settings.limit && update({ limit: draft })

  // spec：界面上不出现平台名称
  const skins: [Skin, MessageKey][] = [
    ['threads', 'skinThreads'],
    ['x', 'skinX'],
    ['weibo', 'skinWeibo'],
  ]
  const themes: [Theme, MessageKey][] = [
    ['light', 'themeLight'],
    ['dark', 'themeDark'],
    ...(settings.skin === 'x' ? [['dim', 'themeDim'] as [Theme, MessageKey]] : []),
    ['system', 'themeSystem'],
  ]
  const langs: [LangSetting, string][] = [['auto', t('languageAuto')], ...LOCALES.map((l): [LangSetting, string] => [l.value, l.label])]

  return (
    <div className="settings-panel" role="dialog" aria-label={t('settings')}>
      <div className="settings-head">
        <div className="settings-title">{t('settings')}</div>
        <button className="icon-btn settings-close" onClick={onClose} aria-label={t('close')}>
          <CloseIcon />
        </button>
      </div>
      <div className="settings-body">
        <div className="settings-row">
          <div className="settings-label">
            {t('density')} <span className="settings-value">{t('densityValue', { n: draft })}</span>
          </div>
          <input
            type="range"
            min={DENSITY_MIN}
            max={DENSITY_MAX}
            step={DENSITY_STEP}
            value={draft}
            list="density-ticks"
            aria-label={t('density')}
            onChange={(e) => setDraft(Number(e.target.value))}
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={commit}
          />
          <datalist id="density-ticks">
            {DENSITY_PRESETS.map((p) => (
              <option key={p.value} value={p.value} />
            ))}
          </datalist>
          <div className="presets">
            {DENSITY_PRESETS.map((p) => (
              <button key={p.value} className={settings.limit === p.value ? 'chip active' : 'chip'} onClick={() => update({ limit: p.value })}>
                {t(p.label)} {p.value}
              </button>
            ))}
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-label">
            {t('fontSize')} <span className="settings-value">{settings.fontSize}px</span>
          </div>
          <div className="presets">
            {FONT_SIZE_PRESETS.map((v, i) => (
              <button
                key={v}
                className={settings.fontSize === v ? 'chip active' : 'chip'}
                aria-pressed={settings.fontSize === v}
                style={{ fontSize: v }}
                onClick={() => update({ fontSize: v })}
              >
                {t((['fontSizeSmall', 'fontSizeMedium', 'fontSizeLarge', 'fontSizeXLarge', 'fontSizeXXLarge'] as MessageKey[])[i])}
              </button>
            ))}
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-label">{t('skin')}</div>
          <Chips value={settings.skin} options={skins.map(([v, k]) => [v, t(k)])} onChange={(skin) => update({ skin })} />
        </div>
        <div className="settings-row">
          <div className="settings-label">{t('theme')}</div>
          <Chips value={settings.theme} options={themes.map(([v, k]) => [v, t(k)])} onChange={(theme) => update({ theme })} />
        </div>
        <div className="settings-row">
          <div className="settings-label">{t('language')}</div>
          <Chips value={settings.lang} options={langs} onChange={(lang) => update({ lang })} />
        </div>
        <div className="settings-row">
          <div className="settings-label">{t('nickname')}</div>
          <input className="text-input" value={settings.nickname} maxLength={20} onChange={(e) => update({ nickname: e.target.value })} placeholder={t('me')} />
        </div>
        <div className="settings-row">
          <div className="settings-label">{t('bilingual')}</div>
          <div className="presets">
            <button className={settings.bilingual ? 'chip active' : 'chip'} aria-pressed={settings.bilingual} onClick={() => update({ bilingual: true })}>
              {t('bilingualOn')}
            </button>
            <button className={!settings.bilingual ? 'chip active' : 'chip'} aria-pressed={!settings.bilingual} onClick={() => update({ bilingual: false })}>
              {t('bilingualOff')}
            </button>
          </div>
          <p className="settings-hint">{t('bilingualHint')}</p>
          {settings.bilingual && (
            <input
              className="text-input"
              type="email"
              value={settings.translateEmail}
              onChange={(e) => update({ translateEmail: e.target.value })}
              placeholder={t('translateEmail')}
              aria-label={t('translateEmail')}
            />
          )}
        </div>
        <VocabSyncRow />
        <BackupRow />
      </div>
    </div>
  )
}

/** 生词同步：输一次口令，之后存词自动加密上传；状态可见，失败不静默 */
function VocabSyncRow() {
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
        placeholder={t('vocabOwnerPlaceholder')}
        aria-label={t('vocabOwner')}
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
            const foundOwner = extractOwner(text)
            if (!foundToken && !foundOwner) {
              toast(t('vocabTokenNotFound'))
              return
            }
            if (foundOwner) {
              setOwner(foundOwner)
              setGiteeOwner(foundOwner)
            }
            if (foundToken) {
              setToken(foundToken)
              setGiteeToken(foundToken)
            }
            toast(t('vocabTokenImported'))
            void syncVocab()
          }}
        />
      </div>
    </div>
  )
}

/** 备份：导出 / 导入高亮、批注、书签和进度（不含书的文件） */
function BackupRow() {
  const { reload } = useUserData()
  const toast = useToast()
  const t = useT()
  const input = useRef<HTMLInputElement>(null)

  const doExport = async () => {
    const data = await exportBackup()
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `doomread-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const doImport = async (file: File | undefined) => {
    if (!file) return
    try {
      const res = await importBackup(JSON.parse(await file.text()))
      await reload()
      const missing = res.missing.length ? t('backupMissing', { n: res.missing.length }) : ''
      toast(t('backupImported', { n: res.records }) + missing)
    } catch (e) {
      toast(e instanceof SyntaxError ? t('backupInvalid') : e instanceof Error ? e.message : t('backupFailed'))
    } finally {
      if (input.current) input.current.value = ''
    }
  }

  return (
    <div className="settings-row">
      <div className="settings-label">{t('backup')}</div>
      <div className="presets">
        <button className="chip" onClick={doExport}>
          {t('backupExport')}
        </button>
        <button className="chip" onClick={() => input.current?.click()}>
          {t('backupImport')}
        </button>
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => doImport(e.target.files?.[0])} />
      </div>
    </div>
  )
}

/** 目录：桌面端常驻左栏，窄屏为侧滑抽屉 */
export function TocNav({ lb, current, open, onClose }: { lb: LoadedBook; current?: number; open: boolean; onClose: () => void }) {
  useT() // 章名里的“前言 / 第 n 章”随界面语言变化
  const list = (
    <nav className="toc">
      <a className="toc-book" href={href.profile(lb.book.id)} onClick={onClose}>
        {lb.book.meta.title}
      </a>
      <ol>
        {lb.book.chapters.map((_, i) => (
          <li key={i}>
            <a
              className={i === current ? 'toc-item current' : 'toc-item'}
              href={href.chapter(lb.book.id, i)}
              onClick={onClose}
              aria-current={i === current ? 'page' : undefined}
            >
              {chapterLabel(lb, i)}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
  return (
    <>
      <aside className="sidebar">{list}</aside>
      {open && (
        <div className="drawer-backdrop" onClick={onClose}>
          <aside className="drawer" onClick={(e) => e.stopPropagation()}>
            {list}
          </aside>
        </div>
      )}
    </>
  )
}

export function Layout({ sidebar, children }: { sidebar?: ReactNode; children: ReactNode }) {
  return (
    <div className={sidebar ? 'layout with-sidebar' : 'layout'}>
      {sidebar}
      <main className="feed">{children}</main>
    </div>
  )
}
