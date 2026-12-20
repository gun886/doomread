import { afterEach, describe, expect, it, vi } from 'vitest'
import { decryptVocab, loadSyncState, setPassphrase, syncVocab } from './vocab'
import { getGiteeOwner, normalizeGiteeOwner, parseGiteeConfig, setGiteeOwner, setGiteeToken } from './vocabGitee'

const FAKE_TOKEN = 'fake-gitee-token-0000000000000000'

describe('parseGiteeConfig', () => {
  it('解析 owner: / token: 两行', () => {
    expect(parseGiteeConfig(`# 说明\n\nowner: someuser\ntoken: ${FAKE_TOKEN}\n`)).toEqual({
      owner: 'someuser',
      token: FAKE_TOKEN,
    })
    expect(parseGiteeConfig(`用户名：someuser\ntoken：\`${FAKE_TOKEN}\``)).toEqual({
      owner: 'someuser',
      token: FAKE_TOKEN,
    })
  })
  it('没填或占位符时不认', () => {
    expect(parseGiteeConfig('# 把 owner 和 token 填在这里')).toEqual({ owner: undefined, token: undefined })
    expect(parseGiteeConfig('owner: \ntoken: xxxxxxxxxxxxxxxx')).toEqual({ owner: undefined, token: undefined })
  })
  it('用户名归一化：@ 和主页链接都认', () => {
    expect(normalizeGiteeOwner('@someuser')).toBe('someuser')
    expect(normalizeGiteeOwner('https://gitee.com/someuser')).toBe('someuser')
    expect(normalizeGiteeOwner('https://gitee.com/someuser/doomread-vocab')).toBe('someuser')
    expect(normalizeGiteeOwner('不是用户名')).toBe('')
  })
})

describe('Gitee 同步写入（手机+文石统一）', () => {
  const store = new Map<string, string>()

  function setup(withConfig = true) {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    vi.stubGlobal('window', { dispatchEvent: () => true, addEventListener: () => {} })
    // 文石 UA：syncVocab 应走 Gitee 路
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 11; BOOX NoteAir) AppleWebKit/537.36' })
    setPassphrase('test-passphrase')
    if (withConfig) {
      setGiteeOwner('someuser')
      setGiteeToken(FAKE_TOKEN)
    }
    // 文石本机已存的生词（填好设置后应自动补传全部）
    store.set(
      'doomread:vocab',
      JSON.stringify([
        { word: 'serendipity', sentence: 'A moment of serendipity.', bookTitle: 'Test', savedAt: 1, device: '文石' },
        { word: 'ephemeral', sentence: 'An ephemeral joy.', bookTitle: 'Test', savedAt: 2, device: '文石' },
      ]),
    )
  }

  afterEach(() => vi.unstubAllGlobals())

  it('首次同步文件不存在时 POST 新建，payload 与手机同协议可解密', async () => {
    setup()
    const calls: { url: string; init?: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return calls.length === 1
        ? { ok: false, status: 404, json: async () => ({}) }
        : { ok: true, status: 201, json: async () => ({}) }
    })
    await expect(syncVocab()).resolves.toBe(true)
    expect(calls[0].url).toContain('https://gitee.com/api/v5/repos/someuser/doomread-vocab/contents/vocab/boox-')
    expect(calls[0].url).toContain(`access_token=${FAKE_TOKEN}`)
    expect(calls[1].init?.method).toBe('POST')
    const body = JSON.parse(String(calls[1].init?.body)) as Record<string, unknown>
    expect(body.access_token).toBe(FAKE_TOKEN)
    expect(body.sha).toBeUndefined()
    const payload = JSON.parse(Buffer.from(String(body.content), 'base64').toString('utf8')) as {
      version: number
      device: string
      count: number
      chunks: string[]
    }
    expect(payload.version).toBe(1)
    expect(payload.device).toBe('文石')
    expect(payload.count).toBe(2)
    const words = await decryptVocab('test-passphrase', payload.chunks)
    expect(words.map((w) => w.word)).toEqual(['serendipity', 'ephemeral'])
    expect(loadSyncState().lastOk).toBeGreaterThan(0)
  })

  it('文件已存在时 PUT+sha 更新', async () => {
    setup()
    const methods: string[] = []
    let putBody: Record<string, unknown> = {}
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      methods.push(init?.method ?? 'GET')
      if (!init?.method) return { ok: true, status: 200, json: async () => ({ sha: 'fakesha456' }) }
      putBody = JSON.parse(String(init.body)) as Record<string, unknown>
      return { ok: true, status: 200, json: async () => ({}) }
    })
    await expect(syncVocab()).resolves.toBe(true)
    expect(methods).toEqual(['GET', 'PUT'])
    expect(putBody.sha).toBe('fakesha456')
  })

  it('用户名预填 gun886、没填 token 时不发请求，状态里说清缺什么', async () => {
    setup(false)
    let fetched = false
    vi.stubGlobal('fetch', async () => {
      fetched = true
      return { ok: true, status: 200, json: async () => ({}) }
    })
    await expect(syncVocab()).resolves.toBe(false)
    expect(fetched).toBe(false)
    expect(getGiteeOwner()).toBe('gun886')
    expect(loadSyncState().lastError).toContain('还没导入 Gitee token')
  })

  it('401 提示 token 无效，仓库不存在和网络失败分别提示', async () => {
    setup()
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 401, json: async () => ({}) }))
    await expect(syncVocab()).resolves.toBe(false)
    expect(loadSyncState().lastError).toContain('Gitee token 无效')

    setup()
    let n = 0
    vi.stubGlobal('fetch', async () => {
      n++
      return { ok: false, status: 404, json: async () => ({}) }
    })
    await expect(syncVocab()).resolves.toBe(false)
    expect(n).toBe(2) // GET 文件 404 后 POST，仓库不存在在写入时报
    expect(loadSyncState().lastError).toContain('找不到 Gitee 私有仓库')

    setup()
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(syncVocab()).resolves.toBe(false)
    expect(loadSyncState().lastError).toContain('连不上 Gitee')
  })

  it('手机：旧口令/本机生词沿用，用户名预填，只填 token 就补传全部到 Gitee', async () => {
    vi.resetModules()
    const store2 = new Map<string, string>([
      // 手机旧版已设的口令和已存生词（存储 key 不变）
      ['doomread:syncPassphrase', 'test-passphrase'],
      [
        'doomread:vocab',
        JSON.stringify([{ word: 'serendipity', sentence: 'A moment of serendipity.', bookTitle: 'Test', savedAt: 1, device: '手机' }]),
      ],
    ])
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store2.get(k) ?? null,
      setItem: (k: string, v: string) => void store2.set(k, v),
      removeItem: (k: string) => void store2.delete(k),
    })
    vi.stubGlobal('window', { dispatchEvent: () => true, addEventListener: () => {} })
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15' })
    const vocab = await import('./vocab')
    const gitee = await import('./vocabGitee')
    expect(gitee.getGiteeOwner()).toBe('gun886')
    gitee.setGiteeToken(FAKE_TOKEN)
    const calls: { url: string; init?: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return calls.length === 1 ? { ok: false, status: 404, json: async () => ({}) } : { ok: true, status: 201, json: async () => ({}) }
    })
    await expect(vocab.syncVocab()).resolves.toBe(true)
    expect(calls[0].url).toContain('https://gitee.com/api/v5/repos/gun886/doomread-vocab/contents/vocab/phone-')
    const body = JSON.parse(String(calls[1].init?.body)) as Record<string, unknown>
    const payload = JSON.parse(Buffer.from(String(body.content), 'base64').toString('utf8')) as { device: string; count: number; chunks: string[] }
    expect(payload.device).toBe('手机')
    expect(payload.count).toBe(1)
    const words = await vocab.decryptVocab('test-passphrase', payload.chunks)
    expect(words.map((w) => w.word)).toEqual(['serendipity'])
    // 本机生词没被动过
    expect(JSON.parse(store2.get('doomread:vocab')!)).toHaveLength(1)
  })
})
