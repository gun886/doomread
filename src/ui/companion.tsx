// 陪读节奏融进阅读流程：章节开头路标+小段计时，打开章节自动打卡。
// 不单独摆板块、不在底部挡视线，刷书流畅度不受影响。

import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  checkInToday,
  loadCheckins,
  loadSession,
  localDate,
  nextTickDelay,
  pauseSession,
  remainingMinutes,
  remainingMs,
  resumeSession,
  saveSession,
  startSession,
  streak,
  weekStatus,
  type Session,
} from '../app/companion'
import type { LoadedBook } from '../app/library'
import { useT } from '../i18n'
import { chapterLabel } from './labels'
import { useToast } from './toast'

const MINUTES = [15, 20, 25]
const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日']

/** 首页打卡条：连续天数、本周日历、累计，温和提醒不惩罚。静态渲染，不随滚动重算 */
export const CheckinStrip = memo(function CheckinStrip() {
  const t = useT()
  const [dates, setDates] = useState<string[]>(loadCheckins)
  const datesRef = useRef(dates)
  useEffect(() => {
    const refresh = () => {
      const next = loadCheckins()
      // 没变化就不 setState，避免墨水屏无谓重绘
      if (next.join(',') !== datesRef.current.join(',')) {
        datesRef.current = next
        setDates(next)
      }
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  const [today] = useState(() => localDate(new Date()))
  const { doneToday, streakN, week } = useMemo(
    () => ({ doneToday: dates.includes(today), streakN: streak(dates, today), week: weekStatus(dates, today) }),
    [dates, today],
  )
  return (
    <div className="checkin-strip" aria-label={t(doneToday ? 'checkinDoneToday' : 'checkinTodo')}>
      <span className="checkin-flame" aria-hidden>
        {doneToday ? '●' : '○'}
      </span>
      <span className="checkin-main">
        {t('checkinStreak', { n: streakN })} · {t(doneToday ? 'checkinDoneToday' : 'checkinTodo')}
      </span>
      <span className="checkin-week" aria-hidden>
        {week.map((w, i) => (
          <span key={w.date} className={`checkin-day${w.done ? ' done' : ''}${w.isToday ? ' today' : ''}`}>
            {w.done ? '✓' : WEEK_LABELS[i]}
          </span>
        ))}
      </span>
      <span className="checkin-total">{t('checkinTotal', { n: dates.length })}</span>
    </div>
  )
})

interface Props {
  lb: LoadedBook
  chapter: number
}

export const ChapterCompanion = memo(function ChapterCompanion({ lb, chapter }: Props) {
  const t = useT()
  const toast = useToast()
  const [session, setSession] = useState<Session | null>(loadSession)
  const [now, setNow] = useState(() => Date.now())
  const expiredNotified = useRef(false)

  const running = session !== null && session.endsAt !== null
  const left = session ? remainingMs(session, now) : 0
  const timeUp = session !== null && left <= 0

  // 打开章节开始读就自动打卡，不用点任何按钮、不弹提示打扰
  useEffect(() => {
    checkInToday()
  }, [lb.book.id, chapter])

  // 计时只按分钟显示：睡到显示分钟变化或到时才醒，不每秒重渲染（墨水屏每秒局部刷新很卡）
  useEffect(() => {
    if (!session) return
    const delay = nextTickDelay(session, Date.now())
    if (delay === null) return
    const id = window.setTimeout(() => setNow(Date.now()), delay + 50)
    return () => window.clearTimeout(id)
  }, [session, now])

  useEffect(() => {
    if (timeUp && !expiredNotified.current) {
      expiredNotified.current = true
      toast(t('companionTimeUp'))
    }
    if (!timeUp) expiredNotified.current = false
  }, [timeUp, t, toast])

  const applySession = (s: Session | null) => {
    setSession(s)
    saveSession(s)
    setNow(Date.now())
  }

  return (
    <div className="companion-signpost">
      <div className="companion-signpost-text">{t('companionSignpost', { chapter: chapterLabel(lb, chapter) })}</div>
      {session === null ? (
        <div className="companion-timer-row">
          {MINUTES.map((m) => (
            <button key={m} className="chip" onClick={() => applySession(startSession(m))}>
              {t('companionMinutes', { n: m })}
            </button>
          ))}
        </div>
      ) : timeUp ? (
        <div className="companion-timer-row">
          <span className="companion-timeup">{t('companionTimeUp')}</span>
          <button className="chip" onClick={() => applySession(null)}>
            {t('cancel')}
          </button>
        </div>
      ) : (
        <div className="companion-timer-row">
          <span className="companion-clock" aria-live="off">
            {t('companionRemaining', { n: remainingMinutes(left) })}
          </span>
          {running ? (
            <button className="chip" onClick={() => applySession(pauseSession(session))}>
              {t('companionPauseTimer')}
            </button>
          ) : (
            <button className="chip active" onClick={() => applySession(resumeSession(session))}>
              {t('companionResumeTimer')}
            </button>
          )}
          <button className="chip" onClick={() => applySession(null)}>
            {t('cancel')}
          </button>
        </div>
      )}
    </div>
  )
})
