const elements = {
  form: document.getElementById('plan-form'),
  goalInput: document.getElementById('goal-input'),
  runButton: document.getElementById('run-button'),
  statusDot: document.getElementById('status-dot'),
  statusText: document.getElementById('status-text'),
  feedback: document.getElementById('feedback'),
  results: document.getElementById('results'),
  strategyText: document.getElementById('strategy-text'),
  stepsList: document.getElementById('steps-list'),
  executionList: document.getElementById('execution-list'),
  finalReport: document.getElementById('final-report'),
  examples: document.querySelectorAll('.example-button'),
}

let running = false

checkHealth()

elements.form.addEventListener('submit', runPlanningAgent)
for (const button of elements.examples) {
  button.addEventListener('click', () => {
    elements.goalInput.value = button.textContent.trim()
    elements.goalInput.focus()
  })
}

async function checkHealth() {
  try {
    const response = await fetch('/api/health')
    const data = await response.json()
    elements.statusDot.classList.toggle('ok', data.hasApiKey)
    elements.statusDot.classList.toggle('bad', !data.hasApiKey)
    elements.statusText.textContent = data.hasApiKey ? data.model : 'Add Gemini key'
  } catch {
    elements.statusDot.classList.add('bad')
    elements.statusText.textContent = 'Server offline'
  }
}

async function runPlanningAgent(event) {
  event.preventDefault()

  const goal = elements.goalInput.value.trim()
  if (!goal || running) return

  setRunning(true)
  showFeedback('Planning agent is creating a plan, executing steps, and writing the report...', false)

  try {
    const response = await fetch('/api/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal }),
    })
    const data = await readJsonResponse(response)

    if (!response.ok) throw new Error(data.error || 'Could not generate plan.')

    renderResult(data)
    showFeedback('Planning complete.', false)
  } catch (error) {
    showFeedback(error.message || 'Could not generate plan.', true)
  } finally {
    setRunning(false)
  }
}

async function readJsonResponse(response) {
  const text = await response.text()
  try {
    return text ? JSON.parse(text) : {}
  } catch {
    return { error: 'Server returned an invalid response. Restart task3 and open the URL printed in the terminal.' }
  }
}

function renderResult(data) {
  elements.results.hidden = false

  elements.strategyText.textContent = data.plan.strategy || 'No strategy returned.'
  elements.stepsList.innerHTML = ''
  elements.executionList.innerHTML = ''

  for (const step of data.plan.steps) {
    const item = document.createElement('li')
    item.textContent = step
    elements.stepsList.appendChild(item)
  }

  for (const [index, item] of data.executedSteps.entries()) {
    const wrapper = document.createElement('article')
    wrapper.className = 'execution-item'
    wrapper.innerHTML = `
      <h4>Step ${index + 1}: ${escapeHtml(item.step)}</h4>
      <div class="markdown">${renderMarkdown(item.result)}</div>
    `
    elements.executionList.appendChild(wrapper)
  }

  elements.finalReport.className = 'markdown'
  elements.finalReport.innerHTML = renderMarkdown(data.finalReport)
}

function showFeedback(message, isError) {
  elements.feedback.hidden = false
  elements.feedback.textContent = message
  elements.feedback.classList.toggle('error', isError)
}

function setRunning(value) {
  running = value
  elements.runButton.disabled = value
  elements.runButton.textContent = value ? 'Working...' : 'Generate plan'
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function renderMarkdown(value) {
  const escaped = escapeHtml(value)
  const blocks = escaped.split(/```([\s\S]*?)```/g)

  return blocks
    .map((block, index) => {
      if (index % 2 === 1) return `<pre><code>${block.trim()}</code></pre>`
      return block
        .split(/\n{2,}/)
        .map((paragraph) => {
          const formatted = paragraph
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/^#+\s*/gm, '')
            .replace(/\n/g, '<br />')
          return `<p>${formatted}</p>`
        })
        .join('')
    })
    .join('')
}

