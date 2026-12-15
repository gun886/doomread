// 首页置顶介绍帖里的作者联系方式。留空的项不显示；四项都空时不显示“联系作者”。

export const CONTACT = {
  /** Instagram 用户名，不带 @ */
  instagram: 'cabbage_blame',
  /** 个人网站，完整网址 */
  website: 'cabbageblame.com',
  email: 'miazhang2025@gmail.com',
  /** GitHub 用户名或“用户名/仓库”，也可以填完整网址 */
  github: 'miazhang2025/doomread',
}

export interface ContactLink {
  kind: 'instagram' | 'website' | 'email' | 'github'
  label: string
  href: string
}

export function contactLinks(c = CONTACT): ContactLink[] {
  const out: ContactLink[] = []
  const ig = c.instagram.trim().replace(/^@/, '')
  if (ig) out.push({ kind: 'instagram', label: `@${ig}`, href: `https://www.instagram.com/${encodeURIComponent(ig)}/` })
  const site = c.website.trim()
  if (site) out.push({ kind: 'website', label: site.replace(/^https?:\/\//, '').replace(/\/$/, ''), href: /^https?:\/\//.test(site) ? site : `https://${site}` })
  const email = c.email.trim()
  if (email) out.push({ kind: 'email', label: email, href: `mailto:${email}` })
  const gh = c.github.trim().replace(/^@/, '').replace(/^(https?:\/\/)?(www\.)?github\.com\//, '').replace(/\/$/, '')
  if (gh) out.push({ kind: 'github', label: gh, href: `https://github.com/${gh.split('/').map(encodeURIComponent).join('/')}` })
  return out
}
