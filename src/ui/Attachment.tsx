import { useState } from 'react'
import { imageUrl, type LoadedBook } from '../app/library'
import { useT } from '../i18n'
import type { Attachment as Att, Block } from '../core/types'
import { Avatar } from './Avatar'
import { CloseIcon } from './icons'
import { RichText, trimRange, type LocalHighlight } from './RichText'

interface Props {
  att: Att
  lb: LoadedBook
  blockById: Map<string, Block>
  highlights?: Map<string, LocalHighlight[]>
}

export function Attachment({ att, lb, blockById, highlights }: Props) {
  switch (att.kind) {
    case 'images':
      return <Images lb={lb} blocks={att.blockIds.map((id) => blockById.get(id)).filter((b) => b?.type === 'image')} />
    case 'quote': {
      const block = blockById.get(att.blockId)
      if (!block) return null
      const [s, e] = trimRange(block.text, att.start, att.end)
      return (
        <div className="card quote-card">
          <div className="quote-head">
            <Avatar lb={lb} size={20} />
            <span className="name">{lb.book.meta.title}</span>
            {lb.book.meta.author && <span className="handle-inline">@{lb.book.meta.author}</span>}
          </div>
          <p className="seg" data-block={block.id}>
            <RichText block={block} start={s} end={e} highlights={highlights?.get(block.id)} />
          </p>
        </div>
      )
    }
    case 'table': {
      const block = blockById.get(att.blockId)
      return block?.type === 'table' ? <TableCard rows={block.rows} /> : null
    }
    case 'code': {
      const block = blockById.get(att.blockId)
      return block ? (
        <pre className="card code-card">
          <code>{block.text}</code>
        </pre>
      ) : null
    }
  }
}

function Images({ lb, blocks }: { lb: LoadedBook; blocks: (Block | undefined)[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const t = useT()
  const imgs = blocks.filter((b): b is Extract<Block, { type: 'image' }> => b?.type === 'image')
  return (
    <>
      <div className={imgs.length > 1 ? 'media media-carousel' : 'media'}>
        {imgs.map((b) => {
          const url = imageUrl(lb, b.src)
          return url ? (
            <button key={b.id} className="media-item" onClick={() => setOpen(url)} aria-label={b.alt ?? t('viewImage')}>
              <img src={url} alt={b.alt ?? ''} loading="lazy" />
            </button>
          ) : (
            <div key={b.id} className="media-item media-missing">
              {t('imageMissing')}{b.alt ? ` · ${b.alt}` : ''}
            </div>
          )
        })}
      </div>
      {open && (
        <Overlay onClose={() => setOpen(null)}>
          <img className="overlay-img" src={open} alt="" />
        </Overlay>
      )}
    </>
  )
}

function TableCard({ rows }: { rows: string[][] }) {
  const [open, setOpen] = useState(false)
  const t = useT()
  const table = (
    <table>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
  return (
    <>
      <button className="card table-card" onClick={() => setOpen(true)}>
        <div className="table-preview">{table}</div>
        <div className="table-hint">{t('tableHint', { n: rows.length })}</div>
      </button>
      {open && (
        <Overlay onClose={() => setOpen(false)}>
          <div className="overlay-table">{table}</div>
        </Overlay>
      )}
    </>
  )
}

export function Overlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const t = useT()
  return (
    <div className="overlay" onClick={onClose} role="dialog">
      <button className="overlay-close icon-btn" onClick={onClose} aria-label={t('close')}>
        <CloseIcon />
      </button>
      <div onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>
  )
}
