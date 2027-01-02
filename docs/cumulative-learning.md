# Cumulative learning

## Sources

Library keeps each article as a separate track. A saved, unread link with no processing record is pending. A failed read stays in Library with a retry action. Successful consolidation links the article to the saved session and records the sources that were processed. A source can be set aside or contribute no selected idea. Processing a source says nothing about the learner's progress.

The scheduled pass loads missing public pages in batches of up to 12 every two days. Pro accounts can start a distillation with two readable posts. Each daily pass attempts up to two islands, with at most eight new posts per island and a limited sample of previous evidence. A single remaining post can extend an existing session. The next pass compares current membership with the session's actual sources, including legacy URLs. Failed sources wait three days before automatic retry. Existing account size and execution time limits still apply.

## Ideas and reviews

The session stores a local idea ID for the reader, questions and media. A separate knowledgeId identifies the underlying claim across sessions. Matching uses normalized claim text. A small wording change involving articles such as “the” can also match when the same source passage supports both versions. Broader paraphrases can remain separate. Conflicting claims should stay distinct.

A new idea has no due date. Advancing a card, answering a comic question or completing a video scene starts the one-day and seven-day checks for the ideas covered. An unopened session can wait indefinitely. Older schedules without a recorded introduction or answer return to the learning queue. Existing answers, including misses, survive.

A refresh retains prior ideas and remaps their citations and checks. During sync the newest generation supplies the session content. Progress follows the idea across sessions and devices. If two devices answer the same review slot, the later answer wins. The first introduction keeps its original schedule.

## Verification

Run `npm test` for the model, sync, scheduled passes and UI tests. With the app on port 5179 and Playwright installed, run `python3 e2e/test_many.py` for media and recall.

## World

World places one point per knowledgeId near the source island and combines citations from matching sessions. Next stop prioritizes overdue checks and can open one specific idea. During recall, the location hides the claim and passages until the learner answers. The first and second successful recalls raise the location's level. A missed check remains visible.

Run `python3 e2e/test_island_dive.py` to exercise island distillation, focused learning, recall and the return to source evidence.
