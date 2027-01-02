// 阅读设置：密度、皮肤、主题。暂存 localStorage，接入 IndexedDB 后迁移。

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { LangSetting } from '../i18n'
import type { MessageKey } from '../i18n/zh-Hans'

/** dim（暗蓝）只在“经典”皮肤下提供；切到其他皮肤时按深色显示 */
export type Theme = 'light' | 'dark' | 'dim' | 'system'
/** threads = 极简，x = 经典，weibo = 卡片（界面上不出现平台名称） */
export type Skin = 'threads' | 'x' | 'weibo'

export interface Settings {
  limit: number
  theme: Theme
  skin: Skin
  /** 批注显示的昵称；空着时显示当前语言的“我” */
  nickname: string
  /** 界面语言 */
  lang: LangSetting
  /** 中英对照：英文片段后紧跟一条中文译文帖子 */
  bilingual: boolean
  /** 仿生阅读：英文单词前半截标粗 */
  bionic: boolean
  /** MyMemory 额度邮箱（可选，提高每日免费翻译额度）；只存本地 */
  translateEmail: string
  /** DeepSeek API key（可选，填了优先走 AI 翻译）；只存本机 localStorage，不进备份/同步 */
  deepseekKey: string
  /** 听读语速倍率 */
  speechRate: number
  /** 正文字号（px） */
  fontSize: number
}

export const DENSITY_PRESETS: readonly { label: MessageKey; value: number }[] = [
  { label: 'densityCompact', value: 140 },
  { label: 'densityStandard', value: 280 },
  { label: 'densityRelaxed', value: 500 },
]
export const DENSITY_MIN = 100
export const DENSITY_MAX = 800
export const DENSITY_STEP = 20
/** 正文字号档位（px）：小 / 中 / 大 / 特大 / 超大 */
export const FONT_SIZE_PRESETS: readonly number[] = [14, 15, 17, 19, 21]
export const FONT_SIZE_MIN = 13
export const FONT_SIZE_MAX = 24
export function clampFontSize(n: unknown): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : 15
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, v))
}

const DEFAULTS: Settings = { limit: 280, theme: 'system', skin: 'threads', nickname: '', lang: 'auto', bilingual: true, bionic: true, translateEmail: '', deepseekKey: '', speechRate: 1, fontSize: 15 }
const KEY = 'doomread:settings'

function load(): Settings {
  try {
    const raw = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
    return { ...raw, fontSize: clampFontSize(raw.fontSize) }
  } catch {
    return DEFAULTS
  }
}

const SettingsContext = createContext<[Settings, (patch: Partial<Settings>) => void]>([DEFAULTS, () => {}])

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(load)

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(settings))
  }, [settings])

  // 主题：跟随系统时监听系统配色变化
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const { theme, skin } = settings
      let applied: 'light' | 'dark' | 'dim' = theme === 'system' ? (mq.matches ? 'dark' : 'light') : theme
      if (applied === 'dim' && skin !== 'x') applied = 'dark'
      const root = document.documentElement
      root.dataset.skin = skin
      root.dataset.theme = applied
      root.style.setProperty('--body-font-size', `${clampFontSize(settings.fontSize)}px`)
      // 手机浏览器地址栏和安装后的标题栏跟着背景色走
      const bg = getComputedStyle(root).getPropertyValue('--bg').trim()
      if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg)
    }
    apply()
    // 旧浏览器 MediaQueryList 只有 addListener，没有 addEventListener
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', apply)
      return () => mq.removeEventListener('change', apply)
    }
    mq.addListener(apply)
    return () => mq.removeListener(apply)
  }, [settings.theme, settings.skin, settings.fontSize])

  const update = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }))
  return <SettingsContext.Provider value={[settings, update]}>{children}</SettingsContext.Provider>
}

export const useSettings = () => useContext(SettingsContext)
