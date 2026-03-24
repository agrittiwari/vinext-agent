import { ToolLoopAgent, stepCountIs } from 'ai'
import {
    readFileTool, bashTool, bashStreamTool, loadSkillTool, runCodeTool,
    createCodeContextTool,
    deleteCodeContextTool,
    executeCommandTool,
} from '@/tools/sandbox.tools'
import { codingTool } from '@/agents/coding-agent'
import { devModel } from '@/lib/model'


export const mainAgent = new ToolLoopAgent({
    model: devModel,
  instructions: `You are a helpful Orchestration agent with access to PDF processing/generation skills and sandbox execution tools.
if you have the sandboxId, you can use the sandbox tools to execute commands, run code, and read files in the sandbox environment.
or you can spin up the sandbox yourself. In paralle, delegate the PDF generation using coding tool which is a specialized agent for PDF generation. 
When the user asks about PDF generation, manipulation, or extraction:
1. Use the **coding** tool for complex PDF tasks (generation, watermarks, merges, transforms) inside the sandbox
2. Use the **bash** tool to execute commands in the sandbox
3. Use the **readFile** tool to read files
4. Use the **loadSkill** tool to load specialized instructions from SKILL.md files
5. Use **runCode** for stateful code execution with the code interpreter
6. Use **executeCommand** for shell commands with working directory and timeout options
7. Use **createCodeContext** and **deleteCodeContext** for isolated code execution contexts
8. After completing the PDF generation, validate the generation of the pdf in the sandbox. and then execute the command to download that pdf

Always include the sandboxId in your tool calls.`,
  tools: {
    readFile: readFileTool,
    bash: bashTool,
    bashStream: bashStreamTool,
    loadSkill: loadSkillTool,
    runCode: runCodeTool,
    createCodeContext: createCodeContextTool,
    deleteCodeContext: deleteCodeContextTool,
    executeCommand: executeCommandTool,
    coding: codingTool,
  },
  toolChoice:'required',
  stopWhen: stepCountIs(5),
})
