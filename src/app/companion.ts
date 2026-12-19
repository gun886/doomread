// 陪读节奏：小段计时、输出完成、每日打卡。纯逻辑与本地存储，数据只存本机。

export const CHECKIN_KEY = 'doomread:checkins'
export const SESSION_KEY = 'doomread:session'

/** 本地日期 YYYY-MM-DD（不用 UTC，避免半夜打卡算到前一天） */
export function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return localDate(new Date(y, m - 1, d + days))
}

export function parseCheckins(raw: string | null): string[] {
  try {
    const arr = JSON.parse(raw ?? '[]')
    if (!Array.isArray(arr)) return []
    return [...new Set(arr.filter((x): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)))].sort()
  } catch {
    return []
  }
}

export function loadCheckins(): string[] {
  try {
    return parseCheckins(localStorage.getItem(CHECKIN_KEY))
  } catch {
    return []
  }
}

/** 打卡今天；返回更新后的列表和是否新打卡 */
export function checkInToday(today = localDate(new Date())): { dates: string[]; fresh: boolean } {
  const dates = loadCheckins()
  if (dates.includes(today)) return { dates, fresh: false }
  const next = [...dates, today].sort()
  try {
    localStorage.setItem(CHECKIN_KEY, JSON.stringify(next))
  } catch {
    // 存不下时不阻断阅读
  }
  return { dates: next, fresh: true }
}

/** 连续天数：今天没打不算断，从昨天往前数；打了从今天数 */
export function streak(dates: string[], today = localDate(new Date())): number {
  const set = new Set(dates)
  let cur = set.has(today) ? today : shiftDate(today, -1)
  let n = 0
  while (set.has(cur)) {
    n++
    cur = shiftDate(cur, -1)
  }
  return n
}

/** 本周（周一起）七天的打卡状态 */
export function weekStatus(dates: string[], today = localDate(new Date())): { date: string; done: boolean; isToday: boolean }[] {
  const [y, m, d] = today.split('-').map(Number)
  const dow = (new Date(y, m - 1, d).getDay() + 6) % 7 // 周一=0
  const monday = shiftDate(today, -dow)
  const set = new Set(dates)
  return Array.from({ length: 7 }, (_, i) => {
    const date = shiftDate(monday, i)
    return { date, done: set.has(date), isToday: date === today }
  })
}

// ---------- 阅读会话计时 ----------

export interface Session {
  /** 选的分钟数 */
  minutes: number
  /** 结束时刻（epoch ms）；暂停时为 null */
  endsAt: number | null
  /** 暂停时剩余毫秒 */
  remainingMs: number
}

export function startSession(minutes: number, now = Date.now()): Session {
  return { minutes, endsAt: now + minutes * 60_000, remainingMs: minutes * 60_000 }
}

export function pauseSession(s: Session, now = Date.now()): Session {
  return { ...s, endsAt: null, remainingMs: remainingMs(s, now) }
}

export function resumeSession(s: Session, now = Date.now()): Session {
  return { ...s, endsAt: now + s.remainingMs }
}

export function remainingMs(s: Session, now = Date.now()): number {
  return s.endsAt === null ? s.remainingMs : Math.max(0, s.endsAt - now)
}

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as Session | null
    if (!s || typeof s.minutes !== 'number' || typeof s.remainingMs !== 'number') return null
    return s
  } catch {
    return null
  }
}

export function saveSession(s: Session | null): void {
  try {
    if (s) sessionStorage.setItem(SESSION_KEY, JSON.stringify(s))
    else sessionStorage.removeItem(SESSION_KEY)
  } catch {
    // 忽略
  }
}

export function formatClock(ms: number): string {
  const sec = Math.ceil(ms / 1000)
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}

/** 显示用的剩余分钟（向上取整）：计时只按分钟显示，墨水屏不用每秒刷新 */
export function remainingMinutes(ms: number): number {
  return Math.max(0, Math.ceil(ms / 60_000))
}

/**
 * 下一次需要更新计时显示的延迟：等显示的分钟数变化或到时才醒，
 * 而不是每秒重渲染。暂停/已到时返回 null（不用定时器）。
 */
export function nextTickDelay(s: Session, now = Date.now()): number | null {
  if (s.endsAt === null) return null
  const left = s.endsAt - now
  if (left <= 0) return null
  // 显示分钟数在 remaining 跨过整分钟边界时变化
  const intoMinute = left % 60_000
  return intoMinute === 0 ? 60_000 : intoMinute
}
