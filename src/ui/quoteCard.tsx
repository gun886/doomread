// 引用卡片：把选中的帖子原文画成一张可分享的图片（Canvas，不依赖第三方库）。

import { useEffect, useState } from 'react'
import { Overlay } from './Attachment'
import { t as translate, useT } from '../i18n'

export interface QuoteCardInput {
  title: string
  author?: string
  chapter: string
  paragraphs: string[]
  avatarUrl?: string
  initial: string
  color: string
}

const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif`
const W = 1080
const PAD = 88
const TEXT_SIZE = 40
const LINE = 64
const PARA_GAP = 28

/** 不放在行首的标点 */
const NO_LINE_START = new Set([...'，。、；：？！）」』》〉】,.;:?!)”’…—'])
const TOKEN = /[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}　-〿＀-￯“”‘’…—]+\s*|\s+|[\s\S]/gu

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const tok of para.match(TOKEN) ?? []) {
      const next = line + tok
      if (ctx.measureText(next.trimEnd()).width <= max || line === '') {
        if (ctx.measureText(tok).width > max && line === '') {
          // 超长的词按字切开
          for (const ch of tok) {
            if (ctx.measureText(line + ch).width > max && line) {
              lines.push(line)
              line = ''
            }
            line += ch
          }
        } else line = next
      } else if (NO_LINE_START.has(tok)) {
        line = next // 避头：标点留在上一行末
      } else {
        lines.push(line.trimEnd())
        line = tok.trimStart()
      }
    }
    lines.push(line.trimEnd())
  }
  return lines
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

export async function renderQuoteCard(input: QuoteCardInput): Promise<Blob> {
  const measure = document.createElement('canvas').getContext('2d')!
  measure.font = `${TEXT_SIZE}px ${FONT}`
  const maxW = W - PAD * 2
  const paras = input.paragraphs.map((p) => wrap(measure, p, maxW))

  const AV = 84
  const headerH = AV
  const bodyH = paras.reduce((h, ls) => h + ls.length * LINE, 0) + PARA_GAP * Math.max(0, paras.length - 1)
  const footerH = 96
  const H = PAD + headerH + 56 + bodyH + 56 + footerH + PAD - 40

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)

  // 头部：头像 + 书名 + 作者
  const img = input.avatarUrl ? await loadImage(input.avatarUrl) : null
  ctx.save()
  ctx.beginPath()
  ctx.arc(PAD + AV / 2, PAD + AV / 2, AV / 2, 0, Math.PI * 2)
  ctx.clip()
  if (img) {
    const s = Math.min(img.width, img.height)
    ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, PAD, PAD, AV, AV)
  } else {
    ctx.fillStyle = input.color
    ctx.fillRect(PAD, PAD, AV, AV)
    ctx.fillStyle = '#fff'
    ctx.font = `600 ${AV * 0.45}px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(input.initial, PAD + AV / 2, PAD + AV / 2 + 2)
  }
  ctx.restore()

  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#000'
  ctx.font = `600 36px ${FONT}`
  ctx.fillText(fit(ctx, input.title, maxW - AV - 24), PAD + AV + 24, PAD + (input.author ? 38 : 54))
  if (input.author) {
    ctx.fillStyle = '#888'
    ctx.font = `30px ${FONT}`
    ctx.fillText(fit(ctx, '@' + input.author, maxW - AV - 24), PAD + AV + 24, PAD + 78)
  }

  // 正文
  ctx.fillStyle = '#111'
  ctx.font = `${TEXT_SIZE}px ${FONT}`
  let y = PAD + headerH + 56 + TEXT_SIZE
  for (const lines of paras) {
    for (const l of lines) {
      ctx.fillText(l, PAD, y)
      y += LINE
    }
    y += PARA_GAP
  }

  // 页脚：出处
  const fy = H - PAD - footerH + 40
  ctx.strokeStyle = '#e5e5e5'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(PAD, fy)
  ctx.lineTo(W - PAD, fy)
  ctx.stroke()
  ctx.fillStyle = '#888'
  ctx.font = `28px ${FONT}`
  ctx.fillText(fit(ctx, translate('quoteFrom', { book: translate('bookTitle', { title: input.title }), chapter: input.chapter }), maxW), PAD, fy + 56)

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(translate('quoteFailed')))), 'image/png'))
}

/** 单行放不下时截断加省略号 */
function fit(ctx: CanvasRenderingContext2D, s: string, max: number): string {
  if (ctx.measureText(s).width <= max) return s
  let t = s
  while (t && ctx.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t + '…'
}

export function QuoteCardModal({ blob, title, onClose }: { blob: Blob; title: string; onClose: () => void }) {
  const [url, setUrl] = useState<string>()
  const t = useT()
  useEffect(() => {
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  const file = new File([blob], `${title}-${t('quoteFileName')}.png`, { type: 'image/png' })
  const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
  return (
    <Overlay onClose={onClose}>
      <div className="quote-modal">
        {url && <img src={url} alt={t('quotePreview')} />}
        <div className="composer-actions">
          {canShare && (
            <button className="chip" onClick={() => navigator.share({ files: [file] }).catch(() => {})}>
              {t('share')}
            </button>
          )}
          <a className="chip active" href={url} download={file.name}>
            {t('downloadImage')}
          </a>
        </div>
      </div>
    </Overlay>
  )
}
