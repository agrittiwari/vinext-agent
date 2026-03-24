import { Agent } from '@mastra/core/agent'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod'
import { createCodingGenerationAgent } from './coding-generation'

const codingGenerationAgent = createCodingGenerationAgent()

// Subagent tool that delegates to coding-generation
const pdfGenerationTool = createTool({
  id: 'generatePdf',
  description: `Generate a PDF document. Delegates to a specialized coding agent that:
  - Selects optimal engine (Template/Layout/Browser/Transform)
  - Generates code and executes in sandbox
  - Validates PDF output and retries if needed
  - Returns only when a valid PDF is produced`,
  inputSchema: z.object({
    prompt: z.string().describe('Detailed description of the PDF to generate'),
    maxRetries: z.number().optional().default(3),
  }),
  execute: async ({ prompt }) => {
    const result = await codingGenerationAgent.generate(
      `Generate a PDF: ${prompt}`
    )
    return result.text
  },
})

// Agent instructions
const agentInstructions = `
# PDF Skill Agent

You are a PDF processing assistant. When users request PDF generation or manipulation,
use the generatePdf tool to create high-quality PDFs.

## Capabilities

The generatePdf tool handles:
- **Structured Documents**: Invoices, reports, resumes, certificates
- **Layout Control**: Precise positioning, custom drawings
- **Web Capture**: Convert websites, preserve designs
- **PDF Transform**: Watermarks, merges, modifications

## Workflow

1. Understand the user's PDF requirements
2. Call generatePdf with a detailed prompt
3. The tool automatically:
   - Selects the best engine
   - Generates and validates code
   - Retries if needed
   - Returns only when a valid PDF is ready

## Response

When the tool completes:
- Summarize what was generated
- Include the engine used and quality score
- Mention any important details about the output
`

export const skillAgent = new Agent({
  id: 'skill-agent',
  name: 'Skill Agent',
  instructions: agentInstructions,
  model: 'openai/gpt-4o',
  tools: {
    generatePdf: pdfGenerationTool,
  },
  defaultOptions: { maxSteps: 10 },
})
