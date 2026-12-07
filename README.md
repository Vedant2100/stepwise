# Stepwise

**Learn by doing, graded at every step.** Give Stepwise a goal, a link, your notes or a PDF. It plans a climb of steps, gives each step the workspace that fits that kind of knowledge, and grades every step of your own attempt instead of handing you the answer.

- **Web:** https://trystepwise.vercel.app
- **On your computer:** `npx getstepwise` (Node.js 22+), with *Sign in with ChatGPT* to use your own plan
- **Phone:** Android and iOS apps (see [Mobile apps](#mobile-apps))

## Why

AI makes people faster at producing work but not at understanding it: learners who lean on an assistant finish sooner and then score lower once it's gone. What holds up is doing the thinking yourself, with feedback at the point you go wrong. Stepwise trains people the way models are trained with on-policy distillation and DAgger: you produce the attempt, a stronger model grades each step of it, and you're corrected at the step where you went off course. The reasoning is in [docs/THESIS.md](docs/THESIS.md).

## Workspaces

The planner tags each step with the kind of knowledge it is, and that picks the workspace:

| Knowledge | Workspace | What you do |
|---|---|---|
| Procedure | **Work it out** | Write the whole solution; every step is graded (Brilliant to Blunder). A hint lands at the first wrong step; a second miss shows the fix, and you continue from there. A guided **Step workspace** is the gentler alternative |
| Concept | **Explain it back** | Explain the idea; it's checked point by point against what a full answer needs |
| Skill | **Code sandbox** | Python in the browser against tests checked against a reference solution |
| Recall | **Retrieval drill** | Answer cards from memory |
| Intuition | **Simulation** | Predict, then move sliders on a live model and check |
| Code reading | **Read & debug** | Predict what snippets print, then fix a bug until the tests pass |
| Ordering | **Sort & sequence** | Put steps in order, or sort items into categories |
| Data | **Data notebook** | Python cells with numpy, pandas and matplotlib; hidden checks on your variables |
| Algorithm | **Algorithm tracer** | Predict the state after each step of a real run |
| Absorbing material | **Read & retain** | Put excerpts in your own words, recall them from cues, connect the ideas |
| Speaking | **Interview room** | Questions read aloud; answer out loud against a timer; each answer graded with what was weak or missing and a tighter version in your own words |

## Features

**Start anywhere**
- One input takes a goal, notes, links, a file or a change of plan ("less theory", "make it a recruiter screen"); a router picks the action and validates it before anything runs.
- Links, PDFs, Word files and photos. Documents up to 300 pages are mapped once, the climb is planned from the map, and each step gets only the passages about its own concept.
- A message that's mostly links is read as a reading list: each post is digested with checked quotes and mapped as a reading order.
- Three ready-made climbs open instantly from the shared cache: *Gradient descent, from scratch* (hand-written, eight steps in eight workspaces), a robotics recruiter screen, and a long blog post.
- Change a climb by asking; steps that stay keep their progress.

**Practice**
- Every exercise with code or exact answers is checked by running it before you see it; tests that fail on the reference solution are dropped.
- Hints come one at a time, a step can only be revealed after a wrong try, and revealing a code solution caps the score.
- **Ask**, in every workspace, sees your work on screen and gives the smallest hint that gets you moving.
- **Quick reps:** 10-second tap-to-answer items between bigger steps.
- Hints and setups appear as comic thought and speech bubbles.

**Reading**
- The reader shows a post's key sentences first, in its own order; everything else folds in place and opens with a tap. Tap a highlight for a short note.
- Phones turn pages like a book; desktops scroll. Font, size and theme sync across devices.
- Finish with **Done**, **Add to a goal**, or **Remember it**, which turns the post into its own climb.

**Interview room**
- Recruiter, behavioral and technical formats. The recruiter screen covers background, US work authorization and sponsorship, earliest start date and on-site work.
- Attach your resume with `/resume`: the questions stay the same and the grading checks each answer against your real experience.
- Voice works in every browser: the browser's speech recognition where it exists, otherwise Whisper on the device.

**Progress**
- The home screen shows the one step that matters now: a due review first, then the next unlocked step.
- Bayesian knowledge tracing per step (mastered at 95%), prerequisites, and SM-2 spaced reviews aimed at what you missed.
- A daily climb and streak, reminders when reviews are due (in the phone apps and in the browser), and a summit animation when you finish a whole climb.

**Sharing and accounts**
- Share a climb as a read-only page anyone can start a copy of; publish it to **Climbs**, ranked by how many people finish. Climbs built from your own files, notes or resume can't be published.
- Optional accounts sync progress across devices, merging per goal. Change your password or delete your account in Settings.

**Interface**
- A floating top bar, an address for every screen, keyboard shortcuts (`?` lists them) and slash commands (`/read`, `/notes`, `/climb`, `/reps`, `/next`, `/progress`, `/resume`).
- Light, dark and sepia themes; works down to phone widths.

## How it works

The model writes; plain code decides.

1. **Plan** (Sonnet): the goal becomes 3–12 steps in prerequisite order, each tagged with its kind of knowledge. The plan is validated: unknown types are dropped and prerequisites can only point backwards.
2. **Pick** (code): due reviews first, then a step you just missed, then new steps in order, then ones passed but not mastered.
3. **Build and verify** (Sonnet and Python): exercises are generated, then run; anything that doesn't check out is regenerated.
4. **Attempt and grade** (you and the model): mastery updates, and reviews are scheduled.

Haiku takes the quick calls (routing, quick reps, reader notes, single-step checks, mapping documents); Sonnet takes plans, exercises, grading and Ask. Plans and exercises don't depend on who asks, so they're stored in a shared cache under a hash of the request and served to everyone after; your own gradings and chat are never cached.

## Security

- The model API key lives only on the server. Model calls need an access code (compared in constant time) and are rate-limited per network.
- Passwords are hashed with scrypt; sessions are HttpOnly cookies; sign-in is rate-limited; changing a password signs out other devices.
- Fetched links are checked against private and local addresses at every redirect and resolved address, with a 25 MB cap.
- Generated simulations run in a sandboxed frame that can't reach the network; Python runs in the learner's browser.
- Security headers on every response; `npm audit` runs in CI.
- The local version listens on 127.0.0.1 only and refuses requests whose Host or Origin isn't its own.

## Develop

Needs Node.js 22 or later (Vite 8 and Capacitor 8 require it).

```bash
npm install
cp .env.example .env   # add ANTHROPIC_API_KEY
npm run dev            # http://localhost:5173
npm run lint           # ESLint
npm test               # unit tests (learner model, planner, accounts, sync, sharing, ingest)
npm run build
```

Browser tests (`e2e/`) drive the real app in Chromium with the model mocked, covering every workspace, the chat router, accounts and sync across two browsers, sharing, the interview room and the Stop button. They run in GitHub Actions when app code changes (not for styling- or docs-only changes); locally:

```bash
pip install playwright && python -m playwright install chromium
npx vite --port 5179 &   # then:
e2e/run.sh
```

The API key is read only by `api/llm.js` on the server, in local development and on Vercel alike. It is never sent to the browser.

## Run locally with your ChatGPT plan

```bash
npx getstepwise      # needs Node.js 22+; serves Stepwise at http://127.0.0.1:5199 and opens it
```

From a clone of this repo, `npm run local` does the same.

Under **Settings → ChatGPT**, choose **Sign in with ChatGPT**. This uses OpenAI's open-source *Sign in with ChatGPT* flow, which is built for apps running on your own machine: the sign-in returns to `127.0.0.1/auth/callback`, the tokens are kept in `~/.config/stepwise/chatgpt.json` (owner-only), and every model call goes from your machine to `api.openai.com/v1/responses` and counts against your ChatGPT Plus or Pro plan. Pick one model for quick tasks and one for planning and grading. Signing out revokes the token.

The local server listens on 127.0.0.1 only and refuses any request whose Host or Origin isn't its own, so other websites can't use your sign-in. Everything stays on your computer: your progress in the browser, and accounts, published climbs and cached answers in `~/.config/stepwise/data.json` (owner-only), so they survive restarts. Ready-made climbs still open instantly: the local server asks the site's shared cache for an answer by its key alone, a SHA-256 hash, so no request or material of yours leaves your machine; on a miss your own model answers. Without a ChatGPT sign-in, an `ANTHROPIC_API_KEY` in `.env` works as before. The hosted site is unchanged: the ChatGPT section appears only on the local server.

## Deploy

Live at https://trystepwise.vercel.app. Vercel's GitHub integration deploys every push to `main`; GitHub Actions (`.github/workflows/checks.yml`) runs the tests, `npm audit` and the build on every push and pull request.

Secrets live in GitHub (Settings → Secrets → Actions) alongside `VERCEL_TOKEN`. The manual **Sync secrets to Vercel** workflow copies them into the Vercel project, and the manual **Smoke test production** workflow checks that the site is public, that a real model call works and that a wrong access code is refused.

| Variable | Required | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | yes | Used only on the server, by `/api/llm` and `/api/ingest` |
| `STEPWISE_ACCESS_CODE` | recommended | If set, users enter it under Settings before the app calls the model, so strangers can't spend your key |
| `STEPWISE_MODEL`, `STEPWISE_HAIKU_MODEL` | no | Model ids; default to `claude-sonnet-5-5` and `claude-haiku-5-5` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | for reminders | Web Push keys (`npx web-push generate-vapid-keys`) and a contact URL or `mailto:` |
| `CRON_SECRET` | for reminders | Vercel Cron sends it to `/api/remind`; any long random string |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | for accounts | Upstash Redis, added by connecting the Upstash integration in Vercel. Without them, accounts live in memory (local development only) |

## Mobile apps

Android and iOS apps are built with Capacitor (`android/`, `ios/`). They load the deployed site, so they always match the web version, with microphone permission for the interview room. The *Mobile apps* workflow builds a debug APK and an iOS simulator app and attaches both to the run as artifacts.

- **Android:** install `stepwise-android/app-debug.apk` on a phone (allow installs from unknown sources) or an emulator.
- **iOS:** unzip `stepwise-ios-simulator.zip` and drag `App.app` onto a running iOS Simulator (Xcode 26+). A real iPhone needs the app signed with an Apple account in Xcode (`npx cap open ios`).


## Project layout

```
src/
├── lib/
│   ├── planner.js     task types, environments, nextStep()
│   ├── learner.js     BKT mastery + SM-2 reviews
│   ├── plan.js        validates the model's concept plan, grounding check
│   ├── prompts.js     all model prompts
│   ├── exercise.js    generates and validates an exercise for an environment
│   ├── runner.js      Pyodide worker runner + test verification
│   ├── stepcheck.js   local step matching
│   ├── simframe.js    sandboxed simulation page
│   ├── verify.js      runs generated exercises before you see them
│   ├── harness_run.py run once with trace()
│   ├── harness_cell.py notebook cells
│   ├── harness.py     runs learner code and tests (from Straight Shot)
│   ├── router.js      chat actions, router prompt and validation
│   ├── llm.js         client for /api/llm
│   ├── ingest.js      reads links, PDFs, Word files and images
│   ├── daily.js       today's goal and streak, from your history
│   ├── sync.js        merging this browser's copy with the account's
│   ├── useAccount.js  sign-in and background sync
│   ├── share.js       shareable climb links
│   ├── starters.js    ready-made climbs
│   ├── reminder.js    reminders: in the phone apps and in the browser
│   ├── book.js        long documents: sections, the map, passages per step
│   ├── interviews.js  recruiter and behavioral question sets, interview formats
│   ├── commands.js    slash commands
│   └── storage.js     localStorage, import/export validation
├── App.jsx            the teacher: actions, the focus screen and the session log
├── envs/              the twelve workspaces, including the interview room
└── components/        TopBar, HomeStart, NowCard, Staircase, SkimView (reader), IngestFlow, ClimbsPage, Summit, HistorySheet, Workspace, FeedItem, Composer, Progress, Settings, sign-in, sharing, Icons, Md
api/                   serverless functions: llm (model proxy and shared cache), ingest, auth, data, share (links and the Climbs list), push and remind (browser reminders)
server/                accounts, sessions, sync, sharing, push subscriptions and the Redis store behind them
scripts/               live check against the real model, starter-climb pre-generation
e2e/                   browser tests
android/, ios/         Capacitor apps
```


## Background

Stepwise builds on Straight Shot (Study Loop), which already picked a teaching method per kind of material. From it, Stepwise reuses its look, the test harness, the verify-tests-against-a-reference idea, the code-runner design (worker, timeout and restart), SM-2 scheduling and the guardrails. What changes: Straight Shot has the model generate a whole custom workspace per subject, while Stepwise keeps a fixed set of tested workspaces and generates only their content. It also replaces the free-text learner note with a per-concept mastery model and a prerequisite graph, and replaces the single 100 KB HTML file with a tested React app.

Built as a final project for CS205 at UC Riverside (Fall 2026). How AI tools were used is in [AI_USAGE.md](AI_USAGE.md).

## License

[MIT](LICENSE). Contributors follow the [code of conduct](CODE_OF_CONDUCT.md).
