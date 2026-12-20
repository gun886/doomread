// 手动刷新拉新版本：只清代码缓存（Cache Storage + service worker），
// 绝不碰 localStorage / IndexedDB——书、进度、高亮、生词、打卡都在那里。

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

/** 浏览器环境下的默认实现 */
export function refreshApp(): Promise<void> {
  return hardRefresh({
    caches: typeof caches !== 'undefined' ? caches : undefined,
    serviceWorker: 'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
    reload: () => window.location.reload(),
  })
}
