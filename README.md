# Stepwise

Give it an objective, like "understand and implement attention" or "learn Spanish travel phrases", and optionally some source material. Stepwise breaks the objective into concepts, labels what kind of learning each one takes, and gives you one exercise at a time in the environment that fits:

| Task type | Environment | What you do |
|---|---|---|
| Concept | **Explain it back** | Explain the idea; it's graded against a rubric, with what you missed |
| Procedure | **Work it out** | You write the whole solution; every step of it is graded (Brilliant to Blunder). At the first wrong step you get a hint and redo it from there; still stuck, you see the fix and explain why it's right, then continue. The guided **Step workspace** is offered as an alternative |
| Skill | **Code sandbox** | Write Python in the browser against tests that were checked against a reference solution |
| Recall | **Retrieval drill** | Answer cards from memory |
| Intuition | **Simulation** | Move sliders on a live model, then predict-and-check |
| Code reading | **Read & debug** | Predict what snippets print, then fix a bug until the tests pass |
| Ordering | **Sort & sequence** | Drag steps into order, or sort items into categories |
| Data | **Data notebook** | Python cells with numpy, pandas and matplotlib; hidden checks on your variables |
| Algorithm | **Algorithm tracer** | Predict the state after each step of a real run, then complexity questions |
| Absorbing material | **Read & retain** | Read short excerpts copied from your material and put each in your own words, then recall them from cues, then connect the ideas |
| Interview | **Interview room** | Questions read aloud; answer out loud (live transcript) against a timer; each answer graded with what was weak, what was missing and a tighter version in your words; weak answers get one follow-up |

A learner model tracks how well you know each concept and picks what comes next. Concepts open up once their prerequisites are mastered, and mastered concepts come back for spaced reviews.

CS205 (UCR, Fall 2026) final project. It builds on [Straight Shot](https://github.com/Vedant2100/straightshot), my earlier single-file tutor; see [Lineage](#lineage).

## CS205 submission

| Requirement | Where |
|---|---|
| Code on GitHub, @FYYFU as collaborator | this repo |
| AI usage summary | [AI_USAGE.md](AI_USAGE.md) |
| Live demo | https://trystepwise.vercel.app (bonus: deployed) |
| Demo video | [public/demo.mp4](public/demo.mp4), script and study links in [DEMO_SCRIPT.md](DEMO_SCRIPT.md), also on the site: the play button in the top bar, or https://trystepwise.vercel.app/#demo |
| Android app | *Mobile apps* workflow → `stepwise-android` artifact (bonus) |
| iOS app | *Mobile apps* workflow → `stepwise-ios-simulator` artifact (bonus) |
| Security | API key only on the server (`.env`, never committed); model calls gated by an access code (compared in constant time) and capped per network; scrypt password hashes, HttpOnly cookies, rate-limited sign-in, password change that signs out other devices, account deletion; fetched links checked against private addresses at every redirect and resolved address, with a 25 MB cap; generated code runs sandboxed; security headers on every response; `npm audit` clean in CI |

Stepwise doesn't extend the course's mood-tracker base; it's a separate app built the same way (with an AI coding agent), so the rubric's feature depth and breadth apply to the features below.

## Features

Added in the final round:

- **One home, a glass top bar and keyboard shortcuts:** every screen has its own address (`/home`, `/goal/:id`, `/goal/:id/step/:step`, `/read/:id`, `/progress`, `/climbs`, `/settings`), the sidebar became a floating icon bar, and single keys open each sheet and close it again (H, N, G, P, C, `/`, `,`, D, `\`, `?`).
- **Three ready-made climbs:** the hand-written gradient descent demo; a **robotics recruiter screen** whose questions follow what recruiters at warehouse-robotics companies ask (background, US work authorization and sponsorship for international students, earliest start date, on-site work); and a long blog post to read. Attach your resume with `/resume` and the questions stay the same while the grading checks each answer against it.
- **Reader:** only the key sentences show at first, in the post's own order and formatting; runs of other paragraphs and figures fold into blurred strips you open in place. Tap a highlight for a short note in a comic speech bubble. Phones turn pages like a book; desktops scroll. Fonts, size and theme are synced across devices.
- **Documents up to 300 pages:** a long file is split into sections and mapped once with Haiku (each section's heading and a one-line summary); the climb is planned from that map, and each step gets only the passages about its own concept. The full text stays on the device; only the map syncs.
- **Climbs:** publish a climb from the share dialog (never one built from your own files, notes or resume) and browse everyone's on the Climbs sheet, ranked by how many people finish, with one count per network.
- **Summit:** finishing every step of a climb plays the steps rising in gold and a flag planted on top, once per climb, with a link to the next climb.
- **Reminders in the browser:** signed-in users can turn on a morning notification when reviews are due (Web Push with a service worker; a daily Vercel cron sends at most one note per account).
- **Models per task:** Haiku for quick calls (routing chat, quick reps, reader notes, single-step checks, mapping documents and reading lists), Sonnet where judgment matters (plans, exercises, finding a post's ideas, grading, Ask). A Haiku request reuses an answer Sonnet already cached.
- **Slash commands:** `/read` or `/blog` with links, `/notes`, `/climb`, `/reps`, `/next`, `/progress`, `/resume`.
- **Errors in one shape:** every API route answers JSON `{error}` with a status that says what went wrong; the client retries once when the model is busy and says plainly when you're offline.
- **One goal per objective:** starting a climb you already have opens it, and untouched duplicates are removed.
- **Lighter first load:** the maths renderer and rarely used screens load on demand, halving the first download (266 KB to 127 KB gzipped).

Earlier:

- **One next step, not a chat thread:** the app opens on the single step that matters now (a due review first, then the next unlocked concept) with its workspace type and Start or Resume, and the climb drawn beside it. The sidebar holds New goal, today's count and streak, **Steps and progress** (every step with its workspace, mastery and next review; start any step from there), your goals, and your Reading. Below it is one input that takes anything: a goal, notes, links, a file, a question, or a change (“less theory”, “make it a recruiter screen”). A model-based router picks the action, validated before anything runs. Only what came back from your last action shows above the step, so a plan change shows as a short added/removed list instead of a new message. The full session log is behind **History**. Starting a step opens a full-screen workspace for its task type; Back keeps your work.
- **Objective → concept plan:** the model proposes 3–12 concepts in prerequisite order, each with a task type. The plan is validated before use: unknown types are dropped, and prerequisites may only point to earlier concepts, so the graph can't loop.
- **Why Work it out works this way:** reading the AI's output is like supervised fine-tuning (dense feedback, but on someone else's path), and struggling alone is like RL (your own path, but only a pass/fail at the end). Work it out copies on-policy distillation: you produce the attempt and a stronger model grades every step of it, then corrects you at the step where you went wrong (as in DAgger) instead of showing a whole solution.
- **Shared cache, so the model isn't paid twice:** plans and exercises don't depend on who asks, so `/api/llm` stores them in Vercel's Runtime Cache under a hash of model, prompt and variant, and serves them to every later user (30-day TTL). Repeat practice on a concept rotates through 3 variants. If a cached exercise fails verification, the retry bypasses the cache and replaces it. Gradings and chat depend on your own words and are never cached. No database needed.
- **Any material:** paste notes or a link, or attach (or drop, or paste) a PDF, Word file or photo. Links are read on the server (article text, headings, lists and figures extracted; private addresses refused), with Anthropic's web fetch tool as the fallback, cached per URL for a day; PDFs and Word files are read in the browser at no cost; images are turned into notes by the model. Material the learner provides is treated as the source of truth: the model may not contradict it or invent facts about them.
- **Reading lists:** a file, paste or message that's mostly links is read as a reading list (up to 10 links): every post is fetched, the app says which couldn't be opened, each post is digested into key points tied to exact quotes (invented quotes are dropped), and a flowchart above the next step shows a reading order, the main ideas of each post and which posts build on which. Each exercise is grounded in the post its concept came from.
- **Change the climb by asking:** “I don't want to practice code, this is a recruiter screen” rewrites the plan. Concepts that stay keep their progress.
- **Context without a thread:** recent exchanges still go with each request, the instructions and objectives sit in a cached system prompt, and answers to questions offer next steps as buttons.
- **Ingest a post:** paste one or more links on their own. It opens in **Skim**, which never asks you to read more than the post: a diagram of the post's main ideas and how they connect comes first, then only the key sentences, headings and the post's own figures and captions, with the rest folded (one tap opens it) and a count of how many of its words you actually read. The layout is serif at a reading measure, with the post's headings and lists kept. The key sentences stay in full ink while the rest goes soft, a line down the left margin marks each main idea, and margin notes give each idea's name, its one-line takeaway and how it connects to the others; the idea you're reading lights up. Scroll on past the end for the next post. At the end you choose: **Done** keeps it under **Reading** in the sidebar only, **Add to a goal** puts its ideas into a climb you already have, and **Remember it** turns it into its own climb with the study pass: you read the post itself, in order, with a quick guess right before each of its 3–7 key passages (prequestions help most for the ideas they cover). Once you answer, the passage is highlighted and the text continues; Ask explains anything in the post; quotes not found in the post are dropped. You recall every idea at the end. Several links are taken in one after another. A remembered post becomes a climb grounded in it, saved as you go (stopping early keeps what you took in), and what you recalled starts further up. Reading entries sync like goals and reopen with no model call.
- **Quick reps:** a stream of 10-second items (predict, which explanation is right, spot the bug, next step, one-word recall) you answer with a tap or a word. Feedback is instant, a run counter builds, the next set loads while you play, and every answer nudges mastery (less than a worked answer does); a miss on a mastered concept brings it back for review.
- **Ask, inside every workspace:** a tutor panel that sees the exercise and your work on screen (typed answers, code, graded steps) and answers with the smallest hint that gets you moving, or the answer if you ask for it outright. The stuck nudge offers it too.
- **Workspaces up front:** an icon rail down the left of every workspace (best fits first) switches the kind of practice in place, with a loading state instead of a trip back to the main screen; the title opens a menu to jump to any step of the climb; and a nudge to try another one when you missed last time, sit idle, or are on an easy streak.
- **Daily climb:** a count for today's goal (due reviews plus one new step), a streak worked out from your history (so it syncs), a badge when the day is done, and an optional daily reminder in the phone apps. Missing a day only makes the next set a little bigger.
- **Demo climb:** *Gradient descent, from scratch* is hand-written (`src/lib/demos.js`): eight steps in eight different workspaces, every piece of its code checked by running it, so it opens instantly and costs nothing.
- **Starter climbs:** ready-made objectives, shown on the first screen and under **+ New goal**, whose plans and first exercises are pre-generated into the shared cache (`scripts/warm.mjs`, run by the *Warm starter climbs* workflow). Cached replies are served without the access code, so a first-time visitor can start one immediately; anything that reaches the model still needs the code.
- **Accounts and sync:** optional username/password accounts (scrypt hashes, HttpOnly session cookie, rate-limited sign-in) with progress stored in Upstash Redis. Each objective carries an `updatedAt`, deletions leave tombstones, and saves use a versioned compare-and-set, so two devices merge per objective instead of overwriting each other.
- **Shareable climbs:** a public read-only page (`/c/<id>`) showing a climb's concepts and progress, with “Start this climb” to begin your own copy. Only the plan and progress are published, never notes, answers or the username.
- **Stop and timeouts:** every model call has a 90-second limit, and a Stop button cancels one in progress.
- **Grounding check:** with source material, every concept must quote the source, and the quote is checked against it word for word. Concepts whose quote isn't found are flagged.
- **Environment chosen per concept,** with a recommended default and a manual override. Each attempt logs which environment was recommended and which was used.
- **Learner model:** Bayesian Knowledge Tracing per concept (mastery at 95%); the learning bonus applies only to correct answers, so a failed attempt never raises mastery. Then SM-2 spaced reviews.
- **Planner:** due reviews first. Then, among concepts whose prerequisites are mastered: a concept you just missed comes straight back (with a different exercise), then new concepts in climb order, then ones you've passed but not mastered. After three misses in a row a concept waits until last. You can also pick any concept yourself.
- **Workspaces, each with its own backend:**
  - *Code IDE:* task and hints, editor, tests and console side by side; tests rerun as you type; ⌘/Ctrl+Enter runs.
  - *Derivation pad:* math renders as you type (KaTeX); steps that match the expected step are accepted locally without a model call; scratchpad.
  - *Explain:* writing pad with word count; the rubric ticks off point by point after grading, with the matching source passage.
  - *Deck:* progress strip, streaks, keyboard (Enter flips, 1 missed, 2 had it).
  - *Read & debug:* the expected output of each snippet comes from actually running it; snippets that error are dropped; the bug-fix part is kept only if its tests pass on the fixed code and fail on the buggy one.
  - *Sort & sequence:* drag and drop, with arrow buttons and click-to-place for keyboard users.
  - *Data notebook:* cells share one Python namespace; numpy/pandas/matplotlib load on demand; plots render as images; hidden checks run against a copy of your variables; tasks whose checks fail on their own solution are removed.
  - *Algorithm tracer:* the generated implementation runs once with a `trace()` hook that records the state at each step; you predict each state (Python literal syntax accepted) and are checked against the real run.
  - *Simulation:* the model writes only a small compute function. It runs in an iframe sandboxed with `allow-scripts` only (no access to Stepwise's storage or cookies) and a CSP that blocks all network requests; Stepwise's own code draws the sliders and chart.
- **Code sandbox runner:** CodeMirror editor; Python runs in a Web Worker via Pyodide; infinite loops are stopped and the runner restarts. Generated tests that the hidden reference solution fails are removed before you see them.
- **Guardrails against over-relying on help:** hints come one at a time; a step can only be revealed after a wrong try; the code solution unlocks only after a run, and revealing it caps the score at 50.
- **Progress:** mastery bars, prerequisite locks, review dates and recent practice per objective.
- **Data:** saved in your browser; export to and import from JSON, with the file's structure checked on import.
- **Design:** pine for the one primary action and marigold only where it means progress: the climb, the blaze marking where you are, the summit. Literata for headings and reading, Atkinson Hyperlegible Next for the interface, hairlines instead of heavy shadows. The redesign followed [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0): audit the AI-UI tells, set a direction, then fix spacing, color, icons, copy, type and layout in that order. Light and dark themes; responsive down to phones.

## Setup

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

## How it fits together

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
│   ├── reminder.js    daily reminder in the phone apps, push reminders in the browser
│   ├── book.js        long documents: sections, the map, passages per step
│   ├── interviews.js  recruiter and behavioral question sets, interview formats
│   ├── commands.js    slash commands
│   └── storage.js     localStorage, import/export validation
├── App.jsx            the teacher: actions, the focus screen and the session log
├── envs/              the ten workspaces, including the interview room
└── components/        TopBar, HomeStart, NowCard, Staircase, SkimView (reader), IngestFlow, ClimbsPage, Summit, HistorySheet, Workspace, FeedItem, Composer, Progress, Settings, sign-in, sharing, Icons, Md
api/                   serverless functions: llm (model proxy and shared cache), ingest, auth, data, share (links and the Climbs list), push and remind (browser reminders)
server/                accounts, sessions, sync, sharing, push subscriptions and the Redis store behind them
scripts/               live check against the real model, starter-climb pre-generation
e2e/                   browser tests
android/, ios/         Capacitor apps
```

## Lineage

Stepwise builds on Straight Shot (Study Loop), which already picked a teaching method per kind of material. From it, Stepwise reuses its look, the test harness, the verify-tests-against-a-reference idea, the code-runner design (worker, timeout and restart), SM-2 scheduling and the guardrails. What changes: Straight Shot has the model generate a whole custom workspace per subject, while Stepwise keeps a fixed set of tested workspaces and generates only their content. It also replaces the free-text learner note with a per-concept mastery model and a prerequisite graph, and replaces the single 100 KB HTML file with a tested React app.

See [THESIS.md](THESIS.md) for the reasoning and [AI_USAGE.md](AI_USAGE.md) for how AI tools were used.

## License

[MIT](LICENSE). Contributors follow the [code of conduct](CODE_OF_CONDUCT.md).
