# Demo video script

Voiceover for [`public/demo.mp4`](public/demo.mp4) (84 seconds, no sound track). About 220 words; read at a normal pace, it fits the cuts.

| Time | On screen | Say |
|---|---|---|
| 0:00–0:05 | Stepwise, the climb rising | This is Stepwise. It makes understanding faster, not just output. |
| 0:05–0:11 | "AI made us faster at producing. Not at understanding." | AI made us faster at producing work, not at understanding it. With AI help, learners finish sooner, then score lower once it’s gone. And in AI, new papers and blogs land every day. |
| 0:11–0:19 | Six tools scattered, then "One place." | And learning anything means bouncing between a lecture, slides, a problem set, an IDE, flashcards and a chatbot. Every switch costs attention. Stepwise is one place, with the right workspace for each piece. |
| 0:19–0:29 | Steps graded, a hint at the mistake | You attempt first. Every step is graded, like a chess engine reviewing your game. Go wrong, and you get a hint right at that step, then carry on with your own solution. |
| 0:29–0:36 | Eight workspaces | The kind of practice follows the kind of knowledge: sliders for intuition, derivations for procedures, code for skills, your voice for interviews. |
| 0:36–0:40 | The demo climb | Here’s one climb: gradient descent, from scratch. |
| 0:40–1:01 | The eight workspaces, one after another | Feel the learning rate. Derive the gradient. Lock in the update rule. Code one step against real tests. Trace it. Find the bug. Put the loop in order. Then debug a diverging run, out loud. |
| 1:01–1:05 | Quick reps, three in a row | And quick reps: ten-second taps, instant feedback, streaks. |
| 1:05–1:11 | Ingest a post: guess first, then the author’s words | New post? Drop the link. Stepwise walks you through it idea by idea: guess first, read the author’s own words, recall it all at the end. |
| 1:11–1:19 | The agent loop | The model writes the content. Plain code decides what comes next, schedules reviews, and brings back what you got wrong. |
| 1:19–1:24 | "Attempt first. Get graded at every step. Climb." | Attempt first. Get graded at every step. Climb. |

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
