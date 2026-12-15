import type { LoadedBook } from '../app/library'
import { t } from '../i18n'
import type { Block, Chapter } from '../core/types'

/** 目录和顶栏里显示的章名：书自带目录条目 > 章标题 > 前言 / 第 n 章（后两者随界面语言） */
export function chapterLabel(lb: LoadedBook, i: number): string {
  const ch = lb.book.chapters[i]
  if (ch.label) return ch.label
  const title = ch.blocks.find((b) => b.id === ch.titleBlockId)
  if (title) return title.text.replace(/\n/g, ' · ')
  return i === 0 ? t('preface') : t('chapterN', { n: i + 1 })
}

export function blockMap(ch: Chapter): Map<string, Block> {
  return new Map(ch.blocks.map((b) => [b.id, b]))
}

/** 全书主要是中日韩文字时，正文用更大的行高 */
export function isCjkBook(lb: LoadedBook): boolean {
  const sample = lb.book.chapters
    .flatMap((c) => c.blocks)
    .map((b) => b.text)
    .join('')
    .slice(0, 2000)
  const cjk = sample.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0
  return cjk > sample.length * 0.3
}
