import { MastraSandbox } from '@mastra/core/workspace'
import type {
  WorkspaceSandbox,
  CommandResult,
  ExecuteCommandOptions,
  SandboxInfo,
  MountResult,
  ProviderStatus,
} from '@mastra/core/workspace'
import type { WorkspaceFilesystem } from '@mastra/core/workspace'
import { Daytona, Sandbox } from '@daytonaio/sdk'

export interface DaytonaSandboxOptions {
  /** Daytona API key (uses DAYTONA_API_KEY env if not provided) */
  apiKey?: string
  /** Daytona organization ID */
  organizationId?: string
  /** Daytona API URL */
  apiUrl?: string
  /** Snapshot to use for sandbox */
  snapshot?: string
  /** Sandbox name */
  name?: string
  /** Auto-delete interval in seconds */
  autoDeleteInterval?: number
  /** Existing sandbox ID to connect to */
  sandboxId?: string
}

export class DaytonaSandbox extends MastraSandbox implements WorkspaceSandbox {
  readonly id: string
  readonly name = 'Daytona Sandbox'
  readonly provider = 'daytona'
  status: ProviderStatus = 'pending'

  private daytona: Daytona
  private sandbox: Sandbox | null = null
  private sessionId: string | null = null
  private options: DaytonaSandboxOptions

  constructor(options: DaytonaSandboxOptions = {}) {
    super({ name: 'Daytona Sandbox' })

    this.options = options
    this.id = options.sandboxId || `daytona-${Date.now()}`

    const apiKey = options.apiKey || process.env.DAYTONA_API_KEY
    const organizationId = options.organizationId || process.env.DAYTONA_ORG_ID
    const apiUrl = options.apiUrl || process.env.DAYTONA_API_URL || 'https://app.daytona.io/api'

    if (!apiKey) {
      throw new Error('DAYTONA_API_KEY environment variable is required')
    }

    this.daytona = new Daytona({ apiKey, organizationId, apiUrl })
  }

  async start(): Promise<void> {
    if (this.sandbox) return

    this.status = 'initializing'

    if (this.options.sandboxId) {
      this.sandbox = await this.daytona.get(this.options.sandboxId)
    } else {
      this.sandbox = await this.daytona.create({
        snapshot: this.options.snapshot || process.env.DAYTONA_SNAPSHOT_NAME || 'pdf-edit-minimal',
        public: true,
        name: this.options.name || `mastra-${Date.now()}`,
        autoDeleteInterval: this.options.autoDeleteInterval || 300,
      })
    }

    await this.sandbox.waitUntilStarted(300)

    this.sessionId = `session-${Date.now()}`
    await this.sandbox.process.createSession(this.sessionId)

    this.status = 'running'
  }

  async stop(): Promise<void> {
    // Daytona doesn't have a stop, only destroy
  }

  async destroy(): Promise<void> {
    this.status = 'stopping'
    if (this.sandbox) {
      try {
        await this.sandbox.delete()
      } catch {
        // Ignore cleanup errors
      }
      this.sandbox = null
      this.sessionId = null
    }
    this.status = 'stopped'
  }

  async isReady(): Promise<boolean> {
    return this.sandbox !== null && this.status === 'running'
  }

  async getInfo(): Promise<SandboxInfo> {
    return {
      id: this.id,
      name: this.name,
      status: this.sandbox ? 'running' : 'pending',
      provider: this.provider,
      createdAt: new Date(),
      metadata: {
        sandboxId: this.sandbox?.id,
        sessionId: this.sessionId,
      },
    }
  }

  getInstructions(): string {
    return `Code is executed in a Daytona sandbox. Files are written to and read from the sandbox filesystem.
Commands run in the sandbox's shell environment with full Linux utilities available.
Use execute_command for running code, installing dependencies, and file operations.
The sandbox has access to standard development tools and package managers.`
  }

  async executeCommand(
    command: string,
    args?: string[],
    options?: ExecuteCommandOptions
  ): Promise<CommandResult> {
    if (!this.sandbox || !this.sessionId) {
      throw new Error('Sandbox not started. Call start() first.')
    }

    const fullCommand = args?.length ? `${command} ${args.map(a => `"${a}"`).join(' ')}` : command
    const startTime = Date.now()

    try {
      const result = await this.sandbox.process.executeSessionCommand(this.sessionId, {
        command: fullCommand,
        runAsync: false,
      })

      return {
        success: (result.exitCode ?? 0) === 0,
        exitCode: result.exitCode ?? 0,
        stdout: result.stdout || result.output || '',
        stderr: result.stderr || '',
        executionTimeMs: Date.now() - startTime,
      }
    } catch (e: any) {
      return {
        success: false,
        exitCode: 1,
        stdout: '',
        stderr: e.message || JSON.stringify(e),
        executionTimeMs: Date.now() - startTime,
      }
    }
  }

  async mount(filesystem: WorkspaceFilesystem, mountPath: string): Promise<MountResult> {
    // Daytona doesn't support FUSE mounting directly
    // Files should be synced via the filesystem tools instead
    return {
      success: false,
      mountPath,
      error: 'Direct mounting not supported in Daytona. Use filesystem tools to sync files.',
    }
  }

  async unmount(mountPath: string): Promise<void> {
    // No-op for Daytona
  }

  /** Get the underlying Daytona sandbox for direct access */
  getRawSandbox(): Sandbox | null {
    return this.sandbox
  }

  /** Get the session ID for direct process access */
  getSessionId(): string | null {
    return this.sessionId
  }
}
