// 点词小卡：词义/音标。手机另有存生词 / 听单词音 / 从这里朗读；
// 文石（低性能/墨水屏）只查释义，不存生词、不加载同步代码

import { useEffect, useState } from 'react'
import { lookupWord, type DictResult } from '../app/lookup'
import { lowPerfDevice } from '../app/perf'
import { useT } from '../i18n'
import { CloseIcon, SpeakerIcon } from './icons'
import { useToast } from './toast'

export interface WordTap {
  word: string
  sentence: string
  bookTitle: string
  /** 可朗读文本中的偏移（从这里朗读用）；文石/不可朗读时为 undefined */
  speechOffset?: number
}

export function WordCard({
  tap,
  translateEmail,
  onReadFromHere,
  onClose,
}: {
  tap: WordTap
  translateEmail: string
  onReadFromHere?: (offset: number) => void
  onClose: () => void
}) {
  const t = useT()
  const toast = useToast()
  const [dict, setDict] = useState<DictResult | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let alive = true
    lookupWord(tap.word, translateEmail).then((d) => alive && setDict(d))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tap.word])

  const lookupOnly = lowPerfDevice()
  const save = async () => {
    const { addVocab, syncVocab } = await import('../app/vocab')
    const added = addVocab({
      word: tap.word,
      meaning: dict?.meaning,
      phonetic: dict?.phonetic,
      sentence: tap.sentence,
      bookTitle: tap.bookTitle,
    })
    setSaved(true)
    toast(added ? t('vocabSaved') : t('vocabAlready'))
    if (added) void syncVocab()
  }

  const hearWord = () => {
    if (dict?.audio) {
      new Audio(dict.audio).play().catch(() => speakWord(tap.word))
    } else {
      speakWord(tap.word)
    }
  }

  return (
    <div className="wordcard-backdrop" onClick={onClose}>
      <div className="wordcard" role="dialog" aria-label={tap.word} onClick={(e) => e.stopPropagation()}>
        <div className="wordcard-head">
          <span className="wordcard-word">{tap.word}</span>
          {dict?.phonetic && <span className="wordcard-phonetic">{dict.phonetic}</span>}
          <button className="icon-btn wordcard-close" onClick={onClose} aria-label={t('close')}>
            <CloseIcon />
          </button>
        </div>
        <p className="wordcard-meaning">
          {dict === null ? t('vocabLookingUp') : dict.meaning || t('vocabNoMeaning')}
        </p>
        {tap.sentence && <p className="wordcard-sentence">{tap.sentence}</p>}
        {!lookupOnly && (
        <div className="wordcard-actions">
          <button className="chip active" onClick={() => void save()} disabled={saved}>
            {saved ? t('vocabSaved') : t('vocabSave')}
          </button>
          {onReadFromHere && tap.speechOffset !== undefined && (
            <>
              <button className="chip" onClick={hearWord}>
                <SpeakerIcon width={16} height={16} /> {t('vocabWordSound')}
              </button>
              <button
                className="chip"
                onClick={() => {
                  onReadFromHere(tap.speechOffset!)
                  onClose()
                }}
              >
                {t('vocabReadFromHere')}
              </button>
            </>
          )}
        </div>
        )}
      </div>
    </div>
  )
}

function speakWord(word: string) {
  try {
    const u = new SpeechSynthesisUtterance(word)
    u.lang = 'en-US'
    speechSynthesis.cancel()
    speechSynthesis.speak(u)
  } catch {
    // 设备无语音时静默，词义仍可看
  }
}
