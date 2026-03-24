'use client'

import { ViewType } from '@/components/auth'
import { AuthDialog } from '@/components/auth-dialog'
import { Chat } from '@/components/chat'
import { ChatInput } from '@/components/chat-input'
import { ChatPicker } from '@/components/chat-picker'
import { ChatSettings } from '@/components/chat-settings'
import { NavBar } from '@/components/navbar'
import { Preview } from '@/components/preview'
import { useAuth } from '@/lib/auth'
import { Message } from '@/lib/messages'
import { LLMModelConfig } from '@/lib/models'
import modelsList from '@/lib/models.json'
import { FragmentSchema } from '@/lib/schema'
import { supabase } from '@/lib/supabase'
import templates from '@/lib/templates'
import { ExecutionResult } from '@/lib/types'
import { DeepPartial, DefaultChatTransport } from 'ai'
import { useChat } from '@ai-sdk/react'
import { usePostHog } from 'posthog-js/react'
import { SetStateAction, useEffect, useState } from 'react'
import { useLocalStorage } from 'usehooks-ts'
import { PRODUCT_GITHUB_URL, CONTACT_TWITTER, CONTACT_DISCORD } from '@/constants'
import type { AgentUIMessage } from '@/ai/agent'

export default function Home() {
  const [chatInput, setChatInput] = useLocalStorage('chat', '')
  const [files, setFiles] = useState<File[]>([])
  const [selectedTemplate, setSelectedTemplate] = useState<string>('auto')
  const [languageModel, setLanguageModel] = useLocalStorage<LLMModelConfig>(
    'languageModel',
    { model: 'claude-sonnet-4-20250514' },
  )

  const posthog = usePostHog()

  const [result, setResult] = useState<ExecutionResult>()
  const [fragment, setFragment] = useState<DeepPartial<FragmentSchema>>()
  const [currentTab, setCurrentTab] = useState<'code' | 'fragment'>('code')
  const [isPreviewLoading, setIsPreviewLoading] = useState(false)
  const [isAuthDialogOpen, setAuthDialog] = useState(false)
  const [authView, setAuthView] = useState<ViewType>('sign_in')
  const [isRateLimited, setIsRateLimited] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [threadId, setThreadId] = useState<string>(() => `thread-${Date.now()}`)
  const [sandboxId, setSandboxId] = useState<string | null>(null)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const { session } = useAuth(setAuthDialog, setAuthView)
  const [useMorphApply, setUseMorphApply] = useLocalStorage(
    'useMorphApply',
    process.env.NEXT_PUBLIC_USE_MORPH_APPLY === 'true',
  )

  const filteredModels = modelsList.models.filter((model) => {
    if (process.env.NEXT_PUBLIC_HIDE_LOCAL_MODELS) {
      return model.providerId !== 'ollama'
    }
    return true
  })

  const defaultModel = filteredModels.find(
    (model) => model.id === 'claude-sonnet-4-20250514',
  ) || filteredModels[0]

  const currentModel = filteredModels.find(
    (model) => model.id === languageModel.model,
  ) || defaultModel

  // Update localStorage if stored model no longer exists
  useEffect(() => {
    if (languageModel.model && !filteredModels.find((m) => m.id === languageModel.model)) {
      setLanguageModel({ ...languageModel, model: defaultModel.id })
    }
  }, [languageModel.model])

  const currentTemplate =
    selectedTemplate === 'auto'
      ? templates
      : { [selectedTemplate]: templates[selectedTemplate] }

  // Use skill-agent endpoint with useChat
  const apiEndpoint = '/api/skill-agent'
  const shouldUseMorph = false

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
      // Handle data parts containing sandbox info during streaming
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
      // Fetch sandboxId for this thread if not already set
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

  async function handleSubmitAuth(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()

    if (!session) {
      return setAuthDialog(true)
    }

    if (isLoading) {
      stop()
    }

    // Send message using useChat
    sendMessage({ text: chatInput })

    setChatInput('')
    setFiles([])
    setCurrentTab('code')
    setIsPreviewLoading(true)

    posthog.capture('chat_submit', {
      template: selectedTemplate,
      model: languageModel.model,
    })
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

  function logout() {
    supabase
      ? supabase.auth.signOut()
      : console.warn('Supabase is not initialized')
  }

  function handleLanguageModelChange(e: LLMModelConfig) {
    setLanguageModel({ ...languageModel, ...e })
  }

  function handleSocialClick(target: 'github' | 'x' | 'discord') {
    if (target === 'github') {
      window.open(PRODUCT_GITHUB_URL, '_blank')
    } else if (target === 'x') {
      window.open(CONTACT_TWITTER, '_blank')
    } else if (target === 'discord') {
      window.open(CONTACT_DISCORD, '_blank')
    }

    posthog.capture(`${target}_click`)
  }

  function handleClearChat() {
    stop()
    setChatInput('')
    setFiles([])
    setMessages([])
    setFragment(undefined)
    setResult(undefined)
    setCurrentTab('code')
    setIsPreviewLoading(false)
    setThreadId(`thread-${Date.now()}`)
    setSandboxId(null)
    setSessionId(null)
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

  // Convert AgentUIMessage[] to legacy Message[] for backward compatibility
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
    <main className="flex min-h-screen max-h-screen">
      {supabase && (
        <AuthDialog
          open={isAuthDialogOpen}
          setOpen={setAuthDialog}
          view={authView}
          supabase={supabase}
        />
      )}
      <div className="grid w-full md:grid-cols-2">
        <div
          className={`flex flex-col w-full max-h-full max-w-[800px] mx-auto px-4 overflow-auto ${fragment ? 'col-span-1' : 'col-span-2'}`}
        >
          <NavBar
            session={session}
            showLogin={() => setAuthDialog(true)}
            signOut={logout}
            onSocialClick={handleSocialClick}
            onClear={handleClearChat}
            canClear={chatMessages.length > 0}
            canUndo={chatMessages.length > 1 && !isLoading}
            onUndo={handleUndo}
          />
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
            isMultiModal={currentModel?.multiModal || false}
            files={files}
            handleFileChange={handleFileChange}
          >
            <ChatPicker
              templates={templates}
              selectedTemplate={selectedTemplate}
              onSelectedTemplateChange={setSelectedTemplate}
              models={filteredModels}
              languageModel={languageModel}
              onLanguageModelChange={handleLanguageModelChange}
            />
            <ChatSettings
              languageModel={languageModel}
              onLanguageModelChange={handleLanguageModelChange}
              apiKeyConfigurable={!process.env.NEXT_PUBLIC_NO_API_KEY_INPUT}
              baseURLConfigurable={!process.env.NEXT_PUBLIC_NO_BASE_URL_INPUT}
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
