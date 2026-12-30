# Stepwise

**Learn by doing, graded at every step.** Give Stepwise a goal, a link, your notes or a PDF. It plans a climb of steps, gives each step the workspace that fits that kind of knowledge, and grades every step of your own attempt instead of handing you the answer.

- **Web:** https://trystepwise.vercel.app
- **On your computer:** `npx getstepwise`, with *Sign in with ChatGPT* (see [Run it on your computer](#run-it-on-your-computer))
- **Phone:** Android and iOS apps

## Why

AI makes people faster at producing work but not at understanding it: learners who lean on an assistant finish sooner and then score lower once it's gone. What holds up is doing the thinking yourself, with feedback at the point you go wrong. Stepwise trains people the way models are trained with on-policy distillation and DAgger: you produce the attempt, a stronger model grades each step of it, and you're corrected at the step where you went off course.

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
- A GitHub link to a repo of coding exercises (a problem, solution and test file per folder) imports them as they are: each becomes a Code sandbox step, its own pytest file runs against your code, and exercises that need PyTorch run their tests on a Vercel Sandbox with PyTorch installed.
- The NeetCode repo link (`https://github.com/neetcode-gh/leetcode`) imports the NeetCode 150 in roadmap order. Stepwise writes each problem's description and tests in its own words and keeps only the tests NeetCode's MIT-licensed Python solution passes, with NeetCode's hints and a link to the problem on LeetCode.
- A message that's mostly links is read as a reading list: each post is digested with checked quotes and mapped as a reading order.
- Pages come in without copying links: Dock's Send to Stepwise, the Send to Stepwise bookmark (Settings) on a computer, Stepwise in the Share menu once it's installed on Android, or `/?add=<link>` from anywhere. Each is saved in Library, unread, with no model call; once a few are waiting, Home offers to take them in. Dock saves in the background through `POST /api/ingest` with `save: true` and the learner's Stepwise sign-in.
- Library retains original source links and available captured text separately from batch distillations. In signed-in hosted Stepwise, opt in to Background dreaming in Settings: a daily job tries a limited number of unread sources, merges quote-grounded claims and related prior material, and prepares a cards session without scheduling recall or granting mastery. Unreadable sources stay in Library for later retry. No Personal Library integration is used. The existing account and captured-text storage limits still apply.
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
- Voice works in every browser: interview questions are read aloud by Kokoro and answers are transcribed by Whisper on the server, so nothing downloads to the device. Chrome uses its own speech recognition while you talk.

**Progress**
- The home screen shows the one step that matters now: a due review first, then the next unlocked step.
- Bayesian knowledge tracing per step (mastered at 95%), prerequisites, and SM-2 spaced reviews aimed at what you missed.
- A daily climb and streak, reminders when reviews are due (in the phone apps and in the browser), and a summit animation when you finish a whole climb.

**Sharing and accounts**
- Share a climb as a read-only page anyone can start a copy of; publish it to **Climbs**, ranked by how many people finish. Climbs built from your own files, notes or resume can't be published.
- Optional accounts sync progress across devices, merging per goal. Add an optional recovery email to reset a forgotten password, or change your password or delete your account in Settings.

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
- Passwords are hashed with scrypt; sessions are HttpOnly cookies; sign-in and password reset are rate-limited; password reset links are single-use, expire after 30 minutes, and are stored only as SHA-256 hashes; changing or resetting a password signs out other devices.
- Fetched links are checked against private and local addresses at every redirect and resolved address, with a 25 MB cap.
- Generated simulations run in a sandboxed frame that can't reach the network; Python runs in the learner's browser.
- Security headers on every response; `npm audit` runs in CI.
- The local version listens on 127.0.0.1 only and refuses requests whose Host or Origin isn't its own.

## Run it on your computer

```bash
npx getstepwise
```

Needs Node.js 22 or later. It serves Stepwise at http://127.0.0.1:5199 and opens it. Under **Settings → ChatGPT**, choose **Sign in with ChatGPT**, then pick one model for quick tasks and one for planning and grading. Model calls go from your computer to OpenAI and count against your ChatGPT plan.

Everything stays on your computer: progress in the browser, and accounts, published climbs and cached answers in `~/.config/stepwise/`. Ready-made climbs are looked up on the site by a SHA-256 key only. The one exception is PyTorch exercises: their code and tests run on the site's Vercel Sandbox, as on the website, and on Google Colab through the Colab CLI if the site can't run them. Review reminders work too: the local server makes its own notification keys and sends the daily reminder while it is running. Without a ChatGPT sign-in, an `ANTHROPIC_API_KEY` in `.env` is used instead.

`npx getstepwise prep role.json` opens a role handed over by an application tracker or placement portal: Stepwise makes a climb for the skill gaps and one for the interview round. The package stays on your computer. See [docs/handoff.md](docs/handoff.md).

## MCP server (for AI agents)

[Connect your agent](https://trystepwise.vercel.app/mcp) for the hosted URL, CLI commands and downloadable client configurations. Use the hosted server for account sync.

Agents with Streamable HTTP and OAuth support can connect directly. For stdio clients that use Node.js, the setup page also provides a configuration for the third-party `mcp-remote` bridge.

**Run locally via stdio** for Python and JS verification. From a trusted checkout with dependencies installed, run `npm run mcp` or configure the agent to launch `node` with the absolute path to `bin/stepwise-mcp.mjs`. Local execution runs exercise code on your machine. Only use trusted exercises.

**Attach remotely via Streamable HTTP** (with **Sign in to Stepwise** OAuth 2.1):

```json
{
  "mcpServers": {
    "stepwise": {
      "url": "https://trystepwise.vercel.app/api/mcp"
    }
  }
}
```

When connecting from ChatGPT, Claude, Cursor, or another OAuth-capable MCP client, Stepwise opens an OAuth 2.1 sign-in and consent screen so the agent connects directly to your synced Stepwise account — letting it read your mastery/due reviews and save climbs straight into your library. Revoke access anytime by changing your password in Stepwise Settings.

When running `npx getstepwise` locally, `/api/mcp` is also served at `http://127.0.0.1:5199/api/mcp` with local Python & JS verification enabled (no login required on loopback).

### Tools, resources, and prompts

- **Environments:** Supports all 12 Stepwise workspaces, highlighting the 7 core/basic ones as defaults (`code`, `explain`, `work`, `steps`, `drill`, `sort`, `readcode`) alongside specialized ones (`sim`, `notebook`, `trace`, `interview`, `absorb`).
- **Exercise & import tools:** `list_environments`, `get_environment_schema`, `recommend_environment`, `verify_exercise` (with optional PyTorch sandbox check), `build_stepwise_import`, `import_github_exercises`, and `import_local_exercises` (local repos & adapter/test inventory).
- **Reading, interviews & quick reps:** `build_reading_item` (folded reader with verbatim quote checks), `build_post_video` (several posts as an illustrated video: your AI writes the ideas and the scene script, Stepwise checks the quotes, draws the pictures and reads it aloud), `build_interview_climb` (recruiter/behavioral/technical + resume/JD context), `build_role_prep` (a role from an application tracker becomes a gap climb and an interview climb; see [docs/handoff.md](docs/handoff.md)), and `build_quick_reps` (10-second drills attached as `seededReps`).
- **Account, sharing & study loops:** `whoami`, `share_stepwise_climb`, `list_public_climbs`, `get_shared_climb`, `get_learner_progress`, `save_climb_to_library` (auto-syncs to the OAuth Stepwise account via `mergePlan`, or local JSON on stdio), `patch_exercise` (changes only the fields you name on one step, verified before saving), `get_climb_exercises` (lists the learner's saved climbs, or returns one climb's full exercise payloads page by page), `reformat_exercise_text` (rewrites only the learner-facing text of saved steps, for example into rich Markdown, and refuses any change to code, tests, answers or progress), `chunk_document`, `extract_passages`, and `score_practice_attempt` (BKT/SM-2 + step/work/recall scoring).
- **Resources & prompts:** `stepwise://environments`, `stepwise://environments/{env}`, `stepwise://track-format`, `convert_exercise`, and `convert_exercise_set`.

## Mobile apps

The Android and iOS apps are built with Capacitor from `android/` and `ios/` and load the live site. To build them yourself:

```bash
npm run build && npx cap sync
npx cap open android   # or: npx cap open ios
```

## Develop

```bash
npm install
cp .env.example .env   # add ANTHROPIC_API_KEY
npm run dev            # http://localhost:5173
npm run lint
npm test
npm run build
```

Browser tests drive the app in Chromium with the model mocked:

```bash
pip install playwright && python -m playwright install chromium
npx vite --port 5179 &
e2e/run.sh
```

## Deploy

Vercel deploys every push to `main`. GitHub Actions runs lint, tests, `npm audit` and the build on every push and pull request.

| Variable | Required | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | yes | Model calls, server only |
| `STEPWISE_ACCESS_CODE` | recommended | Code users enter under Settings before the app calls the model |
| `STEPWISE_MODEL`, `STEPWISE_HAIKU_MODEL` | no | Model ids; default `claude-sonnet-5-5` and `claude-haiku-5-5` |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | for accounts | Upstash Redis |
| `RESEND_API_KEY`, `RESEND_FROM` | for password reset | Resend API key (free tier: 100 emails/day) and optional sender address |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | for reminders | Web Push keys (`npx web-push generate-vapid-keys`) and a `mailto:` contact |
| `CRON_SECRET` | for reminders | Any long random string; Vercel Cron sends it to `/api/remind` |

## Project layout

```
src/
  App.jsx        app state, actions and routes
  components/    screens and sheets
  envs/          the twelve workspaces
  lib/           planner, learner model, prompts, exercise checks, sync, reading
api/             serverless routes: llm, ingest, auth, data, share, push, remind
server/          accounts, sessions, sync, sharing, push, storage
bin/             the `npx getstepwise` local server
scripts/         starter-climb pre-generation and a live model check
e2e/             browser tests
android/, ios/   Capacitor apps
```

## Credits

How AI tools were used is in [AI_USAGE.md](AI_USAGE.md). The redesign followed [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0).

## License

[MIT](LICENSE). Contributors follow the [code of conduct](CODE_OF_CONDUCT.md).
