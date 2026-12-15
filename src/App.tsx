import { useEffect } from 'react'
import { DEMO, DEMO_SAMPLE, LibraryProvider, useLibrary } from './app/library'
import { href, useRoute } from './app/router'
import { SettingsProvider } from './app/settings'
import { UserDataProvider } from './app/userdata'
import { ToastProvider } from './ui/toast'
import { UpdatePrompt } from './ui/UpdatePrompt'
import { ChapterPage, FollowingPage, ProfilePage } from './ui/pages'

// 展示版：不带路径打开时直接进入示例书主页。只跳一次；用户在书加载完之前自己点了别处，就不再跳。
// 只有完全不带 hash 才算；#/ 是明确要去书架
let landing = DEMO && !location.hash
if (landing) addEventListener('hashchange', () => (landing = false), { once: true })

function DemoLanding() {
  const { books } = useLibrary()
  useEffect(() => {
    if (!landing) return
    const sample = books.find((b) => b.sample === DEMO_SAMPLE)
    if (!sample) return
    landing = false
    location.replace(href.profile(sample.book.id))
  }, [books])
  return null
}

function Routes() {
  const route = useRoute()
  switch (route.page) {
    case 'following':
      return <FollowingPage />
    case 'profile':
      return <ProfilePage bookId={route.bookId} />
    case 'chapter':
      return <ChapterPage bookId={route.bookId} chapter={route.chapter} at={route.at} />
  }
}

export default function App() {
  return (
    <SettingsProvider>
      <ToastProvider>
        <LibraryProvider>
          <UserDataProvider>
            <DemoLanding />
            <Routes />
            <UpdatePrompt />
          </UserDataProvider>
        </LibraryProvider>
      </ToastProvider>
    </SettingsProvider>
  )
}
