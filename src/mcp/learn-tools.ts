import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

import { LEARN_OBJECTIVE_STATES, matchesTopic } from '../contracts/learn.js'
import type { LearnEdgeKind, LearnObjectiveState, LearnScope, LearnTopic, NewLearnTopic } from '../contracts/learn.js'
import { MOXY_MCP_NAME } from '../contracts/mcp.js'
import { LEARN_TOPIC_NOTE_LIMIT, topicIdForScope } from '../learn/service.js'
import type { LearnService } from '../learn/service.js'
import { asToolResult } from './tool-result.js'

const TOPIC_ID_PATTERN = /^[\w-]{1,64}$/
const EDGE_KINDS = ['subtopic', 'related', 'prerequisite'] as const satisfies readonly LearnEdgeKind[]
const readOnly = { annotations: { readOnlyHint: true } }

const topicDraftSchema = z.object({
  title: z.string().describe('Topic title'),
  parents: z.array(z.string()).optional().describe('Parent topic or Area ids (creates subtopic links)'),
  subtopics: z.array(z.string()).optional().describe('Subtopic ids under this topic'),
  related: z.array(z.string()).optional().describe('Related topic ids'),
  prerequisites: z.array(z.string()).optional().describe('Prerequisite topic ids for this topic'),
  tags: z.array(z.string()).optional().describe('Short descriptive tags'),
  selfAssessed: z.boolean().optional().describe('True for physical or performative skills assessed via self-report'),
  notes: z.string().optional().describe('Initial tutor notes for this topic'),
})

const objectiveDraftSchema = z.object({
  label: z.string().describe('Concise objective label'),
  passBar: z.string().describe('Single-line criterion that defines passing this objective'),
})

export function parseLearnMcpPath(pathname: string): LearnScope | null {
  if (pathname === '/mcp/learn' || pathname === '/mcp/learn/' || pathname === '/mcp/learn/home') return 'home'
  const prefix = '/mcp/learn/'
  if (!pathname.startsWith(prefix)) return null
  const raw = decodeURIComponent(pathname.slice(prefix.length))
  const topicId = raw.replace(/^topic[:/]/, '')
  return TOPIC_ID_PATTERN.test(topicId) ? `topic:${topicId}` : null
}

function summarizeTopic(topic: LearnTopic) {
  return {
    id: topic.id,
    title: topic.title,
    parents: topic.parents,
    subtopics: topic.subtopics,
    related: topic.related,
    prerequisites: topic.prerequisites,
    tags: topic.tags,
    score: topic.score,
    breadth: topic.breadth,
    depth: topic.depth,
    selfAssessed: topic.selfAssessed,
    due: topic.due,
    nextReviewAt: topic.nextReviewAt,
  }
}

function resolveScopeTopicId(scope: LearnScope, explicitTopicId?: string): string {
  const target = explicitTopicId?.trim() || topicIdForScope(scope)
  if (!target) {
    throw new Error('A topicId is required when calling this tool from Home chat.')
  }
  return target
}

type SingleTopicArgs = {
  topics?: NewLearnTopic[] | undefined
  title?: string | undefined
  parents?: string[] | undefined
  subtopics?: string[] | undefined
  related?: string[] | undefined
  prerequisites?: string[] | undefined
  tags?: string[] | undefined
  selfAssessed?: boolean | undefined
  notes?: string | undefined
}

function toNewTopicDrafts({ topics, title, ...rest }: SingleTopicArgs): NewLearnTopic[] {
  if (topics !== undefined) return topics
  if (title === undefined) throw new Error('Pass either topics (an array of 1 to 8 topics) or a title to topic_create.')
  return [{ title, ...rest }]
}

export function createLearnMcpServer(learn: LearnService, scope: LearnScope, version: string): McpServer {
  const server = new McpServer({ name: MOXY_MCP_NAME, version })

  server.registerTool(
    'topic_list',
    {
      title: 'List topics on the map',
      description:
        'Read the topic index across all Areas and topics, with parents, subtopics, prerequisites, related links, leaf score or parent breadth/depth, and review due status.',
      inputSchema: {
        query: z.string().optional().describe('Optional title or tag substring filter'),
        dueOnly: z.boolean().optional().describe('When true, only return leaf topics currently due for review'),
      },
      ...readOnly,
    },
    args =>
      asToolResult(() => {
        const all = learn.listTopics()
        const filtered = all.filter(topic => (!args.query || matchesTopic(topic, args.query)) && (!args.dueOnly || topic.due))
        return { topics: filtered.map(summarizeTopic) }
      }),
  )

  server.registerTool(
    'topic_search',
    {
      title: 'Search for similar topics',
      description: 'Search the normalized topic index for existing or near-duplicate topics before creating a new topic.',
      inputSchema: {
        query: z.string().describe('Candidate topic title or keywords to search for'),
        limit: z.number().int().min(1).max(20).optional().describe('Maximum matches to return (default 5)'),
      },
      ...readOnly,
    },
    args =>
      asToolResult(() => ({
        matches: learn.searchSimilarTopics(args.query, args.limit ?? 5).map(({ topic, similarity }) => ({
          ...summarizeTopic(topic),
          similarity,
        })),
      })),
  )

  server.registerTool(
    'topic_get',
    {
      title: 'Read a topic',
      description:
        'Read a topic with its objectives, tutor notes, neighbors and recent objective updates. Defaults to the current topic in a topic chat.',
      inputSchema: {
        topicId: z.string().optional().describe('Topic id; defaults to the active topic in a topic chat'),
      },
      ...readOnly,
    },
    args => asToolResult(() => learn.getTopicDetail(resolveScopeTopicId(scope, args.topicId))),
  )

  server.registerTool(
    'topic_create',
    {
      title: 'Create topics',
      description:
        'Create 1 to 8 topics on the map and link them to Areas, parent topics, subtopics, prerequisites or related topics. If a normalized title already exists, returns the existing topic instead of creating a duplicate.',
      inputSchema: {
        topics: z.array(topicDraftSchema).optional().describe('Batch of 1 to 8 topics to create'),
        title: z.string().optional().describe('Topic title when creating a single topic'),
        parents: z.array(z.string()).optional().describe('Parent topic or Area ids'),
        subtopics: z.array(z.string()).optional().describe('Subtopic ids'),
        related: z.array(z.string()).optional().describe('Related topic ids'),
        prerequisites: z.array(z.string()).optional().describe('Prerequisite topic ids'),
        tags: z.array(z.string()).optional().describe('Short descriptive tags'),
        selfAssessed: z.boolean().optional().describe('True for physical or performative skills'),
        notes: z.string().optional().describe('Initial tutor notes'),
      },
    },
    args =>
      asToolResult(() => {
        const created = learn.createTopics(toNewTopicDrafts(args))
        return created.length === 1 ? { topics: created, topic: created[0] } : { topics: created }
      }),
  )

  server.registerTool(
    'edge_create',
    {
      title: 'Create a link between topics',
      description:
        'Create a subtopic (sourceId is parent topic, targetId is subtopic; cycle-checked), prerequisite (sourceId has targetId as a prerequisite; cycle-checked), or related link between two topics.',
      inputSchema: {
        sourceId: z.string().describe('Source topic id (parent topic for subtopic; dependent topic for prerequisite)'),
        targetId: z.string().describe('Target topic id (subtopic for subtopic; prerequisite topic for prerequisite)'),
        kind: z.enum(EDGE_KINDS).describe('Link kind: subtopic, related, or prerequisite'),
      },
    },
    args => asToolResult(() => ({ topic: learn.createEdge(args.sourceId, args.targetId, args.kind) })),
  )

  server.registerTool(
    'edge_delete',
    {
      title: 'Delete a link between topics',
      description: 'Remove an existing subtopic, related or prerequisite link between two topics.',
      inputSchema: {
        sourceId: z.string().describe('Source topic id'),
        targetId: z.string().describe('Target topic id'),
        kind: z.enum(EDGE_KINDS).describe('Link kind: subtopic, related, or prerequisite'),
      },
    },
    args => asToolResult(() => learn.deleteEdge(args.sourceId, args.targetId, args.kind)),
  )

  server.registerTool(
    'objective_set',
    {
      title: 'Set leaf topic objectives',
      description: 'Initialize or update the 3 to 8 objectives (each with a concise label and single-line passBar) for a leaf topic.',
      inputSchema: {
        topicId: z.string().optional().describe('Leaf topic id; defaults to the active topic in a topic chat'),
        objectives: z.array(objectiveDraftSchema).describe('Between 3 and 8 objectives for the leaf topic'),
      },
    },
    args => asToolResult(() => learn.setObjectives(resolveScopeTopicId(scope, args.topicId), args.objectives)),
  )

  server.registerTool(
    'objective_update',
    {
      title: 'Update an objective state with evidence',
      description:
        "Update one objective's state (untested | limited | proficient). Raising a state requires an exact quote from the user's message in the current turn and advances at most one step per turn unless quickCheck=true (which is only accepted in a topic chat for objectives of a topic transitively reachable from the chat's topic through prerequisite links).",
      inputSchema: {
        objectiveId: z.number().int().describe('Objective id from topic_get or objective_set'),
        state: z.enum(LEARN_OBJECTIVE_STATES as unknown as [LearnObjectiveState, ...LearnObjectiveState[]]),
        quote: z.string().describe("Exact substring quote from the user's message in the current turn"),
        rationale: z.string().describe('Brief explanation of why the response meets or misses the passBar'),
        quickCheck: z
          .boolean()
          .optional()
          .describe('True during a prerequisite quick check so known objectives can jump straight to proficient'),
      },
    },
    args =>
      asToolResult(() =>
        learn.updateObjective(scope, {
          objectiveId: args.objectiveId,
          state: args.state,
          quote: args.quote,
          rationale: args.rationale,
          ...(args.quickCheck !== undefined ? { quickCheck: args.quickCheck } : {}),
        }),
      ),
  )

  server.registerTool(
    'topic_note_update',
    {
      title: 'Update tutor notes for a topic',
      description: `Replace the topic's short tutor notes (max ${LEARN_TOPIC_NOTE_LIMIT} characters) with misconceptions, quick check checkpoints and next steps.`,
      inputSchema: {
        topicId: z.string().optional().describe('Topic id; defaults to the active topic in a topic chat'),
        notes: z.string().describe(`Updated tutor notes (up to ${LEARN_TOPIC_NOTE_LIMIT} characters)`),
      },
    },
    args => asToolResult(() => ({ topic: learn.updateTopicNotes(resolveScopeTopicId(scope, args.topicId), args.notes) })),
  )

  return server
}
