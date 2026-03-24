import { Daytona } from '@daytonaio/sdk'

const activeSandboxes = new Map<string, { sandbox: any; sessionId: string }>()

// Store sandboxes for log streaming
export function registerSandbox(sandboxId: string, sandbox: any, sessionId: string) {
  activeSandboxes.set(sandboxId, { sandbox, sessionId })
}

export function unregisterSandbox(sandboxId: string) {
  activeSandboxes.delete(sandboxId)
}

export function getSandbox(sandboxId: string) {
  return activeSandboxes.get(sandboxId)
}

export async function GET(req: Request) {
  const url = new URL(req.url)
  const sandboxId = url.searchParams.get('sandboxId')
  const cmdId = url.searchParams.get('cmdId')
  const sessionIdParam = url.searchParams.get('sessionId')

  if (!sandboxId) {
    return new Response(
      JSON.stringify({ error: 'sandboxId is required' }),
      { status: 400 }
    )
  }

  let entry = activeSandboxes.get(sandboxId)
  let sandbox: any
  let sessionId: string

  if (entry) {
    sandbox = entry.sandbox
    sessionId = entry.sessionId
  } else if (sessionIdParam) {
    // Allow direct access with sessionId from query params
    const apiKey = process.env.DAYTONA_API_KEY
    const organizationId = process.env.DAYTONA_ORG_ID
    const apiUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api'
    
    const daytona = new Daytona({ apiKey, organizationId, apiUrl })
    try {
      sandbox = await daytona.get(sandboxId)
      sessionId = sessionIdParam
    } catch (err) {
      return new Response(
        JSON.stringify({ error: 'Sandbox not found' }),
        { status: 404 }
      )
    }
  } else {
    return new Response(
      JSON.stringify({ error: 'Sandbox not found. Provide sessionId in query params.' }),
      { status: 404 }
    )
  }

  // If cmdId provided, stream logs for specific command
  if (cmdId) {
    const encoder = new TextEncoder()
    const logStream = new ReadableStream({
      async start(controller) {
        try {
          await sandbox.process.getSessionCommandLogs(
            sessionId,
            cmdId,
            (stdout: string) => {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'stdout', data: stdout })}\n\n`))
            },
            (stderr: string) => {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'stderr', data: stderr })}\n\n`))
            }
          )
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'done' })}\n\n`))
          controller.close()
        } catch (err: any) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'error', data: err.message })}\n\n`))
          controller.close()
        }
      }
    })

    return new Response(logStream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    })
  }

  // Otherwise list all commands in the session
  return new Response(
    JSON.stringify({ sessionId, message: 'Provide cmdId to stream logs' })
  )
}

export async function POST(req: Request) {
  const { sandboxId, command, sessionId: sessionIdParam, stream = true } = await req.json()

  if (!sandboxId || !command) {
    return new Response(
      JSON.stringify({ error: 'sandboxId and command are required' }),
      { status: 400 }
    )
  }

  let entry = activeSandboxes.get(sandboxId)
  let sandbox: any
  let sessionId: string

  if (entry) {
    sandbox = entry.sandbox
    sessionId = entry.sessionId
  } else if (sessionIdParam) {
    // Allow direct access with sessionId from request body
    const apiKey = process.env.DAYTONA_API_KEY
    const organizationId = process.env.DAYTONA_ORG_ID
    const apiUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api'
    
    const daytona = new Daytona({ apiKey, organizationId, apiUrl })
    try {
      sandbox = await daytona.get(sandboxId)
      sessionId = sessionIdParam
    } catch (err) {
      return new Response(
        JSON.stringify({ error: 'Sandbox not found' }),
        { status: 404 }
      )
    }
  } else {
    return new Response(
      JSON.stringify({ error: 'Sandbox not found. Provide sessionId in request body.' }),
      { status: 404 }
    )
  }

  // Execute command asynchronously
  const cmdResult = await sandbox.process.executeSessionCommand(sessionId, {
    command,
    runAsync: true,
  })

  const cmdId = cmdResult.cmdId || ''

  if (!stream) {
    // Return immediately without streaming
    return new Response(JSON.stringify({ cmdId, ...cmdResult }))
  }

  // Stream logs via SSE
  const encoder = new TextEncoder()
  const execStream = new ReadableStream({
    async start(controller) {
      try {
        // Send command ID first
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'start', cmdId })}\n\n`))

        await sandbox.process.getSessionCommandLogs(
          sessionId,
          cmdId,
          (stdout: string) => {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'stdout', data: stdout })}\n\n`))
          },
          (stderr: string) => {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'stderr', data: stderr })}\n\n`))
          }
        )
        
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'done' })}\n\n`))
        controller.close()
      } catch (err: any) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'error', data: err.message })}\n\n`))
        controller.close()
      }
    }
  })

  return new Response(execStream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  })
}
