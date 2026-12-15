import { describe, expect, it } from 'vitest'
import { contactLinks } from './about'

describe('contactLinks', () => {
  it('留空的项不显示', () => {
    expect(contactLinks({ instagram: '', website: '', email: '', github: '' })).toEqual([])
  })

  it('补全链接，去掉多余的 @ 和协议头', () => {
    const links = contactLinks({ instagram: '@reader', website: 'example.com/', email: 'a@b.co', github: 'octo' })
    expect(links).toEqual([
      { kind: 'instagram', label: '@reader', href: 'https://www.instagram.com/reader/' },
      { kind: 'website', label: 'example.com', href: 'https://example.com/' },
      { kind: 'email', label: 'a@b.co', href: 'mailto:a@b.co' },
      { kind: 'github', label: 'octo', href: 'https://github.com/octo' },
    ])
  })

  it('GitHub 可以填仓库或完整网址', () => {
    const repo = (github: string) => contactLinks({ instagram: '', website: '', email: '', github })[0]
    expect(repo('miazhang2025/doomread')).toEqual({ kind: 'github', label: 'miazhang2025/doomread', href: 'https://github.com/miazhang2025/doomread' })
    expect(repo('https://github.com/miazhang2025/doomread/')).toEqual(repo('miazhang2025/doomread'))
  })

  it('网站保留原有协议', () => {
    expect(contactLinks({ instagram: '', website: 'http://x.org', email: '', github: '' })[0]).toMatchObject({ label: 'x.org', href: 'http://x.org' })
  })
})
