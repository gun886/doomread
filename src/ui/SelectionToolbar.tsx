// 选中正文后弹出的工具栏：局部高亮、批注。
// 固定在屏幕底部居中，不再贴着选区——浏览器自带的复制/分享菜单就出现在
// 选区上方，两者贴在一起会互相遮挡（手机和文石都一样）。底部固定栏与
// 原生菜单各占一处，可以同时用；位置在引用栏（quote-bar）上方叠放。

import { useEffect, useRef, useState, type RefObject } from 'react'
import { useSettings } from '../app/settings'
import { useUserData } from '../app/userdata'
import { useT } from '../i18n'
import { CloseIcon } from './icons'
import { useReader } from './reader'
import { domPointToBlock } from './RichText'
import { useToast } from './toast'
import { WordCard, type WordTap } from './WordCard'
import { sentenceAround } from '../app/lookup'

interface Sel {
  start: number
  end: number
}

export function SelectionToolbar({ root }: { root: RefObject<HTMLElement | null> }) {
  const { lb, compose } = useReader()
  const { add } = useUserData()
  const [{ deepseekKey, translateEmail }] = useSettings()
  const t = useT()
  const toast = useToast()
  const [savingPhrase, setSavingPhrase] = useState(false)
  const [sel, setSel] = useState<Sel | null>(null)
  // 长难句分析面板：打开时工具栏让位，面板是底部抽屉，和批注编辑器不同时出现
  // 选中单个英文词时工具栏带「查词」，点开就是原来的点词小卡
  const [wordTap, setWordTap] = useState<WordTap | null>(null)
  const [panel, setPanel] = useState<{
    text: string
    state: 'loading' | 'done' | 'nokey' | 'error'
    result?: string
  } | null>(null)
  // 正在点工具栏按钮的时刻：点按会让选区先塌陷、触发 selectionchange，
  // 若立刻把 sel 清掉，慢设备（文石）上 click 还没到按钮就先卸载了。
  // 这段窗口内忽略“选区没了”的清空，动作本身用已存好的 start/end。
  const actingAt = useRef(0)

  useEffect(() => {
    let timer: number | undefined
    const read = () => {
      const clear = () => {
        if (Date.now() - actingAt.current < 1000) return
        setSel(null)
      }
      const s = window.getSelection()
      if (!s || s.isCollapsed || s.rangeCount === 0 || !root.current) return clear()
      const range = s.getRangeAt(0)
      if (!root.current.contains(range.commonAncestorContainer)) return clear()
      const a = domPointToBlock(range.startContainer, range.startOffset)
      const b = domPointToBlock(range.endContainer, range.endOffset)
      if (!a || !b) return clear()
      const pa = lb.index.blockStart.get(a[0])
      const pb = lb.index.blockStart.get(b[0])
      if (pa === undefined || pb === undefined) return clear()
      const start = Math.min(pa + a[1], pb + b[1])
      const end = Math.max(pa + a[1], pb + b[1])
      if (end <= start) return clear()
      setSel({ start, end })
    }
    const onChange = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(read, 250)
    }
    document.addEventListener('selectionchange', onChange)
    window.addEventListener('scroll', onChange, { passive: true })
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('selectionchange', onChange)
      window.removeEventListener('scroll', onChange)
    }
  }, [lb, root])

  const done = () => {
    actingAt.current = 0
    window.getSelection()?.removeAllRanges()
    setSel(null)
  }
  const press = (e: { preventDefault: () => void }) => {
    actingAt.current = Date.now()
    e.preventDefault()
  }
  const runAnalyze = async (text: string) => {
    if (!deepseekKey.trim()) {
      setPanel({ text, state: 'nokey' })
      return
    }
    setPanel({ text, state: 'loading' })
    try {
      const { analyzeSentence } = await import('../app/analyze')
      const result = await analyzeSentence(text, deepseekKey)
      setPanel({ text, state: 'done', result })
    } catch (e) {
      setPanel({ text, state: e instanceof Error && e.name === 'NoDeepSeekKeyError' ? 'nokey' : 'error' })
    }
  }

  const runSavePhrase = async (start: number, end: number) => {
    if (savingPhrase) return
    setSavingPhrase(true)
    try {
      const { savePhrase } = await import('../app/phrase')
      const r = await savePhrase({
        raw: lb.index.text.slice(start, end),
        fullText: lb.index.text,
        start,
        end,
        bookTitle: lb.book.meta.title,
        translateEmail,
        deepseekKey,
      })
      if (r === 'saved') {
        toast(t('vocabPhraseSaved'))
        done()
      } else if (r === 'already') {
        toast(t('vocabPhraseAlready'))
        done()
      } else if (r === 'tooLong') {
        toast(t('vocabPhraseTooLong')) // 保留选区，她可接着点解析/高亮
      } else if (r === 'notEnglish' || r === 'empty') {
        toast(t('vocabPhraseNotEnglish'))
      } else {
        toast(t('vocabPhraseFailed'))
      }
    } catch {
      toast(t('vocabPhraseFailed'))
    } finally {
      setSavingPhrase(false)
    }
  }

  if (wordTap) {
    return (
      <WordCard
        tap={wordTap}
        translateEmail={translateEmail}
        deepseekKey={deepseekKey}
        onClose={() => setWordTap(null)}
      />
    )
  }

  if (panel) {
    return (
      <div className="wordcard-backdrop" onClick={() => setPanel(null)}>
        <div
          className="wordcard analyze-panel"
          role="dialog"
          aria-label={t('aiSentenceTitle')}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="wordcard-head">
            <span className="analyze-title">{t('aiSentenceTitle')}</span>
            <button className="icon-btn wordcard-close" onClick={() => setPanel(null)} aria-label={t('close')}>
              <CloseIcon />
            </button>
          </div>
          <p className="wordcard-sentence">{panel.text}</p>
          {panel.state === 'loading' && <p className="wordcard-explain">{t('aiAnalyzing')}</p>}
          {panel.state === 'done' && <p className="wordcard-explain">{panel.result}</p>}
          {panel.state === 'nokey' && <p className="wordcard-explain">{t('aiNoKey')}</p>}
          {panel.state === 'error' && (
            <p className="wordcard-explain">
              {t('aiFailed')}{' '}
              <button className="chip" onClick={() => void runAnalyze(panel.text)}>
                {t('aiRetry')}
              </button>
            </p>
          )}
        </div>
      </div>
    )
  }

  if (!sel) return null
  return (
    <div
      className="sel-toolbar"
      onMouseDown={press}
      onTouchStart={() => {
        actingAt.current = Date.now()
      }}
      onPointerDown={() => {
        // 只记时刻、不 preventDefault：取消 pointerdown/touchstart 可能连 click 一起吞掉
        actingAt.current = Date.now()
      }}
    >
      <button
        onClick={async () => {
          await add(lb, 'highlight', sel.start, sel.end)
          done()
        }}
      >
        {t('actHighlight')}
      </button>
      <button
        onClick={() => {
          compose({ start: sel.start, end: sel.end })
          done()
        }}
      >
        {t('actNote')}
      </button>
      <button
        onClick={() => {
          const text = lb.index.text.slice(sel.start, sel.end).replace(/\s+/g, ' ').trim()
          done()
          if (text) void runAnalyze(text)
        }}
      >
        {t('aiAnalyze')}
      </button>
      {/^[A-Za-z][A-Za-z'’\-]*$/.test(lb.index.text.slice(sel.start, sel.end).trim()) && (
        <button
          onClick={() => {
            const word = lb.index.text.slice(sel.start, sel.end).trim()
            const sentence = sentenceAround(lb.index.text, sel.start, sel.end)
            done()
            setWordTap({ word, sentence, bookTitle: lb.book.meta.title })
          }}
        >
          {t('vocabLookup')}
        </button>
      )}
      <button disabled={savingPhrase} onClick={() => void runSavePhrase(sel.start, sel.end)}>
        {savingPhrase ? t('vocabSavingPhrase') : t('vocabSavePhrase')}
      </button>
      <button className="sel-toolbar-close" aria-label={t('cancel')} onClick={done}>
        ×
      </button>
    </div>
  )
}
