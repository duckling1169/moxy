import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { LEARN_AREAS } from '../contracts/learn.js'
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
  it('seeds the 10 areas and deduplicates new topics by normalized title', async () => {
    const { store } = await openLearnStore()
    const areas = store.listTopics()
    expect(areas.map(topic => ({ id: topic.id, title: topic.title }))).toEqual(
      LEARN_AREAS.map(area => ({ id: area.id, title: area.title })),
    )
    expect(areas[0]?.score).toBe(0)
    expect(areas[0]?.breadth).toBeNull()
    expect(areas[0]?.depth).toBeNull()

    const rust = store.createTopic({
      title: 'Rust',
      parents: ['computing-information'],
      tags: ['Systems', 'Systems', '  rust '],
    })
    expect(rust.parents).toEqual(['computing-information'])
    expect(store.mustGetTopic('computing-information').subtopics).toEqual([rust.id])
    expect(rust.tags).toEqual(['Systems', 'rust'])

    const duplicateArea = store.createTopic({ title: '  the computing and informations! ' })
    expect(duplicateArea.id).toBe('computing-information')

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

  it('canonicalizes related edges and rejects cycles for both subtopic and prerequisite edges', async () => {
    const { store } = await openLearnStore()
    const a = store.createTopic({ id: 'topic-a', title: 'Linear Algebra', parents: ['science'] })
    const b = store.createTopic({ id: 'topic-b', title: 'Matrices', parents: [a.id] })
    const c = store.createTopic({ id: 'topic-c', title: 'Eigenvalues', parents: [b.id] })

    expect(store.mustGetTopic(a.id).subtopics).toEqual([b.id])
    expect(store.mustGetTopic(b.id).subtopics).toEqual([c.id])
    expect(() => store.createEdge(a.id, a.id, 'subtopic')).toThrow('cannot link to itself')
    expect(() => store.createEdge(b.id, a.id, 'subtopic')).toThrow('create a cycle')
    expect(() => store.createEdge(c.id, a.id, 'subtopic')).toThrow('create a cycle')
    expect(() => store.createEdge(c.id, 'science', 'subtopic')).toThrow('create a cycle')

    store.createEdge(c.id, b.id, 'prerequisite')
    store.createEdge(b.id, a.id, 'prerequisite')
    expect(store.mustGetTopic(c.id).prerequisites).toEqual([b.id])
    expect(store.mustGetTopic(b.id).prerequisites).toEqual([a.id])
    expect(() => store.createEdge(a.id, b.id, 'prerequisite')).toThrow('create a cycle')
    expect(() => store.createEdge(a.id, c.id, 'prerequisite')).toThrow('create a cycle')

    store.createEdge(c.id, a.id, 'related')
    store.createEdge(a.id, c.id, 'related')
    expect(store.mustGetTopic(a.id).related).toEqual([c.id])
    expect(store.mustGetTopic(c.id).related).toEqual([a.id])
    expect(store.deleteEdge(c.id, a.id, 'related')).toBe(true)
    expect(store.mustGetTopic(a.id).related).toEqual([])
  })

  it('computes leaf scores, multi-parent breadth/depth, objective rules, and objective-driven review due dates', async () => {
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
    expect(obj0.state).toBe('untested')
    expect(obj0.lastTestedAt).toBeNull()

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
      state: 'proficient',
      quote: 'assignment moves ownership',
      rationale: 'Diagnosed command of ownership moves during quick check.',
      turnId: turn.id,
      quickCheck: true,
    })
    expect(firstUpdate.objective.state).toBe('proficient')
    expect(firstUpdate.objective.lastTestedAt).toBe('2026-11-22T09:00:00.000Z')
    expect(firstUpdate.objective.nextReviewAt).toBe('2026-11-23T09:00:00.000Z')
    expect(firstUpdate.objective.due).toBe(false)
    expect(firstUpdate.event.quickCheck).toBe(true)
    expect(firstUpdate.topic.score).toBe(33)
    expect(firstUpdate.topic.nextReviewAt).toBe('2026-11-23T09:00:00.000Z')
    expect(firstUpdate.topic.due).toBe(false)

    const secondUpdate = store.updateObjective({
      objectiveId: obj1.id,
      state: 'limited',
      quote: 'mutable references cannot alias',
      rationale: 'Identified aliasing rule with prompt scaffolding.',
      turnId: turn.id,
    })
    expect(secondUpdate.objective.lastTestedAt).toBe('2026-11-22T09:00:00.000Z')
    expect(secondUpdate.objective.due).toBe(false)

    expect(() =>
      store.updateObjective({
        objectiveId: obj1.id,
        state: 'proficient',
        quote: 'mutable references cannot alias',
        rationale: 'Try raising twice in same turn.',
        turnId: turn.id,
      }),
    ).toThrow('at most once per turn')

    store.endTurn(turn.id, { status: 'completed', output: 'Good job!', error: null, nativeSessionId: 'sess-1' })

    const preserved = store.setObjectives(tensors.id, [
      DRAFT_ONE,
      DRAFT_TWO,
      { label: 'Slice and reshape tensors', passBar: 'Predicts output shapes across broadcast operations.' },
    ])
    expect(preserved.find(item => item.label === DRAFT_ONE.label)?.state).toBe('proficient')

    expect(store.mustGetTopic(tensors.id).score).toBe(50)
    expect(store.mustGetTopic(autograd.id).score).toBe(0)
    expect(store.mustGetTopic(decorators.id).score).toBe(0)

    const pytorchTopic = store.mustGetTopic(pytorch.id)
    expect(pytorchTopic.score).toBeNull()
    expect(pytorchTopic.breadth).toBe(50)
    expect(pytorchTopic.depth).toBe(50)

    const pythonTopic = store.mustGetTopic(python.id)
    expect(pythonTopic.breadth).toBe(33)
    expect(pythonTopic.depth).toBe(50)

    const computingArea = store.mustGetTopic('computing-information')
    expect(computingArea.breadth).toBe(33)
    expect(computingArea.depth).toBe(50)

    setNow('2026-11-23T09:00:00.000Z')
    expect(store.mustGetTopic(tensors.id).due).toBe(true)
    expect(store.objectives(tensors.id)[0]?.due).toBe(true)
    expect(store.mustGetTopic(pytorch.id).due).toBe(false)

    const passedReview = store.updateObjective({
      objectiveId: obj0.id,
      state: 'proficient',
      quote: 'moves ownership unless Copy',
      rationale: 'Passed 1-day review recall.',
      userMessage: 'It moves ownership unless Copy is implemented.',
    })
    expect(passedReview.objective.state).toBe('proficient')
    expect(passedReview.objective.reviewStreak).toBe(1)
    expect(passedReview.objective.lastTestedAt).toBe('2026-11-23T09:00:00.000Z')
    expect(passedReview.objective.nextReviewAt).toBe('2026-11-26T09:00:00.000Z')
    expect(passedReview.topic.due).toBe(false)

    setNow('2026-11-26T09:00:00.000Z')
    expect(store.mustGetTopic(tensors.id).due).toBe(true)

    const failedReview = store.updateObjective({
      objectiveId: obj0.id,
      state: 'limited',
      quote: '',
      rationale: 'Needed help during review.',
      userMessage: 'I forgot.',
    })
    expect(failedReview.objective.state).toBe('limited')
    expect(failedReview.objective.reviewStreak).toBe(0)
    expect(failedReview.objective.nextReviewAt).toBeNull()
    expect(failedReview.topic.due).toBe(false)
    expect(store.objectiveEvents(tensors.id)).toHaveLength(4)
    expect(store.objectiveEvents(tensors.id, 2)).toHaveLength(2)
  })

  it('manages sessions, turn lifecycle, retries, attachments, and restart reconciliation', async () => {
    const { store, setNow } = await openLearnStore('2026-11-22T10:00:00.000Z')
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

    expect(store.mustGetTopic('science').lastChatAt).toBeNull()
    const topicTurn = store.startTurn({
      topicId: 'science',
      source: 'user:sci-1',
      input: 'Explain the scientific method',
      engine: 'agy',
      model: 'gemini-2.5-pro',
      effort: 'high',
    }).turn
    expect(store.mustGetTopic('science').running).toBe(true)
    expect(store.mustGetTopic('science').lastChatAt).toBe('2026-11-22T10:00:00.000Z')

    setNow('2026-11-22T10:05:00.000Z')
    const interrupted = store.interruptRunningTurns('Moxy restarted during this turn')
    expect(interrupted.map(item => item.id)).toEqual([topicTurn.id])
    expect(interrupted[0]?.status).toBe('cancelled')
    expect(interrupted[0]?.error).toBe('Moxy restarted during this turn')
    expect(store.mustGetTopic('science').running).toBe(false)
    expect(store.mustGetTopic('science').lastChatAt).toBe('2026-11-22T10:05:00.000Z')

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
