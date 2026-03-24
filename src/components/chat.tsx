import { Message } from '@/lib/messages'
import { FragmentSchema } from '@/lib/schema'
import { ExecutionResult } from '@/lib/types'
import { DeepPartial } from 'ai'
import { useEffect } from 'react'

// Tool display configuration
const TOOL_DISPLAY_NAMES: Record<string, string> = {
  readFile: 'Read File',
  bash: 'Bash Command',
  bashStream: 'Bash Stream',
  loadSkill: 'Load Skill',
  runCode: 'Run Code',
  createCodeContext: 'Create Context',
  deleteCodeContext: 'Delete Context',
  executeCommand: 'Execute Command',
  coding: 'PDF Generator',
  selectEngine: 'Select Engine',
  generatePdfCode: 'Generate Code',
  executeCode: 'Execute Code',
  checkPdfExists: 'Check PDF',
  evaluatePdfResult: 'Evaluate Result',
  renderWebToPdf: 'Web to PDF',
  renderTemplateToPdf: 'Template to PDF',
  mergePdfs: 'Merge PDFs',
  rewritePdfLinks: 'Rewrite Links',
  overlayElements: 'Overlay Elements',
  drawCustomLayout: 'Draw Layout',
}

function getToolDisplayName(toolName: string): string {
  return TOOL_DISPLAY_NAMES[toolName] || toolName
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (s: string) => s.toUpperCase())
    .trim()
}

function ToolStatusIcon({ state }: { state: string }) {
  if (state === 'input-streaming' || state === 'input-available') {
    return (
      <div className="w-4 h-4 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
    )
  }
  if (state === 'output-available') {
    return (
      <div className="w-4 h-4 rounded-full bg-green-500 flex items-center justify-center">
        <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
        </svg>
      </div>
    )
  }
  if (state === 'output-error') {
    return (
      <div className="w-4 h-4 rounded-full bg-red-500 flex items-center justify-center">
        <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </div>
    )
  }
  return null
}

function ToolPartView({ content }: { content: any }) {
  const { toolName, state, input, output } = content
  const isStreaming = state === 'input-streaming'
  const isRunning = state === 'input-available'
  const isComplete = state === 'output-available'
  const isError = state === 'output-error'
  const isLoading = isStreaming || isRunning

  const displayName = getToolDisplayName(toolName)

  return (
    <div className="my-2 rounded-lg border border-zinc-200 dark:border-zinc-700 overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2 bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200 dark:border-zinc-700">
        <ToolStatusIcon state={state} />
        <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300 font-mono">
          {'>'}
        </span>
        <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          {displayName}
        </span>
        <span className="text-xs text-zinc-500 dark:text-zinc-400 ml-auto">
          {isStreaming ? 'Typing...' :
           isRunning ? 'Running...' :
           isComplete ? 'Done' : 'Error'}
        </span>
      </div>
      
      {/* Input */}
      {input && Object.keys(input).length > 0 && (
        <div className="px-3 py-2 text-xs bg-white dark:bg-zinc-900">
          <div className="text-zinc-500 dark:text-zinc-400 mb-1 font-medium">Input</div>
          <pre className="whitespace-pre-wrap text-zinc-700 dark:text-zinc-300 font-mono max-h-32 overflow-auto">
            {JSON.stringify(input, null, 2)}
          </pre>
        </div>
      )}

      {/* Output */}
      {isComplete && output !== undefined && (
        <div className="px-3 py-2 text-xs bg-white dark:bg-zinc-900 border-t border-zinc-100 dark:border-zinc-800">
          <div className="text-zinc-500 dark:text-zinc-400 mb-1 font-medium">Output</div>
          <pre className="whitespace-pre-wrap text-zinc-700 dark:text-zinc-300 font-mono max-h-40 overflow-auto">
            {typeof output === 'string' ? output : JSON.stringify(output, null, 2)}
          </pre>
        </div>
      )}

      {/* Error */}
      {isError && output !== undefined && (
        <div className="px-3 py-2 text-xs bg-red-50 dark:bg-red-900/20 border-t border-red-100 dark:border-red-800">
          <div className="text-red-600 dark:text-red-400 mb-1 font-medium">Error</div>
          <pre className="whitespace-pre-wrap text-red-700 dark:text-red-300 font-mono">
            {typeof output === 'string' ? output : JSON.stringify(output, null, 2)}
          </pre>
        </div>
      )}
    </div>
  )
}

export function Chat({
  messages,
  isLoading,
  setCurrentPreview,
}: {
  messages: Message[]
  isLoading: boolean
  setCurrentPreview: (preview: {
    fragment: DeepPartial<FragmentSchema> | undefined
    result: ExecutionResult | undefined
  }) => void
}) {
  useEffect(() => {
    const chatContainer = document.getElementById('chat-container')
    if (chatContainer) {
      chatContainer.scrollTop = chatContainer.scrollHeight
    }
  }, [JSON.stringify(messages)])

  return (
    <div
      id="chat-container"
      className="flex flex-col pb-12 gap-2 overflow-y-auto max-h-full"
    >
      {messages.map((message: Message, index: number) => (
        <div
          className={`flex flex-col px-4 shadow-sm whitespace-pre-wrap ${message.role !== 'user' ? 'bg-accent dark:bg-white/5 border text-accent-foreground dark:text-muted-foreground py-4 rounded-2xl gap-4 w-full' : 'bg-gradient-to-b from-black/5 to-black/10 dark:from-black/30 dark:to-black/50 py-2 rounded-xl gap-2 w-fit'} font-serif`}
          key={index}
        >
          {message.content.map((content, id) => {
            if (content.type === 'text') {
              return <div key={id}>{content.text}</div>
            }
            if (content.type === 'image') {
              return (
                <img
                  key={id}
                  src={content.image}
                  alt="fragment"
                  className="mr-2 inline-block w-12 h-12 object-cover rounded-lg bg-white mb-2"
                />
              )
            }
            if (content.type === 'tool') {
              return <ToolPartView key={id} content={content} />
            }
          })}
          {message.object && (
            <div
              onClick={() =>
                setCurrentPreview({
                  fragment: message.object,
                  result: message.result,
                })
              }
              className="py-2 pl-2 w-full md:w-max flex items-center border rounded-xl select-none hover:bg-white dark:hover:bg-white/5 hover:cursor-pointer"
            >
              <div className="rounded-[0.5rem] w-10 h-10 bg-black/5 dark:bg-white/5 self-stretch flex items-center justify-center">
                <svg className="w-5 h-5 text-[#FF8800]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              </div>
              <div className="pl-2 pr-4 flex flex-col">
                <span className="font-bold font-sans text-sm text-primary">
                  {message.object.title}
                </span>
                <span className="font-sans text-sm text-muted-foreground">
                  Click to see fragment
                </span>
              </div>
            </div>
          )}
        </div>
      ))}
      {isLoading && (
        <div className="flex items-center gap-1 text-sm text-muted-foreground">
          <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
          <span>Generating...</span>
        </div>
      )}
    </div>
  )
}
