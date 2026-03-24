'use client'

import './globals.css'
import { PostHogProvider, ThemeProvider } from './providers'
import { Toaster } from '@/components/ui/toaster'
import { Analytics } from '@vercel/analytics/next'
import { Inter } from 'next/font/google'
import { PRODUCT_NAME, PRODUCT_DESCRIPTION } from '@/constants'
import { AuthDialog } from '@/components/auth-dialog'
import { NavBar } from '@/components/navbar'
import { useAuth } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { useState } from 'react'
import { ViewType } from '@/components/auth'

const inter = Inter({ subsets: ['latin'] })

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const [isAuthDialogOpen, setAuthDialog] = useState(false)
  const [authView, setAuthView] = useState<ViewType>('sign_in')
  const { session } = useAuth(setAuthDialog, setAuthView)

  function logout() {
    supabase
      ? supabase.auth.signOut()
      : console.warn('Supabase is not initialized')
  }

  return (
    <html lang="en" suppressHydrationWarning>
      <PostHogProvider>
        <body className={inter.className}>
          <ThemeProvider
            attribute="class"
            defaultTheme="dark"
            enableSystem
            disableTransitionOnChange
          >
            {supabase && (
              <AuthDialog
                open={isAuthDialogOpen}
                setOpen={setAuthDialog}
                view={authView}
                supabase={supabase}
              />
            )}
            <NavBar
              session={session}
              showLogin={() => setAuthDialog(true)}
              signOut={logout}
              onSocialClick={() => {}}
              onClear={() => {}}
              canClear={false}
              canUndo={false}
              onUndo={() => {}}
            />
            {children}
          </ThemeProvider>
          <Toaster />
          <Analytics />
        </body>
      </PostHogProvider>
    </html>
  )
}
