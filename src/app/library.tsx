// 书库：书的导入、存储、加载，图片资源的 URL，切分缓存。

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { indexBook, type BookIndex } from '../core/anchor'
import { chunkChapter } from '../core/chunker'
import type { Book, ParsedBook, Post } from '../core/types'
import { t } from '../i18n'
import { db, deleteBook, PARSER_VERSION, requestPersistence, type BookRow } from './db'
import { parseInWorker } from './parseClient'

export interface LoadedBook {
  book: Book
  /** 书内资源路径 → object URL */
  urls: Record<string, string>
  index: BookIndex
  lastReadAt: number
  sample?: string
}

export type ImportResult = { ok: true; bookId: string; existed: boolean } | { ok: false; error: string }

interface LibraryState {
  books: LoadedBook[]
  loading: boolean
  error?: string
  importFile: (file: File) => Promise<ImportResult>
  removeBook: (id: string) => Promise<void>
  touchBook: (id: string) => void
  /** 载入示例书（包括之前删掉的） */
  loadSamples: () => Promise<void>
}

const DEMO = import.meta.env.VITE_DEMO === 'true'
const SAMPLES = ['samples/kuangren-riji.md', 'samples/alice.epub']
/** 用户删掉的示例书，不再自动加回 */
const HIDDEN_KEY = 'doomread:hiddenSamples'
const hiddenSamples = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]')
  } catch {
    return []
  }
}
export const ACCEPT = '.epub,.md,.markdown'

const LibraryContext = createContext<LibraryState>({
  books: [],
  loading: true,
  importFile: async () => ({ ok: false, error: '' }),
  removeBook: async () => {},
  touchBook: () => {},
  loadSamples: async () => {},
})

async function fetchSample(path: string): Promise<BookRow> {
  const res = await fetch(import.meta.env.BASE_URL + path)
  if (!res.ok) throw new Error(`${t('sampleFailed')}: ${path}`)
  return parseAndStore(path, await res.blob(), { sample: path })
}

/** 解析并存入数据库（书、原文件、图片） */
async function parseAndStore(name: string, blob: Blob, extra: Partial<BookRow> = {}): Promise<BookRow> {
  const parsed: ParsedBook = await parseInWorker(name, await blob.arrayBuffer())
  const { book, resources } = parsed
  const prev = await db.books.get(book.id)
  const row: BookRow = {
    id: book.id,
    book,
    parserVersion: PARSER_VERSION,
    addedAt: prev?.addedAt ?? Date.now(),
    lastReadAt: prev?.lastReadAt ?? 0,
    ...extra,
  }
  await db.transaction('rw', [db.books, db.files, db.resources], async () => {
    await db.books.put(row)
    await db.files.put({ id: book.id, name, data: blob })
    await db.resources.where('bookId').equals(book.id).delete()
    await db.resources.bulkPut(
      Object.entries(resources).map(([path, r]) => ({ bookId: book.id, path, type: r.type, data: new Blob([r.data as BlobPart], { type: r.type }) })),
    )
  })
  return row
}

async function toLoaded(row: BookRow): Promise<LoadedBook> {
  const urls: Record<string, string> = {}
  for (const r of await db.resources.where('bookId').equals(row.id).toArray()) urls[r.path] = URL.createObjectURL(r.data)
  return { book: row.book, urls, index: indexBook(row.book), lastReadAt: row.lastReadAt, sample: row.sample }
}

const byRecent = (a: LoadedBook, b: LoadedBook) => b.lastReadAt - a.lastReadAt

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [books, setBooks] = useState<LoadedBook[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        void requestPersistence()
        let rows = await db.books.toArray()
        // 展示版：第一次打开时自动加载示例书；个人版由用户在空书架上手动加载
        for (const path of DEMO ? SAMPLES : []) {
          if (rows.some((r) => r.sample === path) || hiddenSamples().includes(path)) continue
          await fetchSample(path)
        }
        // 解析器升级：用存下的原文件重新解析
        for (const row of await db.books.toArray()) {
          if (row.parserVersion === PARSER_VERSION) continue
          const file = await db.files.get(row.id)
          if (file) await parseAndStore(file.name, file.data, { sample: row.sample })
        }
        rows = await db.books.toArray()
        const loaded = await Promise.all(rows.map(toLoaded))
        if (!cancelled) setBooks(loaded.sort(byRecent))
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const importFile = useCallback(async (file: File): Promise<ImportResult> => {
    try {
      if (/\.pdf$/i.test(file.name)) return { ok: false, error: t('pdfNotYet') }
      if (!/\.(epub|md|markdown)$/i.test(file.name)) return { ok: false, error: t('unsupportedFormat') }
      const row = await parseAndStore(file.name, file)
      const lb = await toLoaded(row)
      let existed = false
      setBooks((bs) => {
        existed = bs.some((b) => b.book.id === lb.book.id)
        return [lb, ...bs.filter((b) => b.book.id !== lb.book.id)]
      })
      return { ok: true, bookId: lb.book.id, existed }
    } catch (err) {
      return { ok: false, error: t('parseFailed', { msg: err instanceof Error ? err.message : String(err) }) }
    }
  }, [])

  const removeBook = useCallback(async (id: string) => {
    const row = await db.books.get(id)
    if (row?.sample) localStorage.setItem(HIDDEN_KEY, JSON.stringify([...new Set([...hiddenSamples(), row.sample])]))
    await deleteBook(id)
    setBooks((bs) => {
      bs.filter((b) => b.book.id === id).forEach((b) => Object.values(b.urls).forEach(URL.revokeObjectURL))
      return bs.filter((b) => b.book.id !== id)
    })
  }, [])

  // 只改字段、不换对象：阅读页依赖书对象，换对象会让它重新挂载。书架页渲染时再按时间排序。
  const touchBook = useCallback((id: string) => {
    const now = Date.now()
    void db.books.update(id, { lastReadAt: now })
    setBooks((bs) => {
      const b = bs.find((x) => x.book.id === id)
      if (b) b.lastReadAt = now
      return bs
    })
  }, [])

  const loadSamples = useCallback(async () => {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(hiddenSamples().filter((p) => !SAMPLES.includes(p))))
    const have = new Set((await db.books.toArray()).map((r) => r.sample))
    const added: LoadedBook[] = []
    for (const path of SAMPLES) if (!have.has(path)) added.push(await toLoaded(await fetchSample(path)))
    setBooks((bs) => [...added, ...bs])
  }, [])

  return (
    <LibraryContext.Provider value={{ books, loading, error, importFile, removeBook, touchBook, loadSamples }}>{children}</LibraryContext.Provider>
  )
}

export const useLibrary = () => useContext(LibraryContext)

export function useBook(id: string | undefined): LoadedBook | undefined {
  const { books } = useLibrary()
  return books.find((b) => b.book.id === id)
}

/** 图片地址：书内资源用 object URL；网络地址直接用；本地相对路径返回空（显示占位） */
export function imageUrl(lb: LoadedBook, src: string): string | undefined {
  if (lb.urls[src]) return lb.urls[src]
  if (/^(https?:|data:)/.test(src)) return src
  return undefined
}

// ---------- 切分缓存 ----------

const postCache = new Map<string, Post[]>()

export function chapterPosts(lb: LoadedBook, chapter: number, limit: number): Post[] {
  const key = `${lb.book.id}:${limit}:${chapter}`
  let posts = postCache.get(key)
  if (!posts) {
    posts = chunkChapter(lb.book.chapters[chapter], { limit })
    postCache.set(key, posts)
  }
  return posts
}
