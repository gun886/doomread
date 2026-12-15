import { imageUrl, type LoadedBook } from '../app/library'

export const PALETTE = ['#E4572E', '#2E86AB', '#7A5C99', '#3C896D', '#C08A1E', '#B23A6F', '#4A6FA5', '#6B8E23']

export function hash(s: string): number {
  let h = 0
  for (const c of s) h = (h * 31 + c.codePointAt(0)!) >>> 0
  return h
}

/** 书名的第一个字（跳过书名号、引号等标点） */
export function initial(title: string): string {
  const seg = new Intl.Segmenter('und', { granularity: 'grapheme' })
  for (const { segment } of seg.segment(title)) if (/[\p{L}\p{N}]/u.test(segment)) return segment.toUpperCase()
  return '书'
}

/** 没有封面时的色块颜色 */
export const initialColor = (s: string) => PALETTE[hash(s) % PALETTE.length]

/** 用户自己的头像：昵称首字色块 */
export function UserAvatar({ name, size }: { name: string; size: number }) {
  return (
    <span className="avatar avatar-initial" style={{ width: size, height: size, background: initialColor(name), fontSize: size * 0.45 }} aria-hidden>
      {initial(name)}
    </span>
  )
}

/** 头像 = 封面；没有封面时用书名首字生成色块 */
export function Avatar({ lb, size }: { lb: LoadedBook; size: number }) {
  const { meta } = lb.book
  const url = meta.cover ? imageUrl(lb, meta.cover) : undefined
  const style = { width: size, height: size }
  if (url) return <img className="avatar" src={url} alt="" style={style} />
  return (
    <span
      className="avatar avatar-initial"
      style={{ ...style, background: PALETTE[hash(meta.title) % PALETTE.length], fontSize: size * 0.45 }}
      aria-hidden
    >
      {initial(meta.title)}
    </span>
  )
}
