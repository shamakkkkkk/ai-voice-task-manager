# AI Voice Task Manager

[![CI](https://github.com/shamakkkkkk/ai-voice-task-manager/actions/workflows/ci.yml/badge.svg)](https://github.com/shamakkkkkk/ai-voice-task-manager/actions/workflows/ci.yml)

Say *"call mom at 5pm, buy bread on the way home and water the plants every Monday"*, and three tasks are on the list, each with its own date, time and repeat rule. In English and Russian, by voice or keyboard, online or offline.

**[Try the live demo](https://ai-voice-task-manager-eta.vercel.app)**. There is no sign-up.

![A phrase is spoken, dates and times light up in it, a card shows the three tasks that were understood, and they appear in the list](docs/demo.webp)

Most AI demos stop at a chat box. I wanted to build the parts around the model that decide whether a product feels solid: what happens when the quota is gone, when the train enters a tunnel, when the model answers nonsense, or when you simply want to take the last thing back.

It also had to cost nothing. The model, the database and the hosting are all on free plans, and the app keeps working when any of them is missing.

## What it does

- **Several tasks in one breath.** Dates, times, priorities, tags and repeat rules are taken from the phrase and light up in it while you speak or type.
- **Changes by voice.** *"Move the dentist to Friday"*, *"I bought the milk"*, *"delete everything overdue"*, *"what do I have tomorrow?"*
- **Conversation mode.** It answers out loud and keeps listening, through Gemini Live or, without it, the browser's own voice.
- **Offline.** The app opens, understands typed phrases and saves changes without a connection, and catches up later.
- **Undo for everything.** After each phrase a card shows what was understood, with an undo button on it. Saying *"undo that"* works too, and clicks can be taken back in the same way.
- **The rest of a good list.** Drag a task onto a day, search, tags, repeating tasks, a dark theme, keyboard shortcuts, and it installs on a phone.

<img src="docs/listening.webp" alt="Listening on a desktop screen: the ring around the button follows the voice, and the date, time and urgency are highlighted in the phrase" width="49%"> <img src="docs/dark.webp" alt="The dark theme in Russian, with the result of the last phrase" width="49%">

<img src="docs/phone.webp" alt="On a phone: the list with a recorder bar at the bottom, the recorder while listening, and the form of one task">

A few phrases that are harder than they look:

| Say | What happens |
|---|---|
| Send the report tomorrow, no, on Friday at 3 | Only Friday counts, and 3 means 15:00 |
| Every other Tuesday take out the paper, starting next week | A repeating task with the right first day |
| Завтра в 10 стоматолог, в 12 забрать посылку | Two tasks, both tomorrow |
| Перенеси звонок маме на час | Moves the task by an hour, although it is called "Позвонить маме" |

## How it works

```mermaid
flowchart TB
  phrase(["A phrase, spoken or typed"])
  talk(["A conversation"])
  hands(["Clicks, dragging, the form"])

  phrase -->|online| gemini["Gemini 3.5 Flash-Lite"]
  phrase -->|"no key, no quota, no connection"| parser["Built-in parser"]
  talk --> live["Gemini Live over WebRTC"]

  gemini --> actions
  parser --> actions
  live -->|function calls| actions
  hands --> actions

  actions["Actions: add, update, complete, reopen, delete, list, undo"]
  actions --> plan["planActions(), a pure function"]
  plan --> changes["A change set"]
  changes --> screen["The screen, at once"]
  changes --> store[("SQLite or Turso")]
  changes -. inverted .-> undo["Undo"]
```

Everything meets in the middle. Whoever understood the phrase, the result is a list of the same seven kinds of actions, and one pure function ([`plan.ts`](lib/tasks/plan.ts)) turns *(list, actions)* into a change set. It runs on the server for phrases that went to the model and in the browser for everything else, so each rule exists once: what "postpone" does to a late task, or what remains when a repeating task is ticked off.

## Decisions worth explaining

**Running out of quota is an ordinary day.** On a free key, limits, retired models and blocked regions are part of life. [`gemini.ts`](lib/ai/gemini.ts) sorts every failure into one of eight kinds and stops calling for as long as calling is pointless. A phrase gets seven seconds with the model, then the built-in parser takes over. The parser is the same code in the browser and on the server, so nobody ever sees "AI unavailable".

**Small models are good at language and bad at calendars.** So [the prompt](lib/ai/prompt.ts) lists the coming days with their dates instead of asking for arithmetic, and tasks are numbered 1, 2, 3 instead of carrying ids that a model could invent. The answer has to match a JSON schema and is then checked again. One malformed action is dropped without taking the others down. And when *"dentist on Monday at nine"* makes the model move the appointment you already have, the parser, which takes words literally, steps in and keeps both.

**The list lives in the browser first.** Every change goes into a queue in `localStorage`, shows on the screen immediately and travels to the server when it can ([`sync.ts`](lib/client/sync.ts)). The screen always shows the last known server list plus the queue, which makes reloads, several tabs and dead zones unremarkable. A randomised test with a network that comes and goes checks that both sides always end up the same.

**Whatever is sent twice counts once.** Change sets hold final values, not steps, and the ids of new tasks are derived from a key that the browser gives to each phrase. If the server did the work but its answer got lost, the browser carries on alone and arrives at the same tasks instead of duplicates.

**Undo is a change set, not a snapshot.** It touches only the fields that the original change touched. Taking back a phrase from five minutes ago does not undo what happened since.

**Dates are what the clock on the wall says.** A task is due on `2026-09-17` at `17:00`, not at a point in universal time. The browser sends its date and time with every phrase, so the server's time zone and daylight saving never matter.

**Voices take the shortest way.** Speech recognition is the browser's job. In a live conversation the browser talks to Google directly over WebRTC, with a token that works for that one conversation. The API key never leaves the server. A recording is sent only where the browser cannot do the job by itself; it goes on to Gemini and is not kept.

**The screen shows only what is needed right now.** There is one button to talk, one field to type and one list. Fields that are rarely used wait under *More options*. Whether the model or the parser is at work is something [`/api/health`](app/api/health/route.ts) tells whoever runs the app, not something the person with the shopping list has to know.

**The page never waits for a server.** Both languages are static. English is the default, and a rewrite on the CDN remembers who has switched to Russian. A few inlined lines write in the date before the first paint, and a returning visitor's list comes from `localStorage`. Lighthouse gives the production build 100 points in every category, on a desktop and on its simulated slow phone.

## How well does it understand?

I labelled 255 phrases in both languages, from *"buy milk tomorrow"* to second thoughts (*"tomorrow, no wait, on Friday"*), numbers that are no times (*"read chapter 5"*) and small talk that must not create anything. The parser was tuned on the first set only. The other two were scored once, before I fixed anything in them, and that first score is the one in the table:

| Set | Phrases | Version 1 | Version 2 |
|---|---:|---:|---:|
| Used for tuning | 103 | 35% | 98% |
| Held out | 93 | 44% | 99% |
| Written last | 59 | 51% | 92% |

These are the numbers of the built-in parser, the safety net. Its remaining misses have been fixed since, and all 255 phrases now run as a regression test. `npm run eval -- --engine gemini` scores the language model on the same phrases; it takes about 25 minutes, because it stays inside the free limits.

## Tests

| Command | What it checks |
|---|---|
| `npm test` | About 100 tests in three seconds: the parser, the planner, the sync queue, database upgrades, and the real route handlers against a stand-in for the Gemini API |
| `npm run test:e2e` | About 80 Playwright tests against the production build: voice, a live conversation over real WebRTC, offline reloads, the keyboard, low windows, narrow phones, and [axe](https://github.com/dequelabs/axe-core) checks for WCAG A and AA in both themes |
| `npm run lint`, `npm run typecheck` | ESLint with type information, strict TypeScript |

All of it runs [on every push](.github/workflows/ci.yml), which also builds the Docker image and tries it out. Not covered there: the real Gemini API. `npm run check:ai` tries it with your key.

## Run it yourself

You need Node.js 22.18 or newer.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. That is all: the SQLite file appears in `./data`, and the built-in parser understands you.

For the language model, create a free key in [Google AI Studio](https://aistudio.google.com/apikey), copy `.env.example` to `.env.local` and put the key there. `npm run check:ai` tells you what the key can do.

With Docker, `docker compose up --build` does the same; it reads settings from `.env`.

<details>
<summary><b>All settings</b></summary>

| Variable | Default | Meaning |
|---|---|---|
| `GEMINI_API_KEY` | | Without it, the built-in parser does the work |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | If the model is retired, the app moves on to the current Flash-Lite by itself |
| `GEMINI_LIVE` | on | `off` keeps conversations to the browser's own voice |
| `GEMINI_LIVE_MODEL`, `GEMINI_LIVE_VOICE` | `gemini-live-1`, `Fola` | Who you talk to in a live conversation |
| `DATABASE_URL`, `DATABASE_AUTH_TOKEN` | `file:./data/tasks.db` | A file or a Turso database. `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` work too |
| `RATE_LIMIT_PER_MIN` | `30` | Phrases per minute from one address |
| `AI_DAILY_LIMIT` | `300` | Phrases per day from one address that go to the model; the rest go to the parser |
| `CRON_SECRET` | | Protects the daily job |
| `COMMAND_LOG_DAYS` | keep | Deletes logged phrases after this many days |
| `SITE_URL` | set by Vercel | Address used in the sitemap and link previews |
| `AI_PROVIDER` | | `local` ignores the key |

</details>

## Deploy it for free

1. **Turso.** Create a database, then copy its URL and a token:
   `turso db create tasks`, `turso db show tasks --url`, `turso db tokens create tasks`.
2. **Vercel.** Import the repository. No build settings are needed.
3. **Variables.** Add `DATABASE_URL` and `DATABASE_AUTH_TOKEN` to the project, and `GEMINI_API_KEY` for the language model. Any random text as `CRON_SECRET` is optional and keeps strangers from calling the daily job. Redeploy.

Tables are created and upgraded by the app itself on its first request. Turso archives free databases that nobody has used for ten days, so a [daily cron job](vercel.json) makes one tiny write to keep it awake. `/api/health` tells when it last ran.

## Where things are

```
app/            Pages in two languages, API routes, the stylesheet
components/     The recorder, the list, the form
lib/nlu/        From phrase to actions: the parser, task matching, choice of engine
lib/ai/         The Gemini client and the prompt
lib/live/       Live conversations: session and tools
lib/tasks/      The planner, change sets, repeat rules
lib/client/     Browser: voice, sync queue, store
lib/server/     Identity, limits, what the API does
db/             Schema, migrations, all SQL
evals/          The 255 labelled phrases and their scoring
test/, e2e/     Unit tests, browser tests
```

Next.js 16, React 19, TypeScript, Drizzle with libSQL, Zod, Zustand and Motion. The styling is one plain CSS file, and the Gemini client is about 200 lines of `fetch`.

## Limits

- **No accounts.** A random id in a cookie gives every browser its own private list, and that list does not follow you to another device.
- **No reminders.** Pushing them would take a server that wakes up every minute. On Vercel's free plan, jobs run every 15 minutes at best.
- **Speech recognition is up to the browser.** Chrome, Edge and Safari have it. Brave has switched it off, and Firefox has to download a model of 140 MB or more first. So there the phrase is recorded and Gemini listens, as long as there is a key.
- **Live conversations are few on a free key.** Google allows its live model 20 requests a day, and all visitors share them. After that the conversation goes on with the browser's own voice.
- **Rate limits are counted per server instance**, which is good enough for a demo and not for a product.

## Privacy

Tasks and the text of each phrase are stored under a random id, and the settings menu can export or erase all of it. Audio is never stored. Chrome, Edge and Safari may send it to Google, Microsoft or Apple to recognise it, and conversations and recordings go to Google. On Gemini's free plan Google may use what it receives to improve its products, so a public demo is not the place for secrets.
