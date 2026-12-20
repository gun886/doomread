// 手机生词同步传输层：GitHub Contents API 写入私有仓库 gun886/doomread-vocab。
// 只在手机（非低性能设备）动态加载，文石不加载这份代码。
// token 的 localStorage key 与之前完全一致，本机已填好的不用重填。

import { VOCAB_REPO, deviceId, deviceLabel, extractToken, textToB64 } from './vocab'

export const VOCAB_OWNER = 'gun886'
const GITHUB_API = `https://api.github.com/repos/${VOCAB_OWNER}/${VOCAB_REPO}/contents`
const TOKEN_KEY = 'doomread:githubToken'

export function getGithubToken(): string {
  return localStorage.getItem(TOKEN_KEY) ?? ''
}

export function setGithubToken(t: string) {
  const token = extractToken(t) ?? t.trim()
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

export function missingConfigError(): string | null {
  return getGithubToken() ? null : '还没导入 GitHub token'
}

function githubError(status: number): Error {
  if (status === 401) return new Error('GitHub token 无效或已过期，请重新生成后导入')
  if (status === 403) return new Error('GitHub 拒绝访问，请确认 token 已授权 doomread-vocab 仓库且 Contents 是 Read and write')
  if (status === 404) return new Error('找不到私有仓库 doomread-vocab，请确认仓库已创建、token 已授权这个仓库')
  if (status === 409 || status === 422) return new Error('同步版本冲突，请稍后再点立即同步')
  return new Error(`GitHub 同步返回 ${status}`)
}

/** 网络层失败（连不上）和 GitHub 返回错误状态分开提示 */
async function githubFetch(url: string, token: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        ...(init?.headers ?? {}),
      },
    })
  } catch {
    throw new Error('连不上 GitHub（网络问题），生词先存在本机，联网后打开应用或点立即同步补传')
  }
}

/** 写入本机设备的加密生词文件：GitHub Contents API 统一 PUT，
 *  文件存在时带 sha 更新，冲突时重新取 sha 重试一次 */
export async function putVocabFile(payload: string): Promise<void> {
  const token = getGithubToken()
  const url = `${GITHUB_API}/vocab/${deviceId()}.json`
  for (let attempt = 0; attempt < 2; attempt++) {
    let sha: string | undefined
    const getRes = await githubFetch(url, token)
    if (getRes.ok) sha = ((await getRes.json()) as { sha?: string }).sha
    else if (getRes.status !== 404) throw githubError(getRes.status)
    const writeRes = await githubFetch(url, token, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `vocab sync from ${deviceLabel()}`,
        content: textToB64(payload),
        ...(sha ? { sha } : {}),
      }),
    })
    if (writeRes.ok) return
    if ((writeRes.status === 409 || writeRes.status === 422) && attempt === 0) continue
    throw githubError(writeRes.status)
  }
}
