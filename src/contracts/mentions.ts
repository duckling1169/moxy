export const MENTION_KINDS = ['task', 'repo', 'engine', 'skill'] as const

export type MentionKind = (typeof MENTION_KINDS)[number]

export type MentionRef = { kind: MentionKind; id: string }

export type Mention = MentionRef & { label: string }

type MessageSkill = { name: string; path: string }

type MenuSkill = { name: string; description: string }

export type ComposerMenu = { skills: MenuSkill[]; mentions: Mention[] }

export type MessageReferences = { skills: MessageSkill[]; mentions: Mention[] }
