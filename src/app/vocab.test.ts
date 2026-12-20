import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CHUNK_SIZE,
  decryptVocab,
  encryptVocab,
  extractOwner,
  extractToken,
  extractWord,
  keyPrefix,
  loadSyncState,
  sentenceAround,
  setGiteeOwner,
  setGiteeToken,
  setPassphrase,
  syncVocab,
  type VocabEntry,
} from './vocab'

describe('extractWord', () => {
  it('提取点击处的英文词', () => {
    const text = 'The quick brown fox jumps.'
    expect(extractWord(text, 6)?.word).toBe('quick')
    expect(extractWord(text, 4)?.word).toBe('quick')
  })
  it('中文和标点不提取', () => {
    expect(extractWord('你好世界。', 1)).toBeUndefined()
    expect(extractWord('Hello, world', 5)?.word).toBe('Hello') // 光标落在词尾标点时取前面的词
  })
  it('连字符和撇号保留在词内', () => {
    expect(extractWord("a well-known fact, don't stop", 5)?.word).toBe('well-known')
    expect(extractWord("a well-known fact, don't stop", 20)?.word).toBe("don't")
  })
})

describe('sentenceAround', () => {
  it('取单词所在句子', () => {
    const text = 'First sentence here. The target word appears now! Third one follows.'
    const at = text.indexOf('target')
    expect(sentenceAround(text, at, at + 6)).toBe('The target word appears now!')
  })
})

describe('加密同步协议', () => {
  const list: VocabEntry[] = [
    { word: 'serendipity', meaning: '意外发现珍宝的运气', sentence: 'A moment of serendipity.', bookTitle: 'Test', savedAt: 1, device: '手机' },
  ]
  it('加密分片后可解密往返', async () => {
    const chunks = await encryptVocab('test-passphrase-123', list)
    expect(chunks.every((c) => c.length <= CHUNK_SIZE)).toBe(true)
    expect(chunks.join('')).not.toContain('serendipity')
    await expect(decryptVocab('test-passphrase-123', chunks)).resolves.toEqual(list)
  })
  it('口令错误解密失败', async () => {
    const chunks = await encryptVocab('right-pass', list)
    await expect(decryptVocab('wrong-pass', chunks)).rejects.toThrow()
  })
  it('key 前缀由口令哈希派生且稳定', async () => {
    const a = await keyPrefix('abc')
    expect(a).toBe(await keyPrefix('abc'))
    expect(a).toMatch(/^v1:[0-9a-f]{32}:$/)
    expect(a).not.toBe(await keyPrefix('abd'))
  })
  it('大词表分片', async () => {
    const big: VocabEntry[] = Array.from({ length: 500 }, (_, i) => ({
      word: `word${i}`,
      sentence: `Sentence number ${i} with some extra words to make it longer.`,
      bookTitle: 'Big Book',
      savedAt: i,
      device: '文石',
    }))
    const chunks = await encryptVocab('pass', big)
    expect(chunks.length).toBeGreaterThan(1)
    await expect(decryptVocab('pass', chunks)).resolves.toEqual(big)
  })
})

describe('extractToken', () => {
  it('优先解析 token: 行的值', () => {
    const fake = 'fake-token-00000000000000000000'
    const standalone = 'standalone-fake-1111111111111111'
    expect(extractToken(`# 说明\n\n${standalone}\n\ntoken: ${fake}\n`)).toBe(fake)
    expect(extractToken(`token：\`${fake}\``)).toBe(fake)
  })
  it('没有 token: 行时提取独立成行的长令牌串', () => {
    const fake = 'fake-token-00000000000000000000'
    expect(extractToken(`# 把下面这行导入\n\n${fake}\n`)).toBe(fake)
  })
  it('没填 token 或还是占位符时返回 undefined', () => {
    expect(extractToken('# 把 token 填在这里')).toBeUndefined()
    expect(extractToken('token: \n')).toBeUndefined()
    expect(extractToken('token: xxxxxxxxxxxxxxxx')).toBeUndefined()
  })
})

describe('extractOwner', () => {
  it('解析 owner:/username:/用户名: 行', () => {
    expect(extractOwner('owner: fakeuser\ntoken: fake-token-00000000000000000000')).toBe('fakeuser')
    expect(extractOwner('username: @fake-user')).toBe('fake-user')
    expect(extractOwner('用户名：fakeuser')).toBe('fakeuser')
  })
  it('没填用户名时返回 undefined', () => {
    expect(extractOwner('# 把用户名填在这里')).toBeUndefined()
  })
})

describe('Gitee 同步写入', () => {
  const store = new Map<string, string>()

  function setup() {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    vi.stubGlobal('window', { dispatchEvent: () => true })
    setPassphrase('test-passphrase')
    setGiteeOwner('fakeuser')
    setGiteeToken('fake-token-00000000000000000000')
    store.set(
      'doomread:vocab',
      JSON.stringify([{ word: 'serendipity', sentence: 'A moment of serendipity.', bookTitle: 'Test', savedAt: 1, device: '手机' }]),
    )
  }

  afterEach(() => vi.unstubAllGlobals())

  it('首次同步文件不存在时 POST 新建，token 放 body 不用 Authorization 头', async () => {
    setup()
    const calls: { url: string; init?: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return calls.length === 1
        ? { ok: false, status: 404, json: async () => ({}) }
        : { ok: true, status: 201, json: async () => ({}) }
    })
    await expect(syncVocab()).resolves.toBe(true)
    expect(store.get('doomread:giteeOwner')).toBe('fakeuser')
    expect(store.get('doomread:giteeToken')).toBe('fake-token-00000000000000000000')
    expect(store.has('doomread:githubToken')).toBe(false)
    expect(calls[0].url).toContain('https://gitee.com/api/v5/repos/fakeuser/doomread-vocab/contents/vocab/')
    expect(calls[0].url).toContain('access_token=fake-token-00000000000000000000')
    expect(calls[1].init?.method).toBe('POST')
    const body = JSON.parse(String(calls[1].init?.body)) as Record<string, unknown>
    expect(body.access_token).toBe('fake-token-00000000000000000000')
    expect(body.sha).toBeUndefined()
    expect(JSON.stringify(calls[1].init?.headers)).not.toContain('Authorization')
    expect(loadSyncState().lastOk).toBeGreaterThan(0)
  })

  it('文件已存在时 PUT+sha 更新', async () => {
    setup()
    const methods: string[] = []
    let putBody: Record<string, unknown> = {}
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      methods.push(init?.method ?? 'GET')
      if (!init?.method) return { ok: true, status: 200, json: async () => ({ sha: 'fakesha123' }) }
      putBody = JSON.parse(String(init.body)) as Record<string, unknown>
      return { ok: true, status: 200, json: async () => ({}) }
    })
    await expect(syncVocab()).resolves.toBe(true)
    expect(methods).toEqual(['GET', 'PUT'])
    expect(putBody.sha).toBe('fakesha123')
  })

  it('401 提示 token 无效，网络失败单独提示', async () => {
    setup()
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 401, json: async () => ({}) }))
    await expect(syncVocab()).resolves.toBe(false)
    expect(loadSyncState().lastError).toContain('Gitee token 无效')

    setup()
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(syncVocab()).resolves.toBe(false)
    expect(loadSyncState().lastError).toContain('连不上 Gitee')
  })
})
