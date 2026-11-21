import type { Message, ModelChoice, OrchestratorTurn } from '../contracts/api.js'
import type { MessageAttachment } from '../contracts/attachments.js'
import { userMessage } from './store.js'
import type { ConversationStore, OrchestratorState } from './store.js'

export class Orchestrator {
  constructor(private readonly store: ConversationStore) {}

  state(): OrchestratorState {
    return this.store.orchestrator()
  }

  conversation(): Message[] {
    return this.store.conversation()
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

  runningTurn(): OrchestratorTurn | null {
    return this.store.runningTurn()
  }

  recordToolTraffic(turnId: number, chars: number): void {
    this.store.recordToolTraffic(turnId, chars)
  }
}
