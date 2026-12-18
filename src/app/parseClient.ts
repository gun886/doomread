import type { ParsedBook } from '../core/types'
import type { ParseRequest, ParseResponse } from '../worker/parse.worker'

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, { resolve: (r: ParsedBook) => void; reject: (e: Error) => void }>()

function getWorker(): Worker {
  if (worker) return worker
  // 旧浏览器（文石 Neo浏览器等）不支持 module worker，用 classic worker
  worker = new Worker(new URL('../worker/parse.worker.ts', import.meta.url))
  worker.onmessage = (e: MessageEvent<ParseResponse>) => {
    const p = pending.get(e.data.id)
    if (!p) return
    pending.delete(e.data.id)
    if (e.data.ok) p.resolve(e.data.result)
    else p.reject(new Error(e.data.error))
  }
  return worker
}

/** 在 Worker 里解析一本书。data 会被转移给 Worker，调用后不可再用。 */
export function parseInWorker(name: string, data: ArrayBuffer): Promise<ParsedBook> {
  const id = ++seq
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    getWorker().postMessage({ id, name, data } satisfies ParseRequest, [data])
  })
}
