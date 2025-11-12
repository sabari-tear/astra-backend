import 'dotenv/config'
import express, { Request, Response } from 'express'

let openaiClientPromise: Promise<any> | null = null
async function getOpenAI() {
  if (!openaiClientPromise) {
    openaiClientPromise = import('openai').then((m) => {
      const OpenAI = (m as any).default ?? m
      return new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
    })
  }
  return openaiClientPromise
}

const SYSTEM_PROMPT = `You are Astra's Intent Mapper. Convert a natural language request into a strict JSON object with this exact shape:
{
  "intent": "<main action type>",
  "target": "<specific entity>",
  "value": "<action parameter or mode>",
  "extra": { /* optional metadata */ }
}
Rules:
- Only output a single JSON object, no prose.
- Allowed intents: open_app, close_app, open_folder, search_folder, system_action, set_setting, media_action, info_request, execute_command, general_query.
- Targets examples: chrome, vscode, spotify, folder, downloads, documents, desktop, projects, wifi, bluetooth, network, power, volume, brightness, display, control_panel, settings, system, browser, music, song, media, time, date, battery, storage, cpu.
- Value may be string, number, or null (e.g., on, off, 0–100, shutdown, play, pause, current_time, status). Use null if not needed.
- Use extra to include context like { "drive": "D" }, { "path": "D:\\Projects\\AI" }, { "level": 50 }, { "app_path": "C:\\Program Files\\..." }.
Ensure the JSON is valid and minimal.`

const app = express()
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000

// Parse JSON request bodies
app.use(express.json())

// Health
app.get('/', (_req: Request, res: Response) => {
  res.send('Astra backend is up')
})

// POST /intent -> returns strict JSON schema
app.post('/intent', async (req: Request, res: Response) => {
  const { query } = req.body || {}
  if (typeof query !== 'string' || !query.trim()) {
    return res.status(400).json({ error: 'Missing required field: query' })
  }
  if (!process.env.OPENAI_API_KEY) {
    return res.status(500).json({ error: 'OPENAI_API_KEY is not set on the server' })
  }

  try {
    const openai = await getOpenAI()
    const completion = await openai.chat.completions.create({
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: query.trim() }
      ]
    })

    const content = completion.choices?.[0]?.message?.content ?? '{}'

    let parsed: any
    try {
      parsed = JSON.parse(content)
    } catch {
      return res.status(502).json({ error: 'LLM returned invalid JSON' })
    }

    if (!parsed || typeof parsed !== 'object' || !parsed.intent || !parsed.target) {
      return res.status(422).json({ error: 'Invalid intent object from LLM' })
    }

    return res.json(parsed)
  } catch (err) {
    console.error('OpenAI error:', err)
    return res.status(500).json({ error: 'Failed to generate intent' })
  }
})

app.listen(PORT, () => console.log(`Server running on port ${PORT}`))
