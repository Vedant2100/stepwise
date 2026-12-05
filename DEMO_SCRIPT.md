# Demo video script

Voiceover for [`public/demo.mp4`](public/demo.mp4) (93 seconds, no sound track). About 240 words; read at a normal pace, it fits the cuts.

| Time | On screen | Say |
|---|---|---|
| 0:00–0:05 | Stepwise, the climb rising | This is Stepwise. It makes understanding faster, not just output. |
| 0:05–0:11 | "AI made us faster at producing. Not at understanding." | With AI help, learners finish sooner, then score lower once it’s gone. |
| 0:11–0:18 | Six tools scattered, then "One place." | And learning anything means bouncing between lectures, slides, problem sets, an IDE, flashcards and a chatbot. Stepwise is one place, with the right workspace for each piece. |
| 0:18–0:23 | Home | Start from a goal, a link, your notes, or a PDF up to 300 pages. |
| 0:23–0:32 | Steps graded, a hint bubble at the mistake | You attempt first. Every step is graded, like a chess engine reviewing your game, and a hint lands right at the step that went wrong. |
| 0:32–0:38 | Eight workspaces | The practice fits the knowledge: |
| 0:38–0:52 | Simulation, Work it out, Code sandbox, Explain it back | sliders for intuition, step-graded derivations, real Python against real tests, explanations scored point by point. |
| 0:52–0:55 | Interview room | Answer interview questions out loud, graded against your own resume. |
| 0:55–0:58 | Quick reps | Ten-second reps between the bigger steps. |
| 0:58–1:02 | The reader | Read a post in its key lines; tap a highlight for a note. |
| 1:02–1:09 | Your climb, then Climbs | Mastery fills each step. Publish a climb, or start one someone else finished. |
| 1:09–1:14 | The summit | Finish, and plant the flag. |
| 1:14–1:22 | The agent loop | Sonnet plans and grades, Python verifies every exercise, plain code decides what comes next, and Haiku takes the quick calls. |
| 1:22–1:28 | Shipped | It’s live on the web, Android and iOS, with accounts, reminders, a security audit and 115 tests. |
| 1:28–1:33 | "Attempt first. Get graded at every step. Climb." | Attempt first. Get graded at every step. Climb. |

## Thesis

AI speeds up output, not understanding, and learning anything means switching between tools: a lecture, slides, a problem set, an IDE, flashcards, a chatbot. Stepwise puts it in one place and gives each piece of a topic the workspace that teaches it best. You attempt first, every step is graded, mistakes are corrected where they happen and come back on a schedule, and short wins keep you going.

## Sources

Studies:

- Shen & Tamkin (2026). [How AI assistance impacts the formation of coding skills](https://www.anthropic.com/research/AI-assistance-coding-skills). Anthropic. Randomized trial: the AI group averaged 50% on the follow-up quiz, the hand-coding group 67%.
- Bastani et al. (2025). [Generative AI without guardrails can harm learning: Evidence from high school mathematics](https://doi.org/10.1073/pnas.2422633122). PNAS. Plain GPT-4: 48% better during practice, 17% worse on the exam once access was removed; a tutor with guardrails largely avoided the harm.
- Kestin et al. (2025). [AI tutoring outperforms in-class active learning](https://doi.org/10.1038/s41598-025-97652-6). Scientific Reports. A tutor built on teaching best practice: students learned more in less time.
- Freeman et al. (2014). [Active learning increases student performance in science, engineering, and mathematics](https://doi.org/10.1073/pnas.1319030111). PNAS.
- VanLehn (2011). [The relative effectiveness of human tutoring, intelligent tutoring systems, and other tutoring systems](https://doi.org/10.1080/00461520.2011.611369). Educational Psychologist. Feedback on each step beats feedback on the final answer.
- Leroy (2009). [Why is it so hard to do my work? The challenge of attention residue when switching between work tasks](https://doi.org/10.1016/j.obhdp.2009.04.002). Organizational Behavior and Human Decision Processes.
- Roediger & Karpicke (2006). [Test-enhanced learning](https://doi.org/10.1111/j.1467-9280.2006.01693.x). Psychological Science. Retrieval practice beats rereading.
- Wilson et al. (2019). [The eighty five percent rule for optimal learning](https://doi.org/10.1038/s41467-019-12552-4). Nature Communications.

Methods from ML training that the practice loop borrows:

- Lu (2025). [On-policy distillation](https://thinkingmachines.ai/blog/on-policy-distillation/). Thinking Machines Lab. The teacher grades every step of the student’s own attempt.
- Ross, Gordon & Bagnell (2011). [A reduction of imitation learning and structured prediction to no-regret online learning](https://proceedings.mlr.press/v15/ross11a.html) (DAgger). AISTATS. The expert corrects the learner in the states the learner actually reaches.
