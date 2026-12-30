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

// ---- 模拟划屏钳制（仅低性能/墨水屏设备）----
// 有些翻页器没有方向键模式，只有模拟手指划屏（如固件三竖向滑），
// 一次划的幅度远超一段，proximity 吸附只能管停靠点、管不了划多远。
// 文石上把一次快速竖向划屏钳成「只到相邻一段卡片开头」；
// 手机不启用，手滑手感完全不受影响。

export interface SwipeSample {
  /** touchend 相对 touchstart 的横向位移 */
  dx: number
  /** touchend 相对 touchstart 的纵向位移（上划为负 = 下一段） */
  dy: number
  durationMs: number
}

/** 这次触摸算不算翻页划屏；算的话往哪翻，不算返回 null。
 *  点按（位移小）、长按选词/慢拖阅读（时长久）、横向划都不触发。 */
export function swipeDirection(s: SwipeSample): PageDirection | null {
  if (s.durationMs >= 800) return null
  if (Math.abs(s.dy) <= 60) return null
  if (Math.abs(s.dx) >= Math.abs(s.dy) * 0.5) return null
  return s.dy < 0 ? 1 : -1
}

/**
 * 相邻卡片的目标 scrollY：cardTops 是各卡片开头在文档中的 Y，
 * currentScrollY 是划屏开始时的位置，headerOffset 是 sticky 顶栏高（56，
 * 与 CSS scroll-padding-top 一致）。下一段 = 当前锚点之后第一张卡片，
 * 上一段 = 锚点之前最后一张（在一段中间上划先回本段开头）。
 * 8px 容差：正停在某段开头时不把本段当成「下一段」。
 * 结果夹在 [0, maxScroll]，已在最后一段也不越界。
 */
export function adjacentCardTarget(
  cardTops: number[],
  currentScrollY: number,
  dir: PageDirection,
  headerOffset: number,
  maxScroll: number,
): number | null {
  if (cardTops.length === 0) return null
  const anchor = currentScrollY + headerOffset
  const sorted = cardTops.slice().sort((a, b) => a - b)
  let top: number | undefined
  if (dir === 1) {
    top = sorted.find((t) => t > anchor + 8)
    if (top === undefined) return Math.max(0, maxScroll)
  } else {
    for (let i = sorted.length - 1; i >= 0; i--) {
      if (sorted[i] < anchor - 8) {
        top = sorted[i]
        break
      }
    }
    if (top === undefined) return 0
  }
  return Math.min(Math.max(0, maxScroll), Math.max(0, top - headerOffset))
}

const CARD_SELECTOR = '.feed > .post, .thread > div'
const HEADER_OFFSET = 56
/** touchend 后压惯性的时长：模拟划屏的惯性滚动会继续窜，这段时间内拉回目标 */
const INERTIA_HOLD_MS = 1000

function swipeBlocked(target: EventTarget | null): boolean {
  if (targetKind(target).editable) return true
  const active = document.activeElement
  if (active && targetKind(active).editable) return true
  if (document.querySelector(MODAL_SELECTOR + ', .quote-bar')) return true
  const sel = window.getSelection()
  if (sel && !sel.isCollapsed && sel.toString().length > 0) return true
  return false
}

/** 低性能设备划屏钳制监听；普通设备不挂任何监听 */
function useSwipeClamp(): void {
  useEffect(() => {
    if (!lowPerfDevice()) return
    let start: { x: number; y: number; at: number; scrollY: number; blocked: boolean } | null = null
    let holdUntil = 0
    let holdTarget = 0
    let raf = 0

    const stopHold = () => {
      holdUntil = 0
      if (raf) cancelAnimationFrame(raf)
      raf = 0
    }
    // 惯性期间持续把位置拉回目标；只在偏离超过 4px 时纠正，
    // 免得墨水屏每帧重绘。新的真实触摸/按键立即取消钳制。
    const hold = () => {
      raf = 0
      if (Date.now() >= holdUntil) return
      if (Math.abs(window.scrollY - holdTarget) > 4) window.scrollTo(0, holdTarget)
      raf = requestAnimationFrame(hold)
    }

    const onTouchStart = (e: TouchEvent) => {
      stopHold()
      if (e.touches.length !== 1) {
        start = null
        return
      }
      const t = e.touches[0]
      start = {
        x: t.clientX,
        y: t.clientY,
        at: Date.now(),
        scrollY: window.scrollY,
        blocked: swipeBlocked(e.target),
      }
    }
    const onTouchEnd = (e: TouchEvent) => {
      const s = start
      start = null
      if (!s || s.blocked || e.changedTouches.length !== 1) return
      const t = e.changedTouches[0]
      const dir = swipeDirection({
        dx: t.clientX - s.x,
        dy: t.clientY - s.y,
        durationMs: Date.now() - s.at,
      })
      if (dir === null || swipeBlocked(e.target)) return
      const tops: number[] = []
      const cards = document.querySelectorAll(CARD_SELECTOR)
      for (let i = 0; i < cards.length; i++) {
        tops.push(cards[i].getBoundingClientRect().top + window.scrollY)
      }
      const doc = document.documentElement
      const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight)
      const target = adjacentCardTarget(tops, s.scrollY, dir, HEADER_OFFSET, maxScroll)
      if (target === null) return
      holdTarget = target
      holdUntil = Date.now() + INERTIA_HOLD_MS
      window.scrollTo(0, target)
      if (!raf) raf = requestAnimationFrame(hold)
    }
    const onTouchCancel = () => {
      start = null
    }
    const onKey = () => stopHold()

    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onTouchCancel, { passive: true })
    window.addEventListener('keydown', onKey)
    return () => {
      stopHold()
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchCancel)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
}

/** 全局翻页键监听：挂在 App 层，书架和阅读页都能翻 */
export function usePageTurner(): void {
  useSwipeClamp() // 模拟划屏翻页器钳制（仅低性能设备内部启用）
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
