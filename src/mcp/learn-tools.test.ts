import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { describe, expect, it, onTestFinished } from 'vitest'

import { readFile } from 'node:fs/promises'

import type { LearnObjective, LearnObjectiveEvent, LearnTopic } from '../contracts/learn.js'
import { FakeAdapter } from '../testing/fake-adapter.js'
import { startTestMoxy } from '../testing/test-moxy.js'

const OBJECTIVES = [
  { label: 'Define a vector space', passBar: 'States closure under addition and scalar multiplication with an example.' },
  { label: 'Test linear independence', passBar: 'Determines whether a set of vectors is independent without hints.' },
  { label: 'Compute basis and dimension', passBar: 'Finds a basis and dimension for a subspace on an unseen problem.' },
]

async function connectMcp(url: string, token: string): Promise<Client> {
  const client = new Client({ name: 'learn-test', version: '1' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  )
  onTestFinished(() => client.close())
  return client
}

async function callJson<T>(client: Client, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const reply = await client.callTool({ name, arguments: args })
  if (reply.isError) {
    throw new Error((reply.content as { text: string }[])[0]?.text ?? 'tool error')
  }
  const text = (reply.content as { text: string }[])[0]?.text
  if (!text) throw new Error(`Expected JSON text from ${name}`)
  return JSON.parse(text) as T
}

async function callError(client: Client, name: string, args: Record<string, unknown> = {}): Promise<string> {
  const reply = await client.callTool({ name, arguments: args })
  expect(reply.isError).toBe(true)
  return (reply.content as { text: string }[])[0]?.text ?? ''
}

describe('/mcp/learn tools', () => {
  it('scopes coding tools to /mcp and Learn tools to /mcp/learn', async () => {
    const moxy = await startTestMoxy()
    const token = await readFile(moxy.paths.mcpToken, 'utf8')
    const codingClient = await connectMcp(`http://127.0.0.1:${moxy.mcpPort}/mcp`, token)
    const learnClient = await connectMcp(`http://127.0.0.1:${moxy.mcpPort}/mcp/learn`, token)

    const codingTools = (await codingClient.listTools()).tools.map(tool => tool.name).sort()
    const learnTools = (await learnClient.listTools()).tools.map(tool => tool.name).sort()

    expect(codingTools).toContain('task_create')
    expect(codingTools).toContain('worker_start')
    expect(codingTools).not.toContain('topic_create')
    expect(codingTools).not.toContain('objective_update')

    expect(learnTools).toEqual([
      'edge_create',
      'edge_delete',
      'objective_set',
      'objective_update',
      'topic_create',
      'topic_get',
      'topic_list',
      'topic_note_update',
      'topic_search',
    ])
  })

  it('enforces the 8-topic batch cap, deduplicates topics through topic_create, and checks edge cycles', async () => {
    const moxy = await startTestMoxy()
    const token = await readFile(moxy.paths.mcpToken, 'utf8')
    const homeClient = await connectMcp(`http://127.0.0.1:${moxy.mcpPort}/mcp/learn/home`, token)

    const nineTopics = Array.from({ length: 9 }, (_, index) => ({ title: `Topic ${index + 1}`, parents: ['science'] }))
    expect(await callError(homeClient, 'topic_create', { topics: nineTopics })).toContain('between 1 and 8 topics')

    const created = await callJson<{ topics: LearnTopic[] }>(homeClient, 'topic_create', {
      topics: [
        { title: 'Linear Algebra', parents: ['science'], tags: ['math'] },
        { title: 'Vectors', parents: ['science'] },
      ],
    })
    expect(created.topics).toHaveLength(2)
    const [linearAlgebra, vectors] = created.topics
    if (!linearAlgebra || !vectors) throw new Error('Expected created topics')

    const deduped = await callJson<{ topic: LearnTopic }>(homeClient, 'topic_create', {
      title: '  The Vector! ',
      parents: ['science'],
    })
    expect(deduped.topic.id).toBe(vectors.id)

    const search = await callJson<{ matches: (LearnTopic & { similarity: number })[] }>(homeClient, 'topic_search', {
      query: 'Linear Algebras',
    })
    expect(search.matches[0]?.id).toBe(linearAlgebra.id)

    await callJson(homeClient, 'edge_create', {
      sourceId: linearAlgebra.id,
      targetId: vectors.id,
      kind: 'subtopic',
    })
    expect(
      await callError(homeClient, 'edge_create', {
        sourceId: vectors.id,
        targetId: linearAlgebra.id,
        kind: 'subtopic',
      }),
    ).toContain('create a cycle')

    await callJson(homeClient, 'edge_create', {
      sourceId: vectors.id,
      targetId: linearAlgebra.id,
      kind: 'prerequisite',
    })
    expect(
      await callError(homeClient, 'edge_create', {
        sourceId: linearAlgebra.id,
        targetId: vectors.id,
        kind: 'prerequisite',
      }),
    ).toContain('create a cycle')

    const deleted = await callJson<{ deleted: boolean }>(homeClient, 'edge_delete', {
      sourceId: vectors.id,
      targetId: linearAlgebra.id,
      kind: 'prerequisite',
    })
    expect(deleted.deleted).toBe(true)
  })

  it('enforces objective_set and objective_update quote, step, and quickCheck prerequisite reachability rules end to end', async () => {
    const adapter = new FakeAdapter()
    const moxy = await startTestMoxy({ adapters: adapter })
    const token = await readFile(moxy.paths.mcpToken, 'utf8')

    const algebra = moxy.learn.createTopic({ id: 'algebra', title: 'Linear Algebra', parents: ['science'] })
    const matrices = moxy.learn.createTopic({ id: 'matrices', title: 'Matrices', parents: ['science'] })
    const sets = moxy.learn.createTopic({ id: 'sets', title: 'Sets & Functions', parents: ['science'] })
    const poetry = moxy.learn.createTopic({ id: 'poetry', title: 'Lyric Poetry', parents: ['literature'] })

    const homeClient = await connectMcp(`http://127.0.0.1:${moxy.mcpPort}/mcp/learn/home`, token)
    const topicClient = await connectMcp(`http://127.0.0.1:${moxy.mcpPort}/mcp/learn/topic/${algebra.id}`, token)

    expect(await callError(topicClient, 'objective_set', { objectives: OBJECTIVES.slice(0, 2) })).toContain('between 3 and 8 objectives')

    const setReply = await callJson<{ topic: LearnTopic; objectives: LearnObjective[] }>(topicClient, 'objective_set', {
      objectives: OBJECTIVES,
    })
    expect(setReply.objectives).toHaveLength(3)
    const [obj0, obj1] = setReply.objectives
    if (!obj0 || !obj1) throw new Error('Expected objectives')

    await callJson<{ objectives: LearnObjective[] }>(topicClient, 'objective_set', {
      topicId: matrices.id,
      objectives: OBJECTIVES,
    })
    const setsObjectives = await callJson<{ objectives: LearnObjective[] }>(topicClient, 'objective_set', {
      topicId: sets.id,
      objectives: OBJECTIVES,
    })
    const poetryObjectives = await callJson<{ objectives: LearnObjective[] }>(topicClient, 'objective_set', {
      topicId: poetry.id,
      objectives: OBJECTIVES,
    })
    const setsObj0 = setsObjectives.objectives[0]
    const poetryObj0 = poetryObjectives.objectives[0]
    if (!setsObj0 || !poetryObj0) throw new Error('Expected prerequisite and unrelated objectives')

    expect(
      await callError(topicClient, 'objective_update', {
        objectiveId: obj0.id,
        state: 'limited',
        quote: 'closure under addition',
        rationale: 'No active turn yet.',
      }),
    ).toContain('no turn is in progress')

    moxy.learn.sendMessage('home', { text: 'I am sure domain maps to codomain.', id: 'home-turn-1' })
    moxy.learn.sendMessage('topic:algebra', {
      text: 'A vector space has closure under addition and scalar multiplication, and I am sure domain maps to codomain.',
      id: 'turn-1',
    })
    await adapter.promptCount(2)

    expect(
      await callError(homeClient, 'objective_update', {
        objectiveId: setsObj0.id,
        state: 'proficient',
        quote: 'domain maps to codomain',
        rationale: 'Tried quickCheck from Home chat.',
        quickCheck: true,
      }),
    ).toContain('not allowed in Home chat')

    expect(
      await callError(topicClient, 'objective_update', {
        objectiveId: obj0.id,
        state: 'limited',
        quote: 'text the user never said',
        rationale: 'Hallucinated quote.',
      }),
    ).toContain('must appear in the learner')

    expect(
      await callError(topicClient, 'objective_update', {
        objectiveId: obj0.id,
        state: 'proficient',
        quote: 'closure under addition and scalar multiplication',
        rationale: 'Tried jumping two steps without quickCheck.',
      }),
    ).toContain('at most 1 state per turn')

    expect(
      await callError(topicClient, 'objective_update', {
        objectiveId: obj0.id,
        state: 'proficient',
        quote: 'closure under addition and scalar multiplication',
        rationale: 'Tried quickCheck on the chat topic itself.',
        quickCheck: true,
      }),
    ).toContain('never for the chat topic itself')

    expect(
      await callError(topicClient, 'objective_update', {
        objectiveId: poetryObj0.id,
        state: 'proficient',
        quote: 'domain maps to codomain',
        rationale: 'Tried quickCheck on an unrelated topic.',
        quickCheck: true,
      }),
    ).toContain('reachable from "algebra" through prerequisite links')

    expect(
      await callError(topicClient, 'objective_update', {
        objectiveId: setsObj0.id,
        state: 'proficient',
        quote: 'domain maps to codomain',
        rationale: 'Tried quickCheck before linking prerequisite.',
        quickCheck: true,
      }),
    ).toContain('reachable from "algebra" through prerequisite links')

    const stepUp = await callJson<{ objective: LearnObjective; event: LearnObjectiveEvent; topic: LearnTopic }>(
      topicClient,
      'objective_update',
      {
        objectiveId: obj0.id,
        state: 'limited',
        quote: 'closure under addition and scalar multiplication',
        rationale: 'Stated closure properties accurately.',
      },
    )
    expect(stepUp.objective.state).toBe('limited')
    expect(stepUp.topic.score).toBe(17)

    expect(
      await callError(topicClient, 'objective_update', {
        objectiveId: obj0.id,
        state: 'proficient',
        quote: 'closure under addition and scalar multiplication',
        rationale: 'Second increase in the same turn.',
      }),
    ).toContain('at most once per turn')

    await callJson(topicClient, 'edge_create', {
      sourceId: algebra.id,
      targetId: matrices.id,
      kind: 'prerequisite',
    })
    await callJson(topicClient, 'edge_create', {
      sourceId: matrices.id,
      targetId: sets.id,
      kind: 'prerequisite',
    })

    const quickCheckJump = await callJson<{ objective: LearnObjective; event: LearnObjectiveEvent; topic: LearnTopic }>(
      topicClient,
      'objective_update',
      {
        objectiveId: setsObj0.id,
        state: 'proficient',
        quote: 'domain maps to codomain',
        rationale: 'Sure and right on transitive prerequisite during quick check.',
        quickCheck: true,
      },
    )
    expect(quickCheckJump.objective.state).toBe('proficient')
    expect(quickCheckJump.event.quickCheck).toBe(true)
    expect(quickCheckJump.topic.score).toBe(33)

    const noteReply = await callJson<{ topic: LearnTopic }>(topicClient, 'topic_note_update', {
      notes: 'Quick check passed Sets & Functions; proceed to linear independence.',
    })
    expect(noteReply.topic.notes).toContain('Quick check passed')

    const detail = await callJson<{ topic: LearnTopic; objectives: LearnObjective[]; events: LearnObjectiveEvent[] }>(
      topicClient,
      'topic_get',
      {},
    )
    expect(detail.topic.id).toBe(algebra.id)
    expect(detail.topic.notes).toContain('Quick check passed')
    expect(detail.events).toHaveLength(1)

    for (const record of adapter.records) {
      adapter.answer(record.key, { output: 'Great work on closure!', error: null, nativeSessionId: `native-${record.key}` })
    }
    await moxy.learn.idle()
  })
})
