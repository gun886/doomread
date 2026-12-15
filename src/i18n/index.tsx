// 界面语言。只切换界面文字，书的内容、书名、作者不翻译。

import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react'
import { en } from './en'
import { ja } from './ja'
import { ko } from './ko'
import type { Msg, Params } from './types'
import { zhHans, type MessageKey } from './zh-Hans'
import { zhHant } from './zh-Hant'

export type Locale = 'zh-Hans' | 'zh-Hant' | 'en' | 'ja' | 'ko'
export type LangSetting = 'auto' | Locale
export type { MessageKey }

const MESSAGES: Record<Locale, Record<MessageKey, Msg>> = { 'zh-Hans': zhHans, 'zh-Hant': zhHant, en, ja, ko }

/** 设置里的选项：每种语言用它自己的文字显示 */
export const LOCALES: { value: Locale; label: string }[] = [
  { value: 'zh-Hans', label: '简体中文' },
  { value: 'zh-Hant', label: '繁體中文' },
  { value: 'en', label: 'English' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
]

/** 浏览器语言 → 支持的界面语言；都不匹配时用英文 */
export function detectLocale(langs: readonly string[] = navigator.languages ?? [navigator.language]): Locale {
  for (const raw of langs) {
    const l = raw.toLowerCase()
    if (l.startsWith('zh')) return /hant|tw|hk|mo/.test(l) ? 'zh-Hant' : 'zh-Hans'
    if (l.startsWith('ja')) return 'ja'
    if (l.startsWith('ko')) return 'ko'
    if (l.startsWith('en')) return 'en'
  }
  return 'en'
}

export type T = (key: MessageKey, params?: Params) => string

function makeT(locale: Locale): T {
  const dict = MESSAGES[locale]
  return (key, params = {}) => {
    const m = dict[key] ?? zhHans[key]
    if (typeof m === 'function') return m(params)
    return m.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? ''))
  }
}

// 组件外（工具函数、提示文字）也要用当前语言，所以留一份模块级的当前值
let current: Locale = 'zh-Hans'
let currentT: T = makeT(current)

/** 当前语言下的翻译；组件里用 useT，以便切换语言时重新渲染 */
export const t: T = (key, params) => currentT(key, params)

/**
 * 在渲染时同步切换模块级的当前语言，子组件同一轮渲染里调用 t（如章名的“第 n 章”）就拿到新语言。
 * 这是渲染期的副作用，但只写入由 locale 唯一决定的值，重复执行或被丢弃的渲染都不会留下错误状态。
 */
function activate(locale: Locale) {
  if (locale === current) return
  current = locale
  currentT = makeT(locale)
}

interface I18n {
  locale: Locale
  t: T
}

const Ctx = createContext<I18n>({ locale: current, t })

export function I18nProvider({ lang, children }: { lang: LangSetting; children: ReactNode }) {
  const locale = lang === 'auto' ? detectLocale() : lang
  activate(locale)
  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])
  const value = useMemo(() => ({ locale, t: makeT(locale) }), [locale])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useT(): T {
  return useContext(Ctx).t
}

export function useLocale(): Locale {
  return useContext(Ctx).locale
}
