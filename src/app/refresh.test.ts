import { describe, expect, it, vi } from 'vitest'
import { hardRefresh } from './refresh'

describe('hardRefresh', () => {
  it('清全部代码缓存、注销 service worker 后重载', async () => {
    const deleted: string[] = []
    let unregistered = 0
    const reload = vi.fn()
    await hardRefresh({
      caches: {
        keys: async () => ['workbox-precache', 'samples'],
        delete: async (n) => {
          deleted.push(n)
          return true
        },
      },
      serviceWorker: {
        getRegistrations: async () => [
          {
            unregister: async () => {
              unregistered++
              return true
            },
          },
        ],
      },
      reload,
    })
    expect(deleted).toEqual(['workbox-precache', 'samples'])
    expect(unregistered).toBe(1)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('清缓存失败也照样重载', async () => {
    const reload = vi.fn()
    await hardRefresh({
      caches: {
        keys: async () => {
          throw new Error('nope')
        },
        delete: async () => false,
      },
      serviceWorker: {
        getRegistrations: async () => {
          throw new Error('nope')
        },
      },
      reload,
    })
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('没有缓存 API（旧浏览器）直接重载，超时不卡住', async () => {
    const reload = vi.fn()
    await hardRefresh({ reload })
    expect(reload).toHaveBeenCalledTimes(1)

    const reload2 = vi.fn()
    await hardRefresh({
      caches: { keys: () => new Promise<string[]>(() => {}), delete: async () => true },
      reload: reload2,
      timeoutMs: 10,
    })
    expect(reload2).toHaveBeenCalledTimes(1)
  })
})

import { cacheBustUrl, stripCacheBustParam } from './refresh'

describe('cacheBustUrl / stripCacheBustParam', () => {
  it('加 v 参数并保留 hash 路由', () => {
    expect(cacheBustUrl('https://gun886.github.io/doomread/#/book/1', 123)).toBe(
      'https://gun886.github.io/doomread/?v=123#/book/1',
    )
    expect(cacheBustUrl('https://gun886.github.io/doomread/?v=1#/following', 456)).toBe(
      'https://gun886.github.io/doomread/?v=456#/following',
    )
  })

  it('启动时抹掉 v 参数且不丢 hash', () => {
    const calls: unknown[][] = []
    const history = { replaceState: (...a: unknown[]) => calls.push(a) }
    expect(stripCacheBustParam({ href: 'https://gun886.github.io/doomread/?v=123#/book/1' }, history)).toBe(true)
    expect(calls).toEqual([[null, '', 'https://gun886.github.io/doomread/#/book/1']])
    expect(stripCacheBustParam({ href: 'https://gun886.github.io/doomread/#/book/1' }, history)).toBe(false)
    expect(calls).toHaveLength(1)
  })
})
