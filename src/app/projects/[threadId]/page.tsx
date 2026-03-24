'use client'

import { Chat } from '@/components/chat'
import { ChatInput } from '@/components/chat-input'
import { ChatPicker } from '@/components/chat-picker'
import { ChatSettings } from '@/components/chat-settings'
import { Preview } from '@/components/preview'
import { useAuth } from '@/lib/auth'
import { Message } from '@/lib/messages'
import { FragmentSchema } from '@/lib/schema'
import { ExecutionResult } from '@/lib/types'
import { DeepPartial, DefaultChatTransport } from 'ai'
import { useChat } from '@ai-sdk/react'
import { usePostHog } from 'posthog-js/react'
import { SetStateAction, useEffect, useState } from 'react'
import { useLocalStorage } from 'usehooks-ts'
import templates from '@/lib/templates'
import { PRODUCT_GITHUB_URL, CONTACT_TWITTER, CONTACT_DISCORD } from '@/constants'
import type { AgentUIMessage } from '@/ai/agent'

export default function ProjectPage({ params }: { params: { threadId: string } }) {
  const { threadId } = params
  const [chatInput, setChatInput] = useLocalStorage('chat', '')
  const [files, setFiles] = useState<File[]>([])
  const [selectedTemplate, setSelectedTemplate] = useState<string>('auto')
  const [isAuthDialogOpen, setAuthDialog] = useState(false)
  const [useMorphApply, setUseMorphApply] = useLocalStorage(
    'useMorphApply',
    process.env.NEXT_PUBLIC_USE_MORPH_APPLY === 'true',
  )
  const { session } = useAuth(setAuthDialog, () => {})

  const posthog = usePostHog()

  const [result, setResult] = useState<ExecutionResult>()
  const [fragment, setFragment] = useState<DeepPartial<FragmentSchema>>()
  const [currentTab, setCurrentTab] = useState<'code' | 'fragment'>('code')
  const [isPreviewLoading, setIsPreviewLoading] = useState(false)
  const [isRateLimited, setIsRateLimited] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [sandboxId, setSandboxId] = useState<string | null>(null)
  const [sessionId, setSessionId] = useState<string | null>(null)

  const currentTemplate =
    selectedTemplate === 'auto'
      ? templates
      : { [selectedTemplate]: templates[selectedTemplate] }

  const apiEndpoint = '/api/skill-agent'

  const {
    messages: chatMessages,
    sendMessage,
    status,
    stop,
    error,
    setMessages,
  } = useChat<AgentUIMessage>({
    transport: new DefaultChatTransport({
      api: apiEndpoint,
      prepareSendMessagesRequest: async ({ messages }) => {
        return {
          body: {
            messages,
            threadId,
          },
        }
      },
    }),
    onError: (err) => {
      console.error('Error submitting request:', err)
      if (err.message?.includes('limit')) {
        setIsRateLimited(true)
      }
      setErrorMessage(err.message)
    },
    onData: (dataPart) => {
      if (dataPart && typeof dataPart === 'object') {
        const data = dataPart as any
        if (data.sandboxId) setSandboxId(data.sandboxId)
        if (data.sessionId) setSessionId(data.sessionId)
        if (data.sbxId) setSandboxId(data.sbxId)
        if (data.previewUrl) {
          const skillResult = {
            url: data.previewUrl,
            sbxId: data.sbxId || sandboxId,
            template: data.template
          } as ExecutionResult
          setResult(skillResult)
          setCurrentTab('fragment')
        }
      }
    },
    onFinish: async ({ message }) => {
      if (!sandboxId) {
        try {
          const res = await fetch(`/api/skill-agent?threadId=${threadId}`)
          if (res.ok) {
            const data = await res.json()
            setSandboxId(data.sandboxId)
            setSessionId(data.sessionId)
          }
        } catch (err) {
          console.error('Failed to fetch sandbox info:', err)
        }
      }
      setIsPreviewLoading(false)
    },
  })

  const isLoading = status === 'streaming' || status === 'submitted'

  useEffect(() => {
    if (error) stop()
  }, [error])

  // Handle initial prompt from URL on mount
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search)
    const initialPrompt = urlParams.get('prompt')
    if (initialPrompt && chatMessages.length === 0) {
      sendMessage({ text: initialPrompt })
      setIsPreviewLoading(true)
      // Clear the prompt from URL
      window.history.replaceState({}, '', `/projects/${threadId}`)
    }
  }, [])

  async function handleSubmitAuth(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (isLoading) stop()
    sendMessage({ text: chatInput })
    setChatInput('')
    setFiles([])
    setCurrentTab('code')
    setIsPreviewLoading(true)
    posthog.capture('chat_submit', { template: selectedTemplate })
  }

  function retry() {
    if (chatMessages.length > 0) {
      const lastUserMessage = [...chatMessages].reverse().find(m => m.role === 'user')
      if (lastUserMessage) {
        const textPart = lastUserMessage.parts.find(p => p.type === 'text')
        if (textPart && textPart.type === 'text') {
          sendMessage({ text: textPart.text })
          setIsPreviewLoading(true)
        }
      }
    }
  }

  function handleSaveInputChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setChatInput(e.target.value)
  }

  function handleFileChange(change: SetStateAction<File[]>) {
    setFiles(change)
  }

  function setCurrentPreview(preview: {
    fragment: DeepPartial<FragmentSchema> | undefined
    result: ExecutionResult | undefined
  }) {
    setFragment(preview.fragment)
    setResult(preview.result)
  }

  function handleUndo() {
    setMessages((prev) => prev.slice(0, -2))
    setCurrentPreview({ fragment: undefined, result: undefined })
  }

  const messages: Message[] = chatMessages.map((m) => {
    const textContent = m.parts
      .filter(p => p.type === 'text')
      .map(p => ({ type: 'text' as const, text: (p as any).text }))

    const toolContent = m.parts
      .filter(p => p.type.startsWith('tool-'))
      .map(p => ({
        type: 'tool' as const,
        toolName: p.type.replace('tool-', ''),
        state: (p as any).state || 'output-available',
        input: (p as any).input,
        output: (p as any).output,
      }))

    return {
      role: m.role as 'user' | 'assistant',
      content: [...textContent, ...toolContent],
      object: undefined,
    }
  })

  return (
    <main className="flex min-h-[calc(100vh-64px)] max-h-[calc(100vh-64px)]">
      <div className="grid w-full md:grid-cols-2">
        <div
          className={`flex flex-col w-full max-h-full max-w-[800px] mx-auto px-4 overflow-auto ${fragment ? 'col-span-1' : 'col-span-2'}`}
        >
          <Chat
            messages={messages}
            isLoading={isLoading}
            setCurrentPreview={setCurrentPreview}
          />
          <ChatInput
            retry={retry}
            isErrored={error !== undefined}
            errorMessage={errorMessage}
            isLoading={isLoading}
            isRateLimited={isRateLimited}
            stop={stop}
            input={chatInput}
            handleInputChange={handleSaveInputChange}
            handleSubmit={handleSubmitAuth}
            files={files}
            handleFileChange={handleFileChange}
          >
            <ChatPicker
              templates={templates}
              selectedTemplate={selectedTemplate}
              onSelectedTemplateChange={setSelectedTemplate}
            />
            <ChatSettings
              useMorphApply={useMorphApply}
              onUseMorphApplyChange={setUseMorphApply}
            />
          </ChatInput>
        </div>
        <Preview
          teamID={undefined}
          accessToken={session?.access_token}
          selectedTab={currentTab}
          onSelectedTabChange={setCurrentTab}
          isChatLoading={isLoading}
          isPreviewLoading={isPreviewLoading}
          fragment={fragment}
          result={result as ExecutionResult}
          onClose={() => setFragment(undefined)}
          sandboxId={sandboxId || undefined}
          sessionId={sessionId || undefined}
        />
      </div>
    </main>
  )
}
