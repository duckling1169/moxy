# Learn

Learn is a tab for learning any subject with a tutor. It shows a map of topics above a chat. Every topic has its own chat and a score from 0 to 100.

## Topics

- Ten broad **areas** are seeded as root topics, such as Science, History & Geography and Computing & Information. The labels are generic on purpose, because the Dewey Decimal schedules are under copyright.
- A topic can have more than one **parent topic**. Topics link three ways: **subtopic**, **related** and **prerequisite**. Moxy refuses a subtopic or prerequisite link that would make a loop.
- Only chat creates topics. Say "I want to learn Rust" in Home chat, or split a topic in its own chat. Before it creates a topic, the tutor searches the topic index. Moxy compares titles after it removes case, punctuation, a leading "the" and simple plurals. A matching title gives back the existing topic, not a copy.
- Prerequisite links are hidden on the map. Long-term goals are ordinary topics, and the route to a goal is its chain of prerequisites.

## Scores

A **leaf topic** (a topic with no subtopics) has 3 to 8 **objectives**. Each has a label and a one-line pass bar. An objective is `untested` (0), `limited` (½) or `proficient` (1). The leaf score is the mean times 100. The server calculates it, and the model never picks a number.

A **parent topic** shows two numbers in place of a score:

- **Breadth:** the share of its leaves that you have started.
- **Depth:** the mean score of those started leaves.

A new subtopic adds a branch to explore. It does not lower a score you already have.

The tutor changes an objective with `objective_update`. The server enforces these rules:

- An increase must quote words from your current message. This stops the model from inventing evidence.
- An objective can go up one step per turn at most.
- A **quick check** may jump straight to `proficient`. It works only in a topic chat, and only on a prerequisite of that topic. It is how the tutor finds what you already know.
- A decrease is always allowed.

Topics for physical or performance skills can be marked **self-assessed**, because a text chat cannot watch you play the piano.

Why this design: analytic rubrics with separate criteria grade more reliably than one overall number ([Jonsson & Svingby, 2007](https://doi.org/10.1016/j.edurev.2007.05.002)). A model grades better when it gives a reason before the result ([Stahl et al., 2024](https://aclanthology.org/2024.bea-1.23/)). Models also flatter users ([Sharma et al., 2023](https://arxiv.org/abs/2310.13548)) and prefer text that sounds like their own ([Panickssery et al., 2024](https://arxiv.org/abs/2404.13076)). That is why scores need quoted evidence and stay under server control. Objectives are written as "can-do" statements, in the style of [CEFR](https://www.coe.int/en/web/common-european-framework-reference-languages).

## Reviews

When an objective reaches `proficient`, a review is due 1 day later. Each review you pass on a later day makes the next gap longer: 3, 7, 14 and then 30 days. A failed review drops the objective to `limited` and resets the gaps. A topic is due when one of its objectives is due. The map shows a small marker. There are no quotas and no push notifications.

## The tutor

- Each chat (Home, or one topic) keeps one native session. Moxy starts a new session after 20 turns, after a restart, or after you change the engine, model or effort. A short handoff carries over the topic, its objectives, notes and recent turns.
- Learn uses the same model picker as the orchestrator, and it works on Claude, Codex and Antigravity.
- The tutor can search the web and cite sources. It runs in an empty `~/.moxy/learn-workspace` folder and has only the Learn tools on `/mcp/learn`: `topic_list`, `topic_search`, `topic_get`, `topic_create`, `edge_create`, `edge_delete`, `objective_set`, `objective_update` and `topic_note_update`. Claude cannot use shell or file-edit tools. The ACP engines cannot block their own built-in tools, so for Codex and Antigravity the empty folder and the prompt are the only guard.
- Turns are short and phone-sized, one question at a time. The tutor asks you to try before it shows the answer, and it saves misconceptions in the topic notes.

## Map

The map follows [Obsidian's graph view](https://obsidian.md/help/plugins/graph) and uses [d3-force](https://d3js.org/d3-force) for layout. Topics with more links show larger. Color shows the score. Select a topic to open its chat. The List view is alphabetical, with score bars and due markers.

## Preview

`npm run web:preview` opens Learn with 52 sample topics and no models. To try a build on a phone without a restart, run `npm run preview:build`, and then `npm run preview:publish -- --static-dir <served web/dist>`. Open `/preview/index.html?preview=learn` on the Moxy address. The preview keeps everything in the tab and blocks network calls.
