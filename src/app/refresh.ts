// 手动刷新拉新版本（部署验证：全 Gitee 版）：只清代码缓存（Cache Storage + service worker），
// 绝不碰 localStorage / IndexedDB——书、进度、高亮、生词、打卡都在那里。
//
// 为什么必须带 cache-bust 参数重载：GitHub Pages 的 index.html 带
// max-age=600 的 HTTP 缓存，普通 location.reload() 在 10 分钟内可能
// 直接用 HTTP 缓存里的旧 index（引用旧 bundle），清掉 Cache Storage
// 和注销 SW 也挡不住这一层；旧 SW 的预缓存导航处理同样可能命中旧
// index。给 URL 加一个一次性 ?v=时间戳 能同时绕过 HTTP 缓存和 SW
// 预缓存匹配，强制从网络拿最新 index。hash 路由原样保留，刷新后
// 还停在原来那一页；参数在 main.tsx 启动时用 replaceState 抹掉。

export interface RefreshDeps {
  caches?: { keys(): Promise<string[]>; delete(name: string): Promise<boolean> }
  serviceWorker?: { getRegistrations(): Promise<readonly { unregister(): Promise<boolean> }[]> }
  reload: () => void
  timeoutMs?: number
}

const swallow = (p: Promise<unknown>) => p.then(() => undefined, () => undefined)

/** 清旧缓存和旧 service worker 后重新加载；任何一步失败或超时都照样重载 */
export async function hardRefresh(deps: RefreshDeps): Promise<void> {
  const jobs: Promise<unknown>[] = []
  if (deps.caches) {
    const caches = deps.caches
    jobs.push(swallow(caches.keys().then((names) => Promise.all(names.map((n) => swallow(caches.delete(n)))))))
  }
  if (deps.serviceWorker) {
    const sw = deps.serviceWorker
    jobs.push(swallow(sw.getRegistrations().then((regs) => Promise.all(regs.map((r) => swallow(r.unregister()))))))
  }
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, deps.timeoutMs ?? 3000))
  await Promise.race([Promise.all(jobs), timeout])
  deps.reload()
}

/** 给当前 URL 加一次性 cache-bust 参数，保留路径和 hash 路由 */
export function cacheBustUrl(href: string, now: number): string {
  const url = new URL(href)
  url.searchParams.set('v', String(now))
  return url.toString()
}

/** 启动时抹掉刷新留下的 cache-bust 参数，不触发重载；返回是否抹过 */
export function stripCacheBustParam(
  loc: { href: string },
  history: { replaceState(data: unknown, unused: string, url?: string): void },
): boolean {
  const url = new URL(loc.href)
  if (!url.searchParams.has('v')) return false
  url.searchParams.delete('v')
  history.replaceState(null, '', url.toString())
  return true
}

/** 浏览器环境下的默认实现：清缓存 + 注销 SW + 带 cache-bust 重载 */
export function refreshApp(): Promise<void> {
  return hardRefresh({
    caches: typeof caches !== 'undefined' ? caches : undefined,
    serviceWorker: 'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
    reload: () => window.location.replace(cacheBustUrl(window.location.href, Date.now())),
  })
}
