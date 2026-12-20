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
