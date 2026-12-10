import type { ConversationPage, Message, ModelChoice, OrchestratorTurn } from '../contracts/api.js'
import type { MessageAttachment } from '../contracts/attachments.js'
import { userMessage } from './store.js'
import type { ConversationStore, OrchestratorState } from './store.js'

export class Orchestrator {
  constructor(
    private readonly store: ConversationStore,
    private readonly importImage: (
      input: { path: string; name?: string },
      attach: (file: MessageAttachment) => void,
    ) => Promise<MessageAttachment>,
  ) {}

  async attachImage(path: string, name?: string) {
    const turn = this.store.runningTurn()
    if (!turn) throw new Error('No orchestrator turn is in progress')
    const file = await this.importImage({ path, name }, attachment => this.store.attachImage(turn.id, attachment))
    return { id: file.id, name: file.name, mediaType: file.type, size: file.size, url: '/api/uploads/' + file.id }
  }

  state(): OrchestratorState {
    return this.store.orchestrator()
  }

  conversation(): Message[] {
    return this.store.conversation()
  }

  conversationPage(options?: { limit?: number; before?: string }): ConversationPage {
    return this.store.conversationPage(options)
  }

  receiveUserMessage(text: string, id: string, attachments: MessageAttachment[] = []): { source: string; received: boolean } {
    const item = userMessage(text, id, attachments)
    return { source: item.source, received: this.store.receive(item) }
  }

  configure(choice: ModelChoice): OrchestratorState {
    return this.store.configure(choice)
  }

  retryTurn(turnId: number, choice?: ModelChoice): OrchestratorTurn {
    return this.store.retryTurn(turnId, choice)
  }
}
