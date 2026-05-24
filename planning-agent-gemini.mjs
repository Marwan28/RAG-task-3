import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

loadEnv(path.join(__dirname, '.env'))
loadEnv(path.join(__dirname, '..', 'task2', '.env'))

const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY
const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash'
const goal = process.argv.slice(2).join(' ') || 'Prepare a final project idea for a RAG and agents course'

if (!apiKey) {
  console.error('Missing GEMINI_API_KEY. Add it to task3/.env or keep it in task2/.env.')
  process.exit(1)
}

console.log('\nPlanning Agent using Gemini')
console.log('Goal:', goal)
console.log('Model:', model)
console.log('\n1) Creating plan...')

const plan = await createPlan(goal)
console.log('\nPlan:')
plan.steps.forEach((step, index) => {
  console.log(`${index + 1}. ${step}`)
})

console.log('\n2) Executing planned steps...')
const executedSteps = []

for (const [index, step] of plan.steps.entries()) {
  console.log(`- Step ${index + 1}: ${step}`)
  const result = await executeStep(goal, step, index + 1)
  executedSteps.push({ step, result })
}

console.log('\n3) Creating final report...')
const finalReport = await createFinalReport(goal, plan, executedSteps)

console.log('\nFinal Report')
console.log('============')
console.log(finalReport)

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return

  const env = fs.readFileSync(filePath, 'utf8')
  for (const line of env.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const separatorIndex = trimmed.indexOf('=')
    if (separatorIndex === -1) continue

    const key = trimmed.slice(0, separatorIndex).trim()
    const value = trimmed.slice(separatorIndex + 1).trim().replace(/^["']|["']$/g, '')

    if (!process.env[key]) {
      process.env[key] = value
    }
  }
}

async function createPlan(userGoal) {
  const prompt = `You are a planning agent. Break the user goal into clear actionable steps. Return JSON only using this schema: {"steps":["step 1","step 2"],"strategy":"short planning strategy"}. Goal: ${userGoal}`
  const data = await callGemini(prompt, { temperature: 0.2, maxOutputTokens: 700 })
  const parsed = parseJson(data)

  if (!Array.isArray(parsed.steps) || parsed.steps.length === 0) {
    throw new Error('Gemini did not return planning steps.')
  }

  return parsed
}

async function executeStep(userGoal, step, stepNumber) {
  const prompt = `You are an execution agent. Overall goal: ${userGoal}. Execute step ${stepNumber}: ${step}. Return a practical, concise result for this step.`
  return callGemini(prompt, { temperature: 0.55, maxOutputTokens: 900 })
}

async function createFinalReport(userGoal, plan, executedSteps) {
  const prompt = `You are a planning agent summarizer. Combine the plan and execution results into a final useful report.

Goal: ${userGoal}
Strategy: ${plan.strategy || 'No strategy provided'}
Execution results: ${JSON.stringify(executedSteps, null, 2)}

Return a clear final report with: summary, ordered action plan, risks, and next best action.`

  return callGemini(prompt, { temperature: 0.35, maxOutputTokens: 1200 })
}

async function callGemini(prompt, options = {}) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: prompt }],
          },
        ],
        generationConfig: {
          temperature: options.temperature ?? 0.4,
          maxOutputTokens: options.maxOutputTokens ?? 800,
        },
      }),
    },
  )

  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(data.error?.message || 'Gemini request failed.')
  }

  const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim()
  if (!text) {
    throw new Error('Gemini returned an empty response.')
  }

  return text
}

function parseJson(text) {
  const cleaned = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim()

  try {
    return JSON.parse(cleaned)
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/)
    if (!match) throw new Error('Could not parse Gemini JSON plan.')
    return JSON.parse(match[0])
  }
}
