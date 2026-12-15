// 用户数据：高亮、批注、书签、阅读进度。全部锚定在原文位置上，不挂在帖子上。

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { makeQuote, reanchor, toAnchor, type ReadingProgress, type RecordType, type UserRecord } from '../core/anchor'
import { db } from './db'
import { useLibrary, type LoadedBook } from './library'

interface UserDataState {
  records: UserRecord[]
  progress: Record<string, ReadingProgress>
  /** 在 [start, end)（全书位置）上新建一条记录 */
  add: (lb: LoadedBook, type: RecordType, start: number, end: number, note?: string) => Promise<UserRecord>
  update: (id: string, patch: Partial<Pick<UserRecord, 'note'>>) => Promise<void>
  remove: (ids: string[]) => Promise<void>
  saveProgress: (lb: LoadedBook, pos: number) => void
  reload: () => Promise<void>
}

const Ctx = createContext<UserDataState | null>(null)

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)

export function UserDataProvider({ children }: { children: ReactNode }) {
  const { books } = useLibrary()
  const [records, setRecords] = useState<UserRecord[]>([])
  const [progress, setProgress] = useState<Record<string, ReadingProgress>>({})
  const checked = useRef(new Set<string>())

  const reload = useCallback(async () => {
    const [rs, ps] = await Promise.all([db.records.toArray(), db.progress.toArray()])
    checked.current.clear()
    setRecords(rs)
    setProgress(Object.fromEntries(ps.map((p) => [p.bookId, p])))
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  // 书加载后校验锚点，必要时按原文片段重新定位
  useEffect(() => {
    const changed: UserRecord[] = []
    const next = records.map((r) => {
      if (checked.current.has(r.id)) return r
      const lb = books.find((b) => b.book.id === r.bookId)
      if (!lb) return r
      checked.current.add(r.id)
      const fixed = reanchor(lb.index, r)
      if (fixed !== r) changed.push(fixed)
      return fixed
    })
    if (changed.length) {
      setRecords(next)
      void db.records.bulkPut(changed)
    }
  }, [books, records])

  const add = useCallback(async (lb: LoadedBook, type: RecordType, start: number, end: number, note?: string) => {
    const now = Date.now()
    const rec: UserRecord = {
      id: newId(),
      bookId: lb.book.id,
      type,
      start: toAnchor(lb.index, start, 'start'),
      end: toAnchor(lb.index, end, 'end'),
      quote: makeQuote(lb.index, start, end),
      note,
      createdAt: now,
      updatedAt: now,
    }
    checked.current.add(rec.id)
    await db.records.put(rec)
    setRecords((rs) => [...rs, rec])
    return rec
  }, [])

  const update = useCallback(async (id: string, patch: Partial<Pick<UserRecord, 'note'>>) => {
    const updatedAt = Date.now()
    await db.records.update(id, { ...patch, updatedAt })
    setRecords((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch, updatedAt } : r)))
  }, [])

  const remove = useCallback(async (ids: string[]) => {
    await db.records.bulkDelete(ids)
    setRecords((rs) => rs.filter((r) => !ids.includes(r.id)))
  }, [])

  const saveProgress = useCallback((lb: LoadedBook, pos: number) => {
    const p: ReadingProgress = {
      bookId: lb.book.id,
      anchor: toAnchor(lb.index, pos, 'start'),
      quote: makeQuote(lb.index, pos, Math.min(lb.index.total, pos + 30)),
      updatedAt: Date.now(),
    }
    void db.progress.put(p)
    setProgress((ps) => ({ ...ps, [p.bookId]: p }))
  }, [])

  const value = useMemo(
    () => ({ records, progress, add, update, remove, saveProgress, reload }),
    [records, progress, add, update, remove, saveProgress, reload],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useUserData(): UserDataState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useUserData 需要 UserDataProvider')
  return v
}

export function useBookRecords(bookId: string): UserRecord[] {
  const { records } = useUserData()
  return useMemo(() => records.filter((r) => r.bookId === bookId), [records, bookId])
}
