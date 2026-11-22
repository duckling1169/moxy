import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { LEARN_ROOT_TOPICS } from '../contracts/learn.js'
import { Database } from '../db/database.js'
import { MOXY_SCHEMA } from '../db/schema.js'
import { temporaryHome } from '../testing/harness.js'
import { LearnStore, scopeForTopic } from './store.js'

async function openLearnStore(initialNow = '2026-11-22T00:00:00.000Z') {
  let currentNow = initialNow
  const path = join(await temporaryHome(), 'moxy.db')
  const database = Database.open(path, MOXY_SCHEMA)
  onTestFinished(() => database.close())
  const store = new LearnStore(database, () => currentNow)
  return {
    store,
    setNow: (iso: string) => {
      currentNow = iso
    },
  }
}

const DRAFT_ONE = { label: 'Explain ownership moves', passBar: 'Predicts when an assignment moves vs copies without hints.' }
const DRAFT_TWO = { label: 'Apply borrowing rules', passBar: 'Identifies shared vs mutable reference conflicts in unseen code.' }
const DRAFT_THREE = { label: 'Annotate lifetimes', passBar: 'Writes lifetime parameters tying returned references to inputs.' }
const THREE_OBJECTIVES = [DRAFT_ONE, DRAFT_TWO, DRAFT_THREE]

describe('LearnStore', () => {
  it('seeds the 10 root topics and deduplicates new topics by normalized title', async () => {
    const { store } = await openLearnStore()
    const roots = store.listTopics()
    expect(roots.map(topic => ({ id: topic.id, title: topic.title }))).toEqual(
      LEARN_ROOT_TOPICS.map(root => ({ id: root.id, title: root.title })),
    )
    expect(roots[0]?.score).toBe(0)
    expect(roots[0]?.coverage).toBeNull()
    expect(roots[0]?.strength).toBeNull()

    const rust = store.createTopic({
      title: 'Rust',
      parents: ['computing-information'],
      tags: ['Systems', 'Systems', '  rust '],
    })
    expect(rust.parents).toEqual(['computing-information'])
    expect(rust.tags).toEqual(['Systems', 'rust'])

    const duplicateRoot = store.createTopic({ title: '  the computing and informations! ' })
    expect(duplicateRoot.id).toBe('computing-information')

    const vectors = store.createTopic({ title: 'Vectors', parents: ['science'] })
    const duplicateVector = store.createTopic({ title: 'The Vector' })
    expect(duplicateVector.id).toBe(vectors.id)

    const updated = store.updateTopic(rust.id, { notes: 'Focus on ownership', selfAssessed: true })
    expect(updated.notes).toBe('Focus on ownership')
    expect(updated.selfAssessed).toBe(true)
    expect(() => store.updateTopic(rust.id, { title: 'The Vectors' })).toThrow('already exists')

    const index = store.topicIndex()
    expect(index.find(entry => entry.id === vectors.id)?.normalizedTitle).toBe('vector')
    expect(store.searchSimilarTopics('Rust systems', 3)[0]?.topic.id).toBe(rust.id)
    expect(store.deleteTopic(vectors.id)).toBe(true)
    expect(store.getTopic(vectors.id)).toBeNull()
  })

  it('canonicalizes related edges and rejects cycles for both parent and needs edges', async () => {
    const { store } = await openLearnStore()
    const a = store.createTopic({ id: 'topic-a', title: 'Linear Algebra', parents: ['science'] })
    const b = store.createTopic({ id: 'topic-b', title: 'Matrices', parents: [a.id] })
    const c = store.createTopic({ id: 'topic-c', title: 'Eigenvalues', parents: [b.id] })

    expect(() => store.createEdge(a.id, a.id, 'parent')).toThrow('cannot link to itself')
    expect(() => store.createEdge(b.id, a.id, 'parent')).toThrow('create a cycle')
    expect(() => store.createEdge(c.id, a.id, 'parent')).toThrow('create a cycle')
    expect(() => store.createEdge(c.id, 'science', 'parent')).toThrow('create a cycle')

    store.createEdge(c.id, b.id, 'needs')
    store.createEdge(b.id, a.id, 'needs')
    expect(store.mustGetTopic(c.id).needs).toEqual([b.id])
    expect(store.mustGetTopic(b.id).needs).toEqual([a.id])
    expect(() => store.createEdge(a.id, b.id, 'needs')).toThrow('create a cycle')
    expect(() => store.createEdge(a.id, c.id, 'needs')).toThrow('create a cycle')

    store.createEdge(c.id, a.id, 'related')
    store.createEdge(a.id, c.id, 'related')
    expect(store.mustGetTopic(a.id).related).toEqual([c.id])
    expect(store.mustGetTopic(c.id).related).toEqual([a.id])
    expect(store.deleteEdge(c.id, a.id, 'related')).toBe(true)
    expect(store.mustGetTopic(a.id).related).toEqual([])
  })

  it('computes leaf scores, multi-parent coverage/strength, objectives rules, and review due dates', async () => {
    const { store, setNow } = await openLearnStore('2026-11-22T09:00:00.000Z')
    const python = store.createTopic({ id: 'python', title: 'Python', parents: ['computing-information'] })
    const ai = store.createTopic({ id: 'ai', title: 'Artificial Intelligence', parents: ['computing-information', 'science'] })
    const pytorch = store.createTopic({ id: 'pytorch', title: 'PyTorch', parents: [python.id, ai.id] })
    const tensors = store.createTopic({ id: 'tensors', title: 'Tensors', parents: [pytorch.id] })
    const autograd = store.createTopic({ id: 'autograd', title: 'Autograd', parents: [pytorch.id] })
    const decorators = store.createTopic({ id: 'decorators', title: 'Decorators', parents: [python.id] })

    expect(() => store.setObjectives(pytorch.id, THREE_OBJECTIVES)).toThrow('Only leaf topics have objectives')
    const [obj0, obj1] = store.setObjectives(tensors.id, THREE_OBJECTIVES)
    if (!obj0 || !obj1) throw new Error('expected objectives')

    const turn = store.startTurn({
      topicId: tensors.id,
      source: 'user:msg-1',
      input: 'An assignment moves ownership by default, and mutable references cannot alias.',
      engine: 'claude',
      model: 'claude-sonnet-4-5',
      effort: 'medium',
    }).turn

    const firstUpdate = store.updateObjective({
      objectiveId: obj0.id,
      state: 2,
      quote: 'assignment moves ownership',
      rationale: 'Diagnosed solid prior command of ownership moves.',
      turnId: turn.id,
      placement: true,
    })
    expect(firstUpdate.objective.state).toBe(2)
    expect(firstUpdate.objective.unaidedAt).toBe('2026-11-22T09:00:00.000Z')
    expect(firstUpdate.event.placement).toBe(true)
    expect(firstUpdate.topic.score).toBe(22)
    expect(firstUpdate.topic.nextReviewAt).toBe('2026-11-23T09:00:00.000Z')
    expect(firstUpdate.topic.due).toBe(false)

    expect(() =>
      store.updateObjective({
        objectiveId: obj0.id,
        state: 3,
        quote: 'assignment moves ownership',
        rationale: 'Try raising twice in same turn.',
        turnId: turn.id,
      }),
    ).toThrow('at most once per turn')

    store.updateObjective({
      objectiveId: obj1.id,
      state: 1,
      quote: 'mutable references cannot alias',
      rationale: 'Identified aliasing rule with prompt scaffolding.',
      turnId: turn.id,
    })
    store.endTurn(turn.id, { status: 'completed', output: 'Good job!', error: null, nativeSessionId: 'sess-1' })

    const preserved = store.setObjectives(tensors.id, [
      DRAFT_ONE,
      DRAFT_TWO,
      { label: 'Slice and reshape tensors', passBar: 'Predicts output shapes across broadcast operations.' },
    ])
    expect(preserved.find(item => item.label === DRAFT_ONE.label)?.state).toBe(2)

    expect(store.mustGetTopic(tensors.id).score).toBe(33)
    expect(store.mustGetTopic(autograd.id).score).toBe(0)
    expect(store.mustGetTopic(decorators.id).score).toBe(0)

    const pytorchTopic = store.mustGetTopic(pytorch.id)
    expect(pytorchTopic.score).toBeNull()
    expect(pytorchTopic.coverage).toBe(50)
    expect(pytorchTopic.strength).toBe(33)

    const pythonTopic = store.mustGetTopic(python.id)
    expect(pythonTopic.coverage).toBe(33)
    expect(pythonTopic.strength).toBe(33)

    const computingRoot = store.mustGetTopic('computing-information')
    expect(computingRoot.coverage).toBe(33)
    expect(computingRoot.strength).toBe(33)

    setNow('2026-11-23T09:00:00.000Z')
    expect(store.mustGetTopic(tensors.id).due).toBe(true)
    expect(store.mustGetTopic(pytorch.id).due).toBe(false)

    const retained = store.updateObjective({
      objectiveId: obj0.id,
      state: 3,
      quote: 'moves ownership unless Copy',
      rationale: 'Recalled move semantics cold 24h later.',
      userMessage: 'It moves ownership unless Copy is implemented.',
    })
    expect(retained.objective.state).toBe(3)
    expect(retained.topic.nextReviewAt).toBe('2026-11-26T09:00:00.000Z')
    expect(store.objectiveEvents(tensors.id)).toHaveLength(3)
    expect(store.objectiveEvents(tensors.id, 2)).toHaveLength(2)
  })

  it('manages sessions, turn lifecycle, retries, attachments, and restart reconciliation', async () => {
    const { store } = await openLearnStore('2026-11-22T10:00:00.000Z')
    const attachment = { id: '11111111-1111-1111-1111-111111111111', name: 'notes.pdf', type: 'application/pdf', size: 42, path: '/tmp/a' }
    expect(scopeForTopic(null)).toBe('home')
    expect(scopeForTopic('science')).toBe('topic:science')

    const homeStart = store.startTurn({
      topicId: null,
      source: 'user:home-1',
      input: 'I want to learn quantum mechanics',
      attachments: [attachment],
      engine: 'claude',
      model: 'claude-sonnet-4-5',
      effort: 'high',
    })
    expect(homeStart.created).toBe(true)
    expect(store.homeRunning()).toBe(true)
    expect(store.startTurn({ ...homeStart.turn, source: 'user:home-1' }).created).toBe(false)
    expect(() =>
      store.startTurn({
        topicId: null,
        source: 'user:home-2',
        input: 'Overlap',
        engine: 'claude',
        model: null,
        effort: null,
      }),
    ).toThrow('already in progress')

    store.endTurn(homeStart.turn.id, {
      status: 'failed',
      output: null,
      error: 'rate limited',
      nativeSessionId: 'native-home',
    })
    expect(store.homeRunning()).toBe(false)
    expect(store.session('home')).toBeNull()

    const retried = store.retryTurn(homeStart.turn.id, { engine: 'codex', model: 'gpt-5', effort: 'medium' })
    expect(retried.status).toBe('in_progress')
    expect(retried.engine).toBe('codex')
    expect(() => store.retryTurn(homeStart.turn.id)).toThrow('already retried')

    store.endTurn(retried.id, { status: 'completed', output: 'Added topics.', error: null, nativeSessionId: 'native-home-2' })
    expect(store.session('home')?.nativeSessionId).toBe('native-home-2')
    expect(store.session('home')?.sessionTurns).toBe(1)

    const topicTurn = store.startTurn({
      topicId: 'science',
      source: 'user:sci-1',
      input: 'Explain the scientific method',
      engine: 'agy',
      model: 'gemini-2.5-pro',
      effort: 'high',
    }).turn
    expect(store.mustGetTopic('science').running).toBe(true)

    const interrupted = store.interruptRunningTurns('Moxy restarted during this turn')
    expect(interrupted.map(item => item.id)).toEqual([topicTurn.id])
    expect(interrupted[0]?.status).toBe('cancelled')
    expect(interrupted[0]?.error).toBe('Moxy restarted during this turn')
    expect(store.mustGetTopic('science').running).toBe(false)

    expect(store.messages(null)).toHaveLength(4)
    expect(store.referencedUploadIds()).toEqual(new Set([attachment.id]))

    const secondTopicTurn = store.startTurn({
      topicId: 'science',
      source: 'user:sci-2',
      input: 'Try again',
      engine: 'agy',
      model: null,
      effort: null,
    }).turn
    expect(store.stopRunningTurn('science')?.id).toBe(secondTopicTurn.id)
    expect(store.stopRunningTurn('science')).toBeNull()
  })
})
