# Task 3 - Gemini Planning Agent Web App

A standalone website that demonstrates a Planning Agent using Google AI Studio Gemini API.

The app:

1. Takes a user goal.
2. Uses Gemini to create a step-by-step plan.
3. Executes each step with Gemini.
4. Combines the outputs into a final report.

## Setup

You can keep using the Gemini key from `../task2/.env`, or create `task3/.env`:

```env
GEMINI_API_KEY=your_google_ai_studio_key_here
GEMINI_MODEL=gemini-2.0-flash
PORT=3101
```

## Run

```bash
npm run dev
```

Then open the URL printed in the terminal, usually:

```text
http://127.0.0.1:3101
```
