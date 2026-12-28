// 蓝牙翻页器支持：翻页器在系统里是蓝牙键盘，按键发的是
// PageDown/PageUp、方向键或空格。阅读页是窗口虚拟滚动，
// 翻一页 = 窗口滚约一屏（留一点上下文衔接）。

import { useEffect, useRef } from 'react'
import { lowPerfDevice } from './perf'

export type PageDirection = 1 | -1

const NEXT_KEYS = new Set(['PageDown', 'ArrowDown', 'ArrowRight', ' ', 'Spacebar'])
const PREV_KEYS = new Set(['PageUp', 'ArrowUp', 'ArrowLeft'])

export interface PageKeyContext {
  key: string
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
  /** 焦点在输入框/文本域/下拉/contentEditable 里：按键归输入，不翻页 */
  editable?: boolean
  /** 焦点在按钮/链接上：空格是激活它，不翻页（方向键/Page 键照常翻） */
  activatable?: boolean
  /** 设置面板/批注编辑框/图片浮层等打开时不翻页 */
  modalOpen?: boolean
}

/** 这个按键该往哪翻；不该翻返回 null */
export function pageTurnDirection(ctx: PageKeyContext): PageDirection | null {
  if (ctx.altKey || ctx.ctrlKey || ctx.metaKey) return null
  if (ctx.editable || ctx.modalOpen) return null
  const isSpace = ctx.key === ' ' || ctx.key === 'Spacebar'
  if (isSpace && ctx.activatable) return null
  if (isSpace && ctx.shiftKey) return -1 // Shift+空格 = 上一页（浏览器惯例）
  if (ctx.shiftKey && !isSpace) return null
  if (NEXT_KEYS.has(ctx.key)) return 1
  if (PREV_KEYS.has(ctx.key)) return -1
  return null
}

/** 翻一页的目标 scrollY：滚 90% 视口高，夹在文档范围内 */
export function pageScrollTarget(scrollY: number, viewportH: number, docH: number, dir: PageDirection): number {
  const max = Math.max(0, docH - viewportH)
  const next = scrollY + dir * viewportH * 0.9
  return Math.min(max, Math.max(0, next))
}

/**
 * 长按翻页器会连发 repeat 事件，节流防失控连滚：
 * 主动连按（非 repeat）至少间隔 120ms，自动连发至少间隔 450ms。
 */
export function shouldAcceptTurn(lastAt: number, now: number, repeat: boolean): boolean {
  return now - lastAt >= (repeat ? 450 : 120)
}

const MODAL_SELECTOR = '.overlay, .settings-panel, .drawer-backdrop'

function targetKind(target: EventTarget | null): { editable: boolean; activatable: boolean } {
  const el = target instanceof Element ? target : null
  if (!el) return { editable: false, activatable: false }
  const editable = !!el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')
  const activatable = !!el.closest('button, a[href], [role="button"]')
  return { editable, activatable }
}

/** 全局翻页键监听：挂在 App 层，书架和阅读页都能翻 */
export function usePageTurner(): void {
  const lastAt = useRef(0)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { editable, activatable } = targetKind(e.target)
      const dir = pageTurnDirection({
        key: e.key,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        editable,
        activatable,
        modalOpen: !!document.querySelector(MODAL_SELECTOR),
      })
      if (dir === null) return
      // 是翻页键就先拦下原生滚动，哪怕这次被节流丢弃，
      // 免得空格/方向键自己滚一小截和翻页叠在一起
      e.preventDefault()
      const now = Date.now()
      if (!shouldAcceptTurn(lastAt.current, now, e.repeat)) return
      lastAt.current = now
      const doc = document.documentElement
      const top = pageScrollTarget(window.scrollY, window.innerHeight, doc.scrollHeight, dir)
      // 文石墨水屏瞬时跳页；普通设备平滑滚。旧浏览器不支持
      // scrollTo 选项对象时退回两参数形式，避免滚到 NaN
      if (!lowPerfDevice() && 'scrollBehavior' in doc.style) {
        window.scrollTo({ top, behavior: 'smooth' })
      } else {
        window.scrollTo(0, top)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
