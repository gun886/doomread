import { describe, expect, it } from 'vitest'
import { formatClock, localDate, nextTickDelay, parseCheckins, pauseSession, remainingMinutes, remainingMs, resumeSession, startSession, streak, weekStatus } from './companion'

describe('checkins', () => {
  it('localDate 用本地年月日补零', () => {
    expect(localDate(new Date(2026, 0, 5))).toBe('2026-01-05')
  })

  it('parseCheckins 去重排序并丢掉脏数据', () => {
    expect(parseCheckins('["2026-12-19","2026-12-18","2026-12-19","x",1]')).toEqual(['2026-12-18', '2026-12-19'])
    expect(parseCheckins('not json')).toEqual([])
    expect(parseCheckins(null)).toEqual([])
  })

  it('streak 今天打了从今天数', () => {
    expect(streak(['2026-12-17', '2026-12-18', '2026-12-19'], '2026-12-19')).toBe(3)
  })

  it('streak 今天没打不算断，从昨天数', () => {
    expect(streak(['2026-12-17', '2026-12-18'], '2026-12-19')).toBe(2)
    expect(streak(['2026-12-17'], '2026-12-19')).toBe(0)
    expect(streak([], '2026-12-19')).toBe(0)
  })

  it('streak 跨月跨年', () => {
    expect(streak(['2026-12-31', '2027-01-01'], '2027-01-01')).toBe(2)
  })

  it('weekStatus 周一起七天，标出今天', () => {
    // 2026-12-19 是周六
    const week = weekStatus(['2026-12-14', '2026-12-19'], '2026-12-19')
    expect(week.map((w) => w.date)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ])
    expect(week.map((w) => w.done)).toEqual([true, false, false, false, false, true, false])
    expect(week[5].isToday).toBe(true)
  })
})

describe('session timer', () => {
  it('start/remaining/pause/resume', () => {
    const s = startSession(15, 0)
    expect(remainingMs(s, 60_000)).toBe(14 * 60_000)
    const p = pauseSession(s, 60_000)
    expect(remainingMs(p, 999_999)).toBe(14 * 60_000)
    const r = resumeSession(p, 1_000_000)
    expect(remainingMs(r, 1_060_000)).toBe(13 * 60_000)
    expect(remainingMs(s, 99 * 60_000)).toBe(0)
  })

  it('remainingMinutes 向上取整', () => {
    expect(remainingMinutes(15 * 60_000)).toBe(15)
    expect(remainingMinutes(14 * 60_000 + 1)).toBe(15)
    expect(remainingMinutes(30_000)).toBe(1)
    expect(remainingMinutes(0)).toBe(0)
  })

  it('nextTickDelay 睡到分钟变化/到时，不每秒醒', () => {
    const s = startSession(15, 0) // endsAt 900_000
    expect(nextTickDelay(s, 30_000)).toBe(30_000) // 还剩14:30，30秒后显示变14
    expect(nextTickDelay(s, 60_000)).toBe(60_000) // 还剩14:00整，显示保持14到13:00
    expect(nextTickDelay(s, 870_000)).toBe(30_000) // 最后30秒，到时醒
    expect(nextTickDelay(s, 900_000)).toBeNull() // 已到时
    expect(nextTickDelay(pauseSession(s, 60_000), 120_000)).toBeNull() // 暂停不用定时器
  })

  it('formatClock', () => {
    expect(formatClock(15 * 60_000)).toBe('15:00')
    expect(formatClock(61_000)).toBe('1:01')
    expect(formatClock(0)).toBe('0:00')
  })
})
