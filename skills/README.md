# Moxy skills

The orchestrator's prompt lists each skill's name, description and absolute path. The orchestrator reads a skill when it needs it. It gives workers the path, or pastes a short skill into the brief. Workers on any engine read these files directly. The user's instructions take precedence.

| Skill                                                                                             | Source                                                                                                                            | Pinned upstream commit                     | License                                                          | Date added |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------- | ---------- |
| [creative-ideation](creative-ideation/SKILL.md) — independent idea generation                     | [Moxy](https://github.com/duckling1169/moxy), informed by [Verbalized Sampling](https://github.com/CHATS-lab/verbalized-sampling) | Not applicable                             | MIT                                                              | 2026-11-20 |
| [orchestrate-brainstorm](orchestrate-brainstorm/SKILL.md) — independent generation and validation | [Moxy](https://github.com/duckling1169/moxy)                                                                                      | Not applicable                             | MIT                                                              | 2026-11-20 |
| [token-audit](token-audit/SKILL.md) — find where tokens go and the one change that saves most     | [Moxy](https://github.com/duckling1169/moxy)                                                                                      | Not applicable                             | MIT                                                              | 2026-12-10 |
| [frontend-design](frontend-design/SKILL.md) — distinctive frontend design                         | [Anthropic skills](https://github.com/anthropics/skills/tree/e4bb5d960d87126ff3b3a8af1a104b7db67560ba/skills/frontend-design)     | `e4bb5d960d87126ff3b3a8af1a104b7db67560ba` | [Apache-2.0](frontend-design/LICENSE.txt)                        | 2026-11-20 |
| [impeccable](impeccable/SKILL.md) — design and critique guidance                                  | [Impeccable](https://github.com/pbakaus/impeccable/tree/b49177d32788f2dc585c42831d845dacf1ebed2c/.agent/skills/impeccable)        | `b49177d32788f2dc585c42831d845dacf1ebed2c` | [Apache-2.0](impeccable/LICENSE); [notice](impeccable/NOTICE.md) | 2026-11-20 |

## Brainstorming skills

The two brainstorming skills split ideation into independent work, a blind judge and a cheap test:

1. **Frame.** Agree on the goal, the constraints, the budget and a small rubric before anyone sees an idea.
2. **Diverge.** Three fresh workers get the same brief, each with a different lens, such as first principles, an analogy or inversion. They do not see each other's ideas, examples or any banned list.
3. **Converge.** The orchestrator pools and anonymizes the ideas and groups them by mechanism. A fresh judge scores them against the rubric in random order.
4. **Validate.** Check the finalists for prior art. A separate worker walks each one through five concrete cases and looks for one strategy that beats every case.
5. **Decide.** The user gets a short list with evidence and costs, and decides what to build.

Why this design:

- Models give very similar answers, both within one model and across models ([Artificial Hivemind](https://arxiv.org/abs/2510.22954)), and a shared discussion makes the overlap worse ([diversity collapse](https://arxiv.org/abs/2604.18005)). That is why the workers stay separate.
- Asking for five answers with stated probabilities gives more varied text ([Verbalized Sampling](https://arxiv.org/abs/2510.01171)).
- An independent critic raises the share of distinct ideas ([research ideation dialogue](https://arxiv.org/abs/2507.08350)).
- Count ideas as different only when they give different value, not different wording ([NoveltyBench](https://arxiv.org/abs/2504.05228)).

Nobody has tested the skill as a whole. In an earlier brainstorm, a banned list given to every worker made them repeat its items. A weighted pitch score also missed that one repeated simple strategy beat the game, which is why step 4 exists.

## Impeccable

Read `SKILL.md` and the files in `reference/` that you need. A command name means: read the matching reference and do that design work with the tools you have. Read the project's own design context, and read `reference/craft-floor.md` before you edit UI. Where the upstream text asks for a launcher, subagents, an install or a host-specific command, follow the user's instructions and the host's permissions. The upstream launcher, agents, hooks and live-browser tools are not included here.

For an optional anti-pattern check, run `npx --yes impeccable@4.10.0 detect <path>` on a file or folder. This downloads the pinned package if it is not cached. Its findings are prompts for review, not proof. Check the rendered UI on desktop and mobile.
