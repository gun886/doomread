// 本地存储（IndexedDB，Dexie 封装）。见 spec“用户数据与锚定”“iOS 存储”。

import Dexie, { type Table } from 'dexie'
import type { ReadingProgress, UserRecord } from '../core/anchor'
import type { Book } from '../core/types'
import { t } from '../i18n'

/** 解析器版本：解析规则变化时加一，已存的书会用原文件重新解析 */
export const PARSER_VERSION = 1

export interface BookRow {
  id: string
  book: Book
  parserVersion: number
  addedAt: number
  lastReadAt: number
  /** 示例书的路径；用户导入的书为空 */
  sample?: string
}

export interface FileRow {
  id: string
  name: string
  data: Blob
}

export interface TranslationRow {
  /** bookId + 原文哈希，见 translate.ts */
  id: string
  bookId: string
  source: string
  text: string
  createdAt: number
}

export interface ResourceRow {
  bookId: string
  path: string
  type: string
  data: Blob
}

class DoomreadDB extends Dexie {
  books!: Table<BookRow, string>
  files!: Table<FileRow, string>
  resources!: Table<ResourceRow, [string, string]>
  records!: Table<UserRecord, string>
  progress!: Table<ReadingProgress, string>
  translations!: Table<TranslationRow, string>

  constructor() {
    super('doomread')
    this.version(1).stores({
      books: 'id, lastReadAt',
      files: 'id',
      resources: '[bookId+path], bookId',
      records: 'id, bookId',
      progress: 'bookId',
    })
    // 中英对照译文缓存
    this.version(2).stores({
      translations: 'id, bookId',
    })
  }
}

export const db = new DoomreadDB()

/** 申请持久化存储，减少 Safari 清理本地数据的可能 */
export async function requestPersistence(): Promise<void> {
  try {
    if (navigator.storage?.persisted && !(await navigator.storage.persisted())) await navigator.storage.persist?.()
  } catch {
    // 不支持时忽略
  }
}

export async function deleteBook(id: string): Promise<void> {
  await db.transaction('rw', [db.books, db.files, db.resources, db.records, db.progress, db.translations], async () => {
    await db.books.delete(id)
    await db.files.delete(id)
    await db.resources.where('bookId').equals(id).delete()
    await db.records.where('bookId').equals(id).delete()
    await db.progress.delete(id)
    await db.translations.where('bookId').equals(id).delete()
  })
}

// ---------- 备份 ----------

export interface Backup {
  app: 'doomread'
  version: 1
  exportedAt: string
  books: { id: string; title: string; author?: string }[]
  records: UserRecord[]
  progress: ReadingProgress[]
  translations?: TranslationRow[]
}

export async function exportBackup(): Promise<Backup> {
  const [books, records, progress, translations] = await Promise.all([db.books.toArray(), db.records.toArray(), db.progress.toArray(), db.translations.toArray()])
  return {
    app: 'doomread',
    version: 1,
    exportedAt: new Date().toISOString(),
    books: books.map((b) => ({ id: b.id, title: b.book.meta.title, author: b.book.meta.author })),
    records,
    progress,
    translations,
  }
}

/** 导入备份：按 ID 合并，较新的记录覆盖较旧的。返回本机没有的书 */
export async function importBackup(data: unknown): Promise<{ records: number; missing: Backup['books'] }> {
  const b = data as Backup
  if (b?.app !== 'doomread' || !Array.isArray(b.records)) throw new Error(t('backupInvalid'))
  let count = 0
  await db.transaction('rw', [db.records, db.progress, db.translations], async () => {
    for (const r of b.records) {
      const cur = await db.records.get(r.id)
      if (!cur || cur.updatedAt < r.updatedAt) {
        await db.records.put(r)
        count++
      }
    }
    for (const p of b.progress ?? []) {
      const cur = await db.progress.get(p.bookId)
      if (!cur || cur.updatedAt < p.updatedAt) await db.progress.put(p)
    }
    for (const tr of b.translations ?? []) {
      if (tr?.id && tr.bookId && tr.text) await db.translations.put(tr)
    }
  })
  const have = new Set(await db.books.toCollection().primaryKeys())
  return { records: count, missing: (b.books ?? []).filter((x) => !have.has(x.id)) }
}
