import type { ReactNode } from 'react'
import { LibraryProvider } from './app/library'
import { usePageTurner } from './app/pageTurner'
import { useRoute } from './app/router'
import { SettingsProvider, useSettings } from './app/settings'
import { UserDataProvider } from './app/userdata'
import { I18nProvider } from './i18n'
import { HomePage } from './ui/home'
import { ChapterPage, FollowingPage, ProfilePage } from './ui/pages'
import { ToastProvider } from './ui/toast'
import { UpdatePrompt } from './ui/UpdatePrompt'

function Routes() {
  usePageTurner() // 蓝牙翻页器/键盘翻页键，全局生效
  const route = useRoute()
  switch (route.page) {
    case 'home':
      return <HomePage />
    case 'following':
      return <FollowingPage />
    case 'profile':
      return <ProfilePage bookId={route.bookId} />
    case 'chapter':
      return <ChapterPage bookId={route.bookId} chapter={route.chapter} at={route.at} />
  }
}

function Localized({ children }: { children: ReactNode }) {
  const [{ lang }] = useSettings()
  return <I18nProvider lang={lang}>{children}</I18nProvider>
}

export default function App() {
  return (
    <SettingsProvider>
      <Localized>
        <ToastProvider>
          <LibraryProvider>
            <UserDataProvider>
              <Routes />
              <UpdatePrompt />
            </UserDataProvider>
          </LibraryProvider>
        </ToastProvider>
      </Localized>
    </SettingsProvider>
  )
}
