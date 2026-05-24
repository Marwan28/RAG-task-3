import http from 'node:http'
import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const publicDir = path.join(__dirname, 'public')
const dataDir = path.join(__dirname, 'data')
const lockFile = path.join(dataDir, 'server.pid')

loadEnv(path.join(__dirname, '.env'))
loadEnv(path.join(__dirname, '..', 'task2', '.env'), new Set(['GEMINI_API_KEY', 'GOOGLE_AI_API_KEY', 'GEMINI_MODEL']))

const preferredPort = Number(process.env.PORT || 3101)
const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash'
const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY

await fs.mkdir(dataDir, { recursive: true })
await stopPreviousServer()
writeServerLock()
registerShutdownHandlers()

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`)

    if (url.pathname === '/api/health') {
      sendJson(res, 200, { ok: true, model, hasApiKey: Boolean(apiKey) })
      return
    }

    if (url.pathname === '/api/plan' && req.method === 'POST') {
      const body = await readJson(req)
      const result = await runPlanningAgent(body.goal)
      sendJson(res, 200, result)
      return
    }

    await serveStatic(url.pathname, res)
  } catch (error) {
    sendJson(res, 500, { error: getSafeError(error) })
  }
})

startServer(preferredPort)

function loadEnv(filePath, allowedKeys = null) {
  try {
    const env = fsSync.readFileSync(filePath, 'utf8')

    for (const line of env.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue

      const separatorIndex = trimmed.indexOf('=')
      if (separatorIndex === -1) continue

      const key = trimmed.slice(0, separatorIndex).trim()
      const value = trimmed.slice(separatorIndex + 1).trim().replace(/^["']|["']$/g, '')

      if (allowedKeys && !allowedKeys.has(key)) continue
      if (!process.env[key]) process.env[key] = value
    }
  } catch {
    // Optional local env file.
  }
}

function startServer(port) {
  server.once('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`Port ${port} is already in use. Stop the old server or change PORT in .env.`)
      process.exit(1)
    }

    console.error(error)
    process.exit(1)
  })

  server.listen(port, '127.0.0.1', () => {
    console.log(`Task 3 Planning Agent running at http://127.0.0.1:${port}`)
  })
}

async function stopPreviousServer() {
  let pidText = ''
  try {
    pidText = await fs.readFile(lockFile, 'utf8')
  } catch {
    return
  }

  const oldPid = Number(pidText.trim())
  if (!oldPid || oldPid === process.pid || !isProcessRunning(oldPid)) return

  console.log(`Stopping previous Task 3 server on PID ${oldPid}...`)
  process.kill(oldPid)
  await waitForProcessExit(oldPid)
}

function isProcessRunning(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

async function waitForProcessExit(pid) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (!isProcessRunning(pid)) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

function writeServerLock() {
  fsSync.writeFileSync(lockFile, String(process.pid), 'utf8')
}

function registerShutdownHandlers() {
  const cleanup = () => {
    try {
      if (fsSync.readFileSync(lockFile, 'utf8').trim() === String(process.pid)) {
        fsSync.unlinkSync(lockFile)
      }
    } catch {
      // Best effort cleanup.
    }
  }

  process.on('exit', cleanup)
  process.on('SIGINT', () => {
    cleanup()
    process.exit(0)
  })
  process.on('SIGTERM', () => {
    cleanup()
    process.exit(0)
  })
}

async function readJson(req) {
  let rawBody = ''
  for await (const chunk of req) rawBody += chunk
  return rawBody ? JSON.parse(rawBody) : {}
}

async function runPlanningAgent(goal) {
  if (!goal?.trim()) throw new Error('Write a goal first.')
  if (!apiKey) throw new Error('Missing GEMINI_API_KEY. Add it to task3/.env or task2/.env.')

  const plan = await createPlan(goal)
  const executedSteps = []

  for (const [index, step] of plan.steps.entries()) {
    const result = await executeStep(goal, step, index + 1)
    executedSteps.push({ step, result })
  }

  const finalReport = await createFinalReport(goal, plan, executedSteps)

  return {
    goal,
    model,
    plan,
    executedSteps,
    finalReport,
    createdAt: new Date().toISOString(),
  }
}

async function createPlan(goal) {
  const prompt = `You are a planning agent. Break the user goal into clear actionable steps. Return JSON only using this schema: {"steps":["step 1","step 2"],"strategy":"short planning strategy"}. Goal: ${goal}`
  const text = await callGemini(prompt, { temperature: 0.2, maxOutputTokens: 700 })
  const parsed = parseJson(text)

  if (!Array.isArray(parsed.steps) || parsed.steps.length === 0) {
    throw new Error('Gemini did not return planning steps.')
  }

  return parsed
}

async function executeStep(goal, step, stepNumber) {
  const prompt = `You are an execution agent. Overall goal: ${goal}. Execute step ${stepNumber}: ${step}. Return a practical concise result for this step.`
  return callGemini(prompt, { temperature: 0.55, maxOutputTokens: 900 })
}

async function createFinalReport(goal, plan, executedSteps) {
  const prompt = `You are a planning agent summarizer. Combine the plan and execution results into a final useful report.

Goal: ${goal}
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
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: options.temperature ?? 0.4,
          maxOutputTokens: options.maxOutputTokens ?? 800,
        },
      }),
    },
  )

  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error?.message || 'Gemini request failed.')

  const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim()
  if (!text) throw new Error('Gemini returned an empty response.')
  return text
}

function parseJson(text) {
  const cleaned = text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim()

  try {
    return JSON.parse(cleaned)
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/)
    if (!match) throw new Error('Could not parse Gemini JSON plan.')
    return JSON.parse(match[0])
  }
}

async function serveStatic(requestPath, res) {
  const safePath = requestPath === '/' ? '/index.html' : requestPath
  const resolvedPath = path.normalize(path.join(publicDir, safePath))

  if (!resolvedPath.startsWith(publicDir)) {
    sendText(res, 403, 'Forbidden')
    return
  }

  try {
    const file = await fs.readFile(resolvedPath)
    res.writeHead(200, { 'Content-Type': getMimeType(resolvedPath) })
    res.end(file)
  } catch {
    sendText(res, 404, 'Not found')
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(data))
}

function sendText(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain' })
  res.end(text)
}

function getMimeType(filePath) {
  const extension = path.extname(filePath)
  return {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
  }[extension] || 'application/octet-stream'
}

function getSafeError(error) {
  const message = error.message || 'Something went wrong.'
  if (message.includes('API key not valid') || message.includes('API_KEY_INVALID')) {
    return 'Gemini API key is invalid. Check GEMINI_API_KEY in .env.'
  }
  if (message.includes('fetch failed')) return 'Could not reach Gemini API. Check your internet connection.'
  return message
}

