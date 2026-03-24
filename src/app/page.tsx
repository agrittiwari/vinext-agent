'use client'

import { ChatInput } from '@/components/chat-input'
import { ChatPicker } from '@/components/chat-picker'
import { ChatSettings } from '@/components/chat-settings'
import { useAuth } from '@/lib/auth'
import templates from '@/lib/templates'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useLocalStorage } from 'usehooks-ts'
import { PRODUCT_GITHUB_URL, CONTACT_TWITTER, CONTACT_DISCORD } from '@/constants'

export default function Home() {
  const router = useRouter()
  const [chatInput, setChatInput] = useLocalStorage('chat', '')
  const [files, setFiles] = useState<File[]>([])
  const [selectedTemplate, setSelectedTemplate] = useState<string>('auto')
  const [isAuthDialogOpen, setAuthDialog] = useState(false)
  const [useMorphApply, setUseMorphApply] = useLocalStorage(
    'useMorphApply',
    process.env.NEXT_PUBLIC_USE_MORPH_APPLY === 'true',
  )
  const { session } = useAuth(setAuthDialog, () => {})

  function handleSubmitAuth(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()

    if (!session) {
      return
    }

    if (!chatInput.trim()) return

    // Navigate to new project thread
    const threadId = `thread-${Date.now()}`
    router.push(`/projects/${threadId}?prompt=${encodeURIComponent(chatInput)}`)
    setChatInput('')
    setFiles([])
  }

  function handleSaveInputChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setChatInput(e.target.value)
  }

  function handleFileChange(change: React.SetStateAction<File[]>) {
    setFiles(change)
  }

  function handleClearChat() {
    setChatInput('')
    setFiles([])
  }

  return (
    <main className="flex min-h-screen items-center justify-center">
      <div className="w-full max-w-2xl px-4">
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold mb-4">AI PDF Generator</h1>
          <p className="text-muted-foreground">
            Describe the PDF you want to create and let AI generate it for you.
          </p>
        </div>

        <div className="bg-card rounded-xl shadow-lg p-4">
          <form onSubmit={handleSubmitAuth}>
            <textarea
              className="w-full min-h-[120px] p-3 bg-transparent resize-none outline-none text-lg placeholder:text-muted-foreground"
              placeholder="Describe the PDF you want to generate..."
              value={chatInput}
              onChange={handleSaveInputChange}
            />
            <div className="flex items-center justify-between pt-2 border-t">
              <div className="flex items-center gap-2">
                <ChatPicker
                  templates={templates}
                  selectedTemplate={selectedTemplate}
                  onSelectedTemplateChange={setSelectedTemplate}
                />
                <ChatSettings
                  useMorphApply={useMorphApply}
                  onUseMorphApplyChange={setUseMorphApply}
                />
              </div>
              <button
                type="submit"
                disabled={!chatInput.trim()}
                className="px-4 py-2 bg-primary text-primary-foreground rounded-lg disabled:opacity-50 disabled:cursor-not-allowed hover:bg-primary/90 transition-colors"
              >
                Generate PDF
              </button>
            </div>
          </form>
        </div>
      </div>
    </main>
  )
}
