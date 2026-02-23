import { AgentRole } from './agent';

export type ConversationPhase =
  | 'user_turn'
  | 'agent_response'
  | 'moderator_summary'
  | 'internal_debate';

export type MessageVisibility = 'user_visible' | 'internal_only';

export interface Message {
  id: string;
  conversationId: string;
  turnId: number;
  timestamp: string;

  authorAgentId: string;
  authorRole: AgentRole;

  phase: ConversationPhase;
  visibility: MessageVisibility;

  inReplyToMessageId?: string;

  content: string;

  tags?: string[];
  priority?: number;
  confidence?: number;

  moderatorNotes?: string;
}
