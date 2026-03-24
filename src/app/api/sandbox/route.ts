import { FragmentSchema } from '@/lib/schema'
import { ExecutionResultInterpreter, ExecutionResultWeb } from '@/lib/types'
import { Daytona, Image } from '@daytonaio/sdk'
import { getTemplateConfig } from '@/lib/templates'

const sandboxTimeout = 10 * 60 * 1000 // 10 minute in ms

export const maxDuration = 60

// Define a declarative image with all necessary dependencies for PDF rendering
const pdfRendererImage = Image.base('mcr.microsoft.com/playwright:v1.43.0-focal')
  .runCommands(
    'apt-get update && apt-get install -y python3 python3-pip libcairo2 libpango-1.0-0 libpangocairo-1.0-0 libpangoft2-1.0-0 libffi-dev libssl-dev libjpeg-dev zlib1g-dev libmagic1 fonts-dejavu fonts-liberation',
    'python3 -m pip install --no-cache-dir --upgrade pip',
    'python3 -m pip install --no-cache-dir reportlab weasyprint pdfplumber pypdf pillow',
    'npm install -g pnpm@9'
  )
  .workdir('/home/daytona')

export async function POST(req: Request) {
  const {
    fragment,
    userID,
    teamID,
    accessToken,
  }: {
    fragment: FragmentSchema
    userID: string | undefined
    teamID: string | undefined
    accessToken: string | undefined
  } = await req.json()
  console.log('fragment', fragment)
  console.log('userID', userID)

  const apiKey = process.env.DAYTONA_API_KEY
  const organizationId = process.env.DAYTONA_ORG_ID
  const apiUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api'

  if (!apiKey) {
    return new Response(
      JSON.stringify({ error: 'Missing DAYTONA_API_KEY' }),
      { status: 500 }
    )
  }

  const daytona = new Daytona({ apiKey, organizationId, apiUrl })

  // Create a sandbox with declarative image
  const sandbox = await daytona.create({
    image: pdfRendererImage,
    public: true,
    name: `fragment-${fragment.template}-${Date.now()}`,
    labels: {
      template: fragment.template,
      userID: userID ?? '',
      teamID: teamID ?? '',
    },
    autoDeleteInterval: -1,
  })

  await sandbox.waitUntilStarted(300)

  // Install packages
  if (fragment.has_additional_dependencies) {
    await sandbox.process.executeCommand(fragment.install_dependencies_command)
    console.log(
      `Installed dependencies: ${fragment.additional_dependencies.join(', ')} in sandbox ${sandbox.id}`,
    )
  }

  // Copy code to fs
  if (fragment.code && Array.isArray(fragment.code)) {
    for (const file of fragment.code) {
      await sandbox.fs.uploadFile(Buffer.from(file.file_content), file.file_path)
      console.log(`Copied file to ${file.file_path} in ${sandbox.id}`)
    }
  } else {
    await sandbox.fs.uploadFile(Buffer.from(fragment.code || ''), fragment.file_path)
    console.log(`Copied file to ${fragment.file_path} in ${sandbox.id}`)
  }

  // Execute code or return a URL to the running sandbox
  if (fragment.template === 'code-interpreter-v1') {
    const result = await sandbox.codeInterpreter.runCode(fragment.code || '')

    return new Response(
      JSON.stringify({
        sbxId: sandbox.id,
        template: fragment.template,
        stdout: result.stdout.split('\n'),
        stderr: result.stderr.split('\n'),
        runtimeError: result.error,
        cellResults: [],
      } as ExecutionResultInterpreter),
    )
  }

  // For web templates, start the service if a start command is defined
  const templateConfig = getTemplateConfig(fragment.template)
  if (templateConfig?.startCommand) {
    const startCmd = templateConfig.startCommand
    const port = fragment.port ?? templateConfig.port ?? 80
    console.log(`Starting service with command: ${startCmd} on port ${port}`)
    // Run start command in background
    await sandbox.process.executeCommand(`nohup ${startCmd} > /dev/null 2>&1 &`)
    // Wait for port to be open (max 30 seconds)
    const timeout = 30
    const startTime = Date.now()
    let portOpen = false
    while (Date.now() - startTime < timeout * 1000) {
      const check = await sandbox.process.executeCommand(`nc -z localhost ${port} && echo "open" || echo "closed"`)
        if (check.result.includes('open')) {
        portOpen = true
        break
      }
      await new Promise(resolve => setTimeout(resolve, 1000))
    }
    if (!portOpen) {
      console.warn(`Port ${port} not open after ${timeout}s, proceeding anyway`)
    }
  }

  const signed = await sandbox.getSignedPreviewUrl(fragment.port ?? templateConfig?.port ?? 80, 86400)
  return new Response(
    JSON.stringify({
      sbxId: sandbox.id,
      template: fragment.template,
      url: signed.url,
    } as ExecutionResultWeb),
  )
}
