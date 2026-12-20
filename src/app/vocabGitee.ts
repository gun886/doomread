// 生词同步传输层（手机+文石统一）：Gitee Contents API 写入私有仓库
// <用户名>/doomread-vocab。Gitee 国内直连不用 VPN（CORS 已实测可行）。
// 加密协议、payload 形状、文件路径（vocab/<deviceId>.json）不变，
// 背单词空间同一口令解密两边合并。

import { VOCAB_REPO, deviceId, deviceLabel, extractToken, textToB64 } from './vocab'

const OWNER_KEY = 'doomread:giteeOwner'
const TOKEN_KEY = 'doomread:giteeToken'

/** 用户名归一化：去掉 @、空格；粘贴了 gitee.com 主页链接也认 */
export function normalizeGiteeOwner(raw: string): string {
  let v = raw.trim().replace(/^@/, '')
  const url = v.match(/gitee\.com\/([A-Za-z0-9_.-]+)/i)
  if (url) v = url[1]
  return /^[A-Za-z0-9_.-]+$/.test(v) ? v : ''
}

/** 默认预填 Li 的 Gitee 用户名，少填一步；改了就存改后的，token 必须自己填/导入 */
export const DEFAULT_GITEE_OWNER = 'gun886'

export function getGiteeOwner(): string {
  return localStorage.getItem(OWNER_KEY) ?? DEFAULT_GITEE_OWNER
}

export function setGiteeOwner(raw: string) {
  const owner = normalizeGiteeOwner(raw)
  if (owner) localStorage.setItem(OWNER_KEY, owner)
  else localStorage.removeItem(OWNER_KEY)
}

export function getGiteeToken(): string {
  return localStorage.getItem(TOKEN_KEY) ?? ''
}

export function setGiteeToken(t: string) {
  const token = extractToken(t) ?? t.trim()
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

/** 解析导入文件：`owner: xxx` / `token: xxx` 两行（也认 用户名：） */
export function parseGiteeConfig(text: string): { owner?: string; token?: string } {
  const ownerMatch = text.match(/(?:^|\n)\s*(?:[-*]\s*)?(?:owner|username|用户名|账号)\s*[:：]\s*`?([^\s`]+)/i)
  const owner = ownerMatch ? normalizeGiteeOwner(ownerMatch[1]) || undefined : undefined
  return { owner, token: extractToken(text) }
}

export function missingConfigError(): string | null {
  if (!getGiteeOwner()) return '还没填 Gitee 用户名'
  if (!getGiteeToken()) return '还没导入 Gitee token'
  return null
}

function giteeError(status: number, writing: boolean): Error {
  if (status === 401) return new Error('Gitee token 无效或已过期，请重新生成后导入')
  if (status === 403) return new Error('Gitee 拒绝访问，请确认 token 有 projects（仓库读写）权限')
  if (status === 404 && writing)
    return new Error('找不到 Gitee 私有仓库 doomread-vocab，请确认仓库已创建、用户名填对了')
  if (status === 409 || status === 422) return new Error('同步版本冲突，请稍后再点立即同步')
  return new Error(`Gitee 同步返回 ${status}`)
}

/** 网络层失败（连不上）和 Gitee 返回错误状态分开提示 */
async function giteeFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch {
    throw new Error('连不上 Gitee（网络问题），生词先存在本机，联网后打开应用或点立即同步补传')
  }
}

/** 写入本机设备的加密生词文件：Gitee Contents API 先 GET 取 sha，
 *  文件不存在（404）POST 新建，存在 PUT+sha 更新，冲突时重新取 sha 重试一次。
 *  access_token 按 Gitee 规范走 query（GET）/ body（POST、PUT）。 */
export async function putVocabFile(payload: string): Promise<void> {
  const owner = getGiteeOwner()
  const token = getGiteeToken()
  const url = `https://gitee.com/api/v5/repos/${encodeURIComponent(owner)}/${VOCAB_REPO}/contents/vocab/${deviceId()}.json`
  const content = textToB64(payload)
  const message = `vocab sync from ${deviceLabel()}`
  for (let attempt = 0; attempt < 2; attempt++) {
    let sha: string | undefined
    const getRes = await giteeFetch(`${url}?access_token=${encodeURIComponent(token)}`)
    if (getRes.ok) sha = ((await getRes.json()) as { sha?: string }).sha
    else if (getRes.status !== 404) throw giteeError(getRes.status, false)
    const writeRes = await giteeFetch(url, {
      method: sha ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        access_token: token,
        content,
        message,
        ...(sha ? { sha } : {}),
      }),
    })
    if (writeRes.ok) return
    // 400 可能是文件已存在（并发/刚建好），和冲突一样重新取 sha 重试一次
    if ((writeRes.status === 400 || writeRes.status === 409 || writeRes.status === 422) && attempt === 0) continue
    throw giteeError(writeRes.status, true)
  }
}
