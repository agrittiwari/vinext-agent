import { Agent } from '@mastra/core/agent'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod'
import { Daytona, Sandbox } from '@daytonaio/sdk'
import { generateText, Output } from 'ai'

// ============================================
// Types
// ============================================

type EngineType = 'browser' | 'layout' | 'template' | 'transform'

interface EngineDecision {
  engine: EngineType
  reason: string
  confidence: number
}

interface GenerationResult {
  success: boolean
  pdfPath?: string
  code: string
  engine: EngineType
  score: number
  attemptsRequired: number
  errors?: string[]
}

// ============================================
// Daytona Sandbox Helpers
// ============================================

function getDaytonaClient(): Daytona {
  const apiKey = process.env.DAYTONA_API_KEY
  const organizationId = process.env.DAYTONA_ORG_ID
  const apiUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api'
  if (!apiKey) throw new Error('DAYTONA_API_KEY environment variable is required')
  return new Daytona({ apiKey, organizationId, apiUrl })
}

async function createSandbox(): Promise<Sandbox> {
  const daytona = getDaytonaClient()
  const sandbox = await daytona.create({
    snapshot: process.env.DAYTONA_SNAPSHOT_NAME || 'pdf-edit-minimal',
    public: true,
    name: `pdf-gen-${Date.now()}`,
    autoDeleteInterval: 300,
  })
  await sandbox.waitUntilStarted(300)
  return sandbox
}

async function runCodeInSandbox(
  sandbox: Sandbox,
  code: string
): Promise<{ success: boolean; output: string; error?: string; pdfExists: boolean; pdfPaths: string[] }> {
  const sessionId = `eval-${Date.now()}`
  await sandbox.process.createSession(sessionId)

  const escapedCode = code.replace(/'/g, "'\\''")
  await sandbox.process.executeSessionCommand(sessionId, {
    command: `cat > main.js << 'EOF'\n${escapedCode}\nEOF`,
    runAsync: false,
  })

  await sandbox.process.executeSessionCommand(sessionId, {
    command: '[ -f package.json ] && npm install --silent 2>/dev/null || true',
    runAsync: false,
  })

  const result = await sandbox.process.executeSessionCommand(sessionId, {
    command: 'node main.js',
    runAsync: false,
  })

  const pdfCheck = await sandbox.process.executeSessionCommand(sessionId, {
    command: 'find . -name "*.pdf" -type f 2>/dev/null | head -10',
    runAsync: false,
  })

  const pdfPaths = (pdfCheck.stdout || pdfCheck.output || '')
    .split('\n').filter((p: string) => p.trim().length > 0).map((p: string) => p.trim())

  return {
    success: (result.exitCode ?? 0) === 0,
    output: result.stdout || result.output || '',
    error: result.stderr || undefined,
    pdfExists: pdfPaths.length > 0,
    pdfPaths,
  }
}

// ============================================
// Engine Selection
// ============================================

function analyzeUserIntent(prompt: string): EngineDecision {
  const lower = prompt.toLowerCase()

  if (lower.includes('watermark') || lower.includes('merge') || lower.includes('split') ||
      lower.includes('add page') || lower.includes('inject') || lower.includes('existing pdf') || lower.includes('modify pdf')) {
    return { engine: 'transform', reason: 'Transform existing PDF', confidence: 0.9 }
  }
  if (lower.includes('convert') || lower.includes('website') || lower.includes('preserve design') || lower.includes('documentation')) {
    return { engine: 'browser', reason: 'Web content capture', confidence: 0.85 }
  }
  if (lower.includes('invoice') || lower.includes('report') || lower.includes('resume') || lower.includes('certificate') ||
      lower.includes('letter') || lower.includes('contract') || lower.includes('receipt')) {
    return { engine: 'template', reason: 'Structured document', confidence: 0.85 }
  }
  if (lower.includes('exact position') || lower.includes('coordinates') || lower.includes('draw') || lower.includes('overlay')) {
    return { engine: 'layout', reason: 'Precise positioning', confidence: 0.85 }
  }

  return { engine: 'template', reason: 'General PDF generation', confidence: 0.7 }
}

// ============================================
// Code Generation Prompt Templates
// ============================================

const CODE_TEMPLATES: Record<EngineType, string> = {
  template: `Generate complete, runnable Node.js code using HTML + Playwright to create a PDF.

Requirements:
- Use Playwright to render HTML to PDF
- Output file must be named "output.pdf"
- Self-contained code with all require() statements
- Include error handling with try/catch

Example structure:
const { chromium } = require('playwright');
const fs = require('fs');

(async () => {
  const html = \`<!DOCTYPE html><html><head><style>/* your CSS */</style></head><body>/* your content */</body></html>\`;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.pdf({ path: 'output.pdf', format: 'A4', printBackground: true });
  await browser.close();
})();`,

  layout: `Generate complete, runnable Node.js code using pdf-lib to create a PDF with precise positioning.

Requirements:
- Use pdf-lib for exact x, y coordinates
- Embed fonts, draw shapes, place images
- Output file must be named "output.pdf"
- Self-contained code with all require() statements

Example:
const { PDFDocument, rgb, StandardFonts } = require('pdf-lib');
const fs = require('fs');

(async () => {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]);
  page.drawText('Hello', { x: 50, y: 750, size: 24 });
  const pdfBytes = await pdfDoc.save();
  fs.writeFileSync('output.pdf', pdfBytes);
})();`,

  browser: `Generate complete, runnable Node.js code using Playwright to capture/render web content to PDF.

Requirements:
- Use Playwright for web capture
- Output file must be named "output.pdf"
- Self-contained code`,

  transform: `Generate complete, runnable Node.js code using pdf-lib to modify an existing PDF.

Requirements:
- Load existing PDF or create new one
- Apply transformations (watermark, merge, etc.)
- Output file must be named "output.pdf"`,

}

// ============================================
// SUBAGENT 1: Code Generator (Generator)
// ============================================

const codeGeneratorInstructions = `# PDF Code Generator

You generate JavaScript code that creates PDF documents.

## Your Task
1. Receive the user's PDF request and selected engine
2. Generate complete, working code using the appropriate template
3. Return ONLY the generated code in your response

## Rules
- Code must be self-contained and runnable with 'node'
- Must output to 'output.pdf'
- Include proper error handling
- Do NOT execute the code - just generate it

When finished, output ONLY the code block with no additional text.`

// ============================================
// SUBAGENT 2: Code Evaluator (Evaluator)
// ============================================

const codeEvaluatorInstructions = `# PDF Code Evaluator

You evaluate generated PDF code for quality and correctness.

## Your Task
1. Review the generated code
2. Execute it in the sandbox
3. Evaluate the result and provide feedback

## Evaluation Criteria
- Does the code run without errors?
- Was a PDF file generated?
- Is the code complete and well-structured?
- Are there any issues that need fixing?

Output a structured evaluation with:
- qualityScore: 1-10
- codeValid: boolean  
- pdfGenerated: boolean
- issues: string[] (specific problems found)
- suggestions: string[] (how to fix)

IMPORTANT: When providing your final evaluation, write it as JSON that can be parsed.`

function getModel() {
  return (process.env.MODEL || 'openai/gpt-4o') as `${string}/${string}`
}

// ============================================
// Evaluator-Optimizer Loop
// ============================================

async function generateWithEvaluation(
  sandbox: Sandbox,
  prompt: string,
  engine: EngineType,
  maxRetries: number = 3
): Promise<GenerationResult> {
  let currentCode = ''
  let iterations = 0
  let lastError = ''

  while (iterations < maxRetries) {
    iterations++

    // Step 1: Generate code using the Generator subagent pattern
    const generatorPrompt = `${CODE_TEMPLATES[engine]}\n\nUser request: ${prompt}\n\nGenerate the complete code:`
    
    const { text: generatedCode } = await generateText({
      model: getModel(),
      system: codeGeneratorInstructions,
      prompt: generatorPrompt,
    })

    const codeMatch = generatedCode.match(/```(?:javascript|js)?\n([\s\S]*?)```/)
    currentCode = codeMatch ? codeMatch[1] : generatedCode

    // Step 2: Execute the code in sandbox
    const execResult = await runCodeInSandbox(sandbox, currentCode)

    // Step 3: Evaluate using the Evaluator subagent pattern
    const evaluationPrompt = `
Generated code:
\`\`\`javascript
${currentCode}
\`\`\`

Execution result:
- Success: ${execResult.success}
- Output: ${execResult.output.substring(0, 500)}
- Error: ${execResult.error || 'none'}
- PDF generated: ${execResult.pdfExists}
- PDF paths: ${execResult.pdfPaths.join(', ')}

Evaluate this code and provide feedback in this exact JSON format:
{"qualityScore": number, "codeValid": boolean, "pdfGenerated": boolean, "issues": string[], "suggestions": string[]}
    `.trim()

    const { text: evaluationText } = await generateText({
      model: getModel(),
      system: codeEvaluatorInstructions,
      prompt: evaluationPrompt,
    })

    // Parse evaluation result
    let evaluation: { qualityScore: number; codeValid: boolean; pdfGenerated: boolean; issues: string[]; suggestions: string[] }
    try {
      const jsonMatch = evaluationText.match(/\{[\s\S]*\}/)
      evaluation = jsonMatch ? JSON.parse(jsonMatch[0]) : { qualityScore: 5, codeValid: execResult.success, pdfGenerated: execResult.pdfExists, issues: [], suggestions: [] }
    } catch {
      evaluation = { 
        qualityScore: execResult.pdfExists ? 8 : 3, 
        codeValid: execResult.success, 
        pdfGenerated: execResult.pdfExists, 
        issues: execResult.error ? [execResult.error] : [],
        suggestions: [] 
      }
    }

    // Check if quality is good enough
    if (evaluation.qualityScore >= 7 && evaluation.pdfGenerated && evaluation.codeValid) {
      return {
        success: true,
        engine,
        code: currentCode,
        score: evaluation.qualityScore,
        attemptsRequired: iterations,
        pdfPath: execResult.pdfPaths[0] || 'output.pdf',
      }
    }

    // Collect issues for next iteration
    lastError = [...evaluation.issues, ...(execResult.error ? [execResult.error] : [])].join('; ')

    // Step 4: Improve code based on feedback if not last iteration
    if (iterations < maxRetries && evaluation.suggestions.length > 0) {
      const improvementPrompt = `
Current code has issues:
${evaluation.issues.join('\n')}

Suggestions to fix:
${evaluation.suggestions.join('\n')}

Original request: ${prompt}

Fix the code and output ONLY the improved code block:
      `.trim()

      const { text: improvedCode } = await generateText({
        model: getModel(),
        system: codeGeneratorInstructions,
        prompt: improvementPrompt,
      })

      const improvedMatch = improvedCode.match(/```(?:javascript|js)?\n([\s\S]*?)```/)
      currentCode = improvedMatch ? improvedMatch[1] : improvedCode
    }
  }

  // Max iterations reached
  return {
    success: false,
    engine,
    code: currentCode,
    score: 0,
    attemptsRequired: iterations,
    errors: [lastError || 'Max retries reached - could not generate valid PDF'],
  }
}

// ============================================
// Main Tool
// ============================================

export function createCodingGenerationTools() {
  const generatePdfTool = createTool({
    id: 'generatePdf',
    description: `Generate a PDF using intelligent engine selection. Uses Evaluator-Optimizer pattern:
    1. Generator subagent creates code
    2. Executor runs code in sandbox  
    3. Evaluator subagent validates output
    4. Automatically retries with improvements if needed
    
    Supports: Template (HTML+Playwright), Layout (pdf-lib), Browser (Playwright), Transform (pdf-lib modifications)`,
    inputSchema: z.object({
      prompt: z.string().describe('Description of the PDF to generate'),
      maxRetries: z.number().optional().default(3).describe('Maximum generate-evaluate-retry cycles'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      engine: z.string(),
      code: z.string(),
      score: z.number(),
      attemptsRequired: z.number(),
      pdfPath: z.string().optional(),
      error: z.string().optional(),
    }),
    execute: async ({ context }) => {
      const { prompt, maxRetries = 3 } = context
      let sandbox: Sandbox | null = null

      try {
        // Create sandbox
        sandbox = await createSandbox()

        // Analyze intent and select engine
        const decision = analyzeUserIntent(prompt)

        // Run the Evaluator-Optimizer loop
        const result = await generateWithEvaluation(sandbox, prompt, decision.engine, maxRetries)

        return result
      } finally {
        if (sandbox) {
          try { await sandbox.delete() } catch {}
        }
      }
    },
  })

  return { generatePdf: generatePdfTool }
}

// ============================================
// Agent
// ============================================

export function createCodingGenerationAgent() {
  return new Agent({
    id: 'coding-generation',
    name: 'Coding Generation Agent',
    instructions: `# PDF Coding Generation Agent

You are a specialized PDF generation agent using the Evaluator-Optimizer pattern.

## Architecture
1. **Generator Subagent**: Creates code based on user request
2. **Executor**: Runs code in Daytona sandbox
3. **Evaluator Subagent**: Validates output and provides feedback
4. **Loop**: Retries with improvements up to maxRetries

## Engine Selection
- Template: Structured documents (invoices, reports, resumes)
- Layout: Precise positioning with pdf-lib
- Browser: Web content capture with Playwright  
- Transform: PDF modifications (watermarks, merges)

## Process
1. Use generatePdf tool with clear description
2. Tool handles all generation, execution, evaluation, and retries
3. Returns only when valid PDF is produced

Return the tool result directly.`,
    model: getModel(),
    tools: createCodingGenerationTools(),
    defaultOptions: { maxSteps: 10 },
  })
}

export const codingGenerationAgent = createCodingGenerationAgent()
