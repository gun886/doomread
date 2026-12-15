// 阅读器自己的外围结构：顶栏、设置面板、目录栏 / 抽屉。不还原平台导航。

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { exportBackup, importBackup } from '../app/db'
import type { LoadedBook } from '../app/library'
import { useUserData } from '../app/userdata'
import { href } from '../app/router'
import { DENSITY_MAX, DENSITY_MIN, DENSITY_PRESETS, DENSITY_STEP, useSettings, type Skin, type Theme } from '../app/settings'
import { BackIcon, CloseIcon, MenuIcon, SettingsIcon } from './icons'
import { chapterLabel } from './labels'
import { useToast } from './toast'

export function TopBar({ title, back, onMenu }: { title: string; back?: string; onMenu?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <header className="topbar">
      <div className="topbar-side">
        {back && (
          <a className="icon-btn" href={back} aria-label="返回">
            <BackIcon />
          </a>
        )}
        {onMenu && (
          <button className="icon-btn menu-btn" onClick={onMenu} aria-label="目录">
            <MenuIcon />
          </button>
        )}
      </div>
      <div className="topbar-title">{title}</div>
      <div className="topbar-side right">
        <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-label="阅读设置" aria-expanded={open}>
          <SettingsIcon />
        </button>
      </div>
      {open && <SettingsPanel onClose={() => setOpen(false)} />}
    </header>
  )
}

function SettingsPanel({ onClose }: { onClose: () => void }) {
  const [settings, update] = useSettings()
  // 拖动时只更新显示的数值，松手后才重新切分
  const [draft, setDraft] = useState(settings.limit)
  useEffect(() => setDraft(settings.limit), [settings.limit])
  const commit = () => draft !== settings.limit && update({ limit: draft })

  return (
    <div className="settings-panel" role="dialog" aria-label="阅读设置">
      <div className="settings-row">
        <div className="settings-label">
          阅读密度 <span className="settings-value">每帖 {draft} 字</span>
        </div>
        <input
          type="range"
          min={DENSITY_MIN}
          max={DENSITY_MAX}
          step={DENSITY_STEP}
          value={draft}
          list="density-ticks"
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
            <button
              key={p.value}
              className={settings.limit === p.value ? 'chip active' : 'chip'}
              onClick={() => update({ limit: p.value })}
            >
              {p.label} {p.value}
            </button>
          ))}
        </div>
      </div>
      <div className="settings-row">
        <div className="settings-label">皮肤</div>
        <div className="presets">
          {/* spec：界面上不出现平台名称 */}
          {(
            [
              ['threads', '极简'],
              ['x', '经典'],
            ] as [Skin, string][]
          ).map(([v, l]) => (
            <button key={v} className={settings.skin === v ? 'chip active' : 'chip'} onClick={() => update({ skin: v })}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className="settings-row">
        <div className="settings-label">主题</div>
        <div className="presets">
          {(
            [
              ['light', '浅色'],
              ['dark', '深色'],
              ...(settings.skin === 'x' ? [['dim', '暗蓝']] : []),
              ['system', '跟随系统'],
            ] as [Theme, string][]
          ).map(([v, l]) => (
            <button key={v} className={settings.theme === v ? 'chip active' : 'chip'} onClick={() => update({ theme: v })}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className="settings-row">
        <div className="settings-label">批注昵称</div>
        <input className="text-input" value={settings.nickname} maxLength={20} onChange={(e) => update({ nickname: e.target.value })} placeholder="我" />
      </div>
      <BackupRow />
      <button className="settings-close icon-btn" onClick={onClose} aria-label="关闭">
        <CloseIcon />
      </button>
    </div>
  )
}

/** 备份：导出 / 导入高亮、批注、书签和进度（不含书的文件） */
function BackupRow() {
  const { reload } = useUserData()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)

  const doExport = async () => {
    const data = await exportBackup()
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `doomread-备份-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const doImport = async (file: File | undefined) => {
    if (!file) return
    try {
      const res = await importBackup(JSON.parse(await file.text()))
      await reload()
      const missing = res.missing.length ? `；其中 ${res.missing.length} 本书不在书架上，导入那本书后数据会自动出现` : ''
      toast(`已导入 ${res.records} 条记录${missing}`)
    } catch (e) {
      toast(e instanceof Error ? e.message : '导入失败')
    } finally {
      if (input.current) input.current.value = ''
    }
  }

  return (
    <div className="settings-row">
      <div className="settings-label">备份</div>
      <div className="presets">
        <button className="chip" onClick={doExport}>
          导出备份
        </button>
        <button className="chip" onClick={() => input.current?.click()}>
          导入备份
        </button>
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => doImport(e.target.files?.[0])} />
      </div>
    </div>
  )
}

/** 目录：桌面端常驻左栏，窄屏为侧滑抽屉 */
export function TocNav({ lb, current, open, onClose }: { lb: LoadedBook; current?: number; open: boolean; onClose: () => void }) {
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
