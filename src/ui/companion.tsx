// 陪读节奏融进阅读流程：章节开头路标+小段计时，底部一键懂了/走神了/没懂/先停一下，
// 输出完成才算读完这一段并自动打卡。不单独摆板块，刷书流畅度不受影响。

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
import { href } from '../app/router'
import { useUserData } from '../app/userdata'
import { useT } from '../i18n'
import { Overlay } from './Attachment'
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

type Sheet = 'output' | 'recap' | 'lost' | 'pause' | null

interface Props {
  lb: LoadedBook
  chapter: number
  /** 当前读到的全书位置 */
  getPos: () => number | undefined
  scrollToPos: (pos: number) => void
  /** 立刻存一次进度（先停一下时用） */
  saveHere: () => void
  /** 引用选帖时藏起底部条，避免叠在一起 */
  hidden?: boolean
}

export const ChapterCompanion = memo(function ChapterCompanion({ lb, chapter, getPos, scrollToPos, saveHere, hidden }: Props) {
  const t = useT()
  const toast = useToast()
  const { add } = useUserData()
  const [session, setSession] = useState<Session | null>(loadSession)
  const [now, setNow] = useState(() => Date.now())
  const [sheet, setSheet] = useState<Sheet>(null)
  const [sheetPos, setSheetPos] = useState(0)
  const [output, setOutput] = useState('')
  const expiredNotified = useRef(false)

  const running = session !== null && session.endsAt !== null
  const left = session ? remainingMs(session, now) : 0
  const timeUp = session !== null && left <= 0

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

  const openSheet = (s: Sheet) => {
    setSheetPos(getPos() ?? 0)
    setSheet(s)
    if (s === 'pause') saveHere()
  }

  const snippet = sheet ? lb.index.text.slice(sheetPos, sheetPos + 180).replace(/\s+/g, ' ').trim() : ''
  const pct = Math.floor((sheetPos / Math.max(1, lb.index.total)) * 100)

  const finishSegment = async (text: string) => {
    const note = text.trim()
    if (note) {
      try {
        await add(lb, 'note', sheetPos, Math.min(lb.index.total, sheetPos + 80), note)
      } catch {
        // 批注存不上也不挡打卡
      }
    }
    const { fresh } = checkInToday()
    toast(t(fresh ? 'companionDoneToday' : 'companionDone'))
    setOutput('')
    setSheet(null)
    applySession(null)
    saveHere()
  }

  const backHere = () => {
    setSheet(null)
    scrollToPos(sheetPos)
  }

  return (
    <>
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
            <button className="chip active" onClick={() => openSheet('output')}>
              {t('companionGotIt')}
            </button>
            <button className="chip" onClick={() => applySession(null)}>
              {t('companionPause')}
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

      {!hidden && (
        <div className="companion-bar">
          <button onClick={() => openSheet('output')}>{t('companionGotIt')}</button>
          <button onClick={() => openSheet('recap')}>{t('companionZonedOut')}</button>
          <button onClick={() => openSheet('lost')}>{t('companionLost')}</button>
          <button className="companion-bar-pause" onClick={() => openSheet('pause')}>
            {t('companionPause')}
          </button>
        </div>
      )}

      {sheet === 'output' && (
        <Overlay onClose={() => setSheet(null)}>
          <div className="composer" role="dialog" aria-label={t('companionOutputTitle')}>
            <div className="companion-sheet-title">{t('companionOutputTitle')}</div>
            {snippet && <div className="composer-quote clamp-4">{snippet}</div>}
            <textarea
              autoFocus
              value={output}
              onChange={(e) => setOutput(e.target.value)}
              placeholder={t('companionOutputHint')}
              rows={3}
            />
            <div className="composer-actions">
              <button className="chip" onClick={() => void finishSegment('')}>
                {t('companionSpokeIt')}
              </button>
              <button className="chip active" onClick={() => void finishSegment(output)} disabled={!output.trim()}>
                {t('companionSaveOutput')}
              </button>
            </div>
          </div>
        </Overlay>
      )}

      {(sheet === 'recap' || sheet === 'lost') && (
        <Overlay onClose={() => setSheet(null)}>
          <div className="composer" role="dialog" aria-label={t(sheet === 'recap' ? 'companionRecapTitle' : 'companionLostTitle')}>
            <div className="companion-sheet-title">{t(sheet === 'recap' ? 'companionRecapTitle' : 'companionLostTitle')}</div>
            <div className="companion-recap-at">
              {t('companionRecapAt', { book: lb.book.meta.title, chapter: chapterLabel(lb, chapter), pct })}
            </div>
            {snippet && <div className="composer-quote clamp-4">{snippet}</div>}
            <div className="composer-actions">
              <button className="chip" onClick={() => setSheet(null)}>
                {t('companionKeepGoing')}
              </button>
              <button className="chip active" onClick={backHere}>
                {t(sheet === 'recap' ? 'companionBackHere' : 'companionReread')}
              </button>
            </div>
          </div>
        </Overlay>
      )}

      {sheet === 'pause' && (
        <Overlay onClose={() => setSheet(null)}>
          <div className="composer" role="dialog" aria-label={t('companionPauseTitle')}>
            <div className="companion-sheet-title">{t('companionPauseTitle')}</div>
            <p className="companion-pause-body">{t('companionPauseBody')}</p>
            <div className="companion-pause-actions">
              <button
                className="chip"
                onClick={() => {
                  if (session && running) applySession(pauseSession(session))
                  setSheet(null)
                }}
              >
                {t('companionWalk')}
              </button>
              <a className="chip" href={href.following()}>
                {t('companionSwitchBook')}
              </a>
              <a className="chip" href={href.home()}>
                {t('companionSwitchFeed')}
              </a>
              <button className="chip active" onClick={() => setSheet(null)}>
                {t('companionImBack')}
              </button>
            </div>
          </div>
        </Overlay>
      )}
    </>
  )
})
