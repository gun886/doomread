// 阅读页的共享状态：当前书的用户数据、批注编辑框、跳转、引用卡片多选。

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import type { LoadedBook } from '../app/library'
import { useSettings } from '../app/settings'
import { useBookRecords, useUserData } from '../app/userdata'
import { useT } from '../i18n'
import type { UserRecord } from '../core/anchor'
import type { Post } from '../core/types'
import { Overlay } from './Attachment'
import { useToast } from './toast'

export interface QuoteSelection {
  /** 已选帖子的序号区间 [first, last] */
  range: [number, number] | null
  toggle: (i: number) => void
}

interface ReaderState {
  lb: LoadedBook
  records: UserRecord[]
  /** 跳到全书某个位置 */
  jumpTo: (pos: number) => void
  /** 点“转发”：开始选帖子生成引用卡片 */
  startQuote: (post: Post, postIndex: number) => void
  quote?: QuoteSelection
  /** 打开批注编辑框：新建（给出范围）或编辑（给出记录） */
  compose: (target: { start: number; end: number } | { record: UserRecord }) => void
}

const Ctx = createContext<ReaderState | null>(null)

interface ProviderProps {
  lb: LoadedBook
  jumpTo: (pos: number) => void
  startQuote: (post: Post, postIndex: number) => void
  quote?: QuoteSelection
  children: ReactNode
}

export function ReaderProvider({ lb, jumpTo, startQuote, quote, children }: ProviderProps) {
  const all = useBookRecords(lb.book.id)
  const records = useMemo(() => all.filter((r) => !r.lost), [all])
  const [composing, setComposing] = useState<{ start: number; end: number } | { record: UserRecord } | null>(null)
  const value = useMemo(
    () => ({ lb, records, jumpTo, startQuote, quote, compose: setComposing }),
    [lb, records, jumpTo, startQuote, quote],
  )
  return (
    <Ctx.Provider value={value}>
      {children}
      {composing && <Composer lb={lb} target={composing} onClose={() => setComposing(null)} />}
    </Ctx.Provider>
  )
}

export function useReader(): ReaderState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useReader 需要 ReaderProvider')
  return v
}

/** 批注编辑框 */
function Composer({
  lb,
  target,
  onClose,
}: {
  lb: LoadedBook
  target: { start: number; end: number } | { record: UserRecord }
  onClose: () => void
}) {
  const { add, update } = useUserData()
  const [{ nickname }] = useSettings()
  const toast = useToast()
  const t = useT()
  const editing = 'record' in target ? target.record : undefined
  const [text, setText] = useState(editing?.note ?? '')
  const quote = editing ? editing.quote.exact : lb.index.text.slice((target as { start: number }).start, (target as { end: number }).end)

  const save = async () => {
    const note = text.trim()
    if (!note) return
    if (editing) await update(editing.id, { note })
    else await add(lb, 'note', (target as { start: number }).start, (target as { end: number }).end, note)
    toast(editing ? t('noteUpdated') : t('noteSaved'))
    onClose()
  }

  return (
    <Overlay onClose={onClose}>
      <div className="composer" role="dialog" aria-label={t('actNote')}>
        <div className="composer-quote clamp-4">{quote}</div>
        <div className="composer-who">{nickname || t('me')}</div>
        <textarea
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('notePlaceholder')}
          rows={4}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void save()
          }}
        />
        <div className="composer-actions">
          <button className="chip" onClick={onClose}>
            {t('cancel')}
          </button>
          <button className="chip active" onClick={save} disabled={!text.trim()}>
            {editing ? t('update') : t('publish')}
          </button>
        </div>
      </div>
    </Overlay>
  )
}
