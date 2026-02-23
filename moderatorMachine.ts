import { AgentConfig } from './agent';
import { Message } from './message';
import { Conversation } from './conversation';
import { callLLM, DEFAULT_MODEL, LLMMessage } from './llmClient';

type ModeratorStateName =
  | 'AWAIT_USER_INPUT'
  | 'SELECT_AGENTS'
  | 'COLLECT_AGENT_RESPONSES'
  | 'OPTIONAL_INTERNAL_DEBATE'
  | 'MODERATOR_SUMMARIZE'
  | 'PRESENT_TO_USER';

interface ModeratorContext {
  conversation: Conversation;
  agents: AgentConfig[];
  currentTurnId: number;
  selectedAgentIds: string[];
}

export class ModeratorMachine {
  private state: ModeratorStateName = 'AWAIT_USER_INPUT';
  private ctx: ModeratorContext;

  constructor(ctx: ModeratorContext) {
    this.ctx = ctx;
  }

  // entrypoint for a new user message
  handleUserMessage(userMessage: Omit<Message, 'phase' | 'visibility' | 'id' | 'turnId'>): void {
    if (this.state !== 'AWAIT_USER_INPUT') {
      throw new Error(`Cannot accept user message in state: ${this.state}`);
    }

    const turnId = this.ctx.currentTurnId + 1;
    const fullMsg: Message = {
      ...userMessage,
      id: crypto.randomUUID(),
      turnId,
      phase: 'user_turn',
      visibility: 'user_visible',
      timestamp: new Date().toISOString(),
    };

    this.ctx.conversation.messages.push(fullMsg);
    this.ctx.currentTurnId = turnId;

    this.state = 'SELECT_AGENTS';
  }

  /** Returns true when the machine has returned to AWAIT_USER_INPUT (i.e. the turn is done). */
  isIdle(): boolean {
    return this.state === 'AWAIT_USER_INPUT';
  }

  async tick(): Promise<void> {
    switch (this.state) {
      case 'SELECT_AGENTS':
        this.selectAgents();
        break;
      case 'COLLECT_AGENT_RESPONSES':
        await this.collectAgentResponses();
        break;
      case 'OPTIONAL_INTERNAL_DEBATE':
        await this.maybeRunDebate();
        break;
      case 'MODERATOR_SUMMARIZE':
        await this.summarizeForUser();
        break;
      case 'PRESENT_TO_USER':
        // in a real system you'd push updates to the client here
        this.state = 'AWAIT_USER_INPUT';
        break;
      case 'AWAIT_USER_INPUT':
      default:
        break;
    }
  }

  /**
   * Convenience helper: run all remaining ticks for the current turn.
   * Returns both user-visible and internal messages produced this turn.
   */
  async runTurn(): Promise<{ visible: Message[]; internal: Message[] }> {
    const turnId = this.ctx.currentTurnId;
    while (!this.isIdle()) {
      await this.tick();
    }
    const turnMessages = this.ctx.conversation.messages.filter(m => m.turnId === turnId);
    return {
      visible: turnMessages.filter(m => m.visibility === 'user_visible'),
      internal: turnMessages.filter(m => m.visibility === 'internal_only'),
    };
  }

  private selectAgents() {
    // MVP: all participants
    const participants = this.ctx.agents.filter(a => a.role === 'participant');
    this.ctx.selectedAgentIds = participants.map(a => a.id);
    this.state = 'COLLECT_AGENT_RESPONSES';
  }

  private async collectAgentResponses() {
    const lastTurnId = this.ctx.currentTurnId;
    const userMessage = this.ctx.conversation.messages.find(
      m => m.turnId === lastTurnId && m.phase === 'user_turn',
    );
    if (!userMessage) {
      console.error('[ModeratorMachine] No user message found for turn', lastTurnId);
      this.state = 'AWAIT_USER_INPUT';
      return;
    }

    const responses: Message[] = await Promise.all(
      this.ctx.selectedAgentIds.map(async agentId => {
      const agent = this.ctx.agents.find(a => a.id === agentId)!;
      const content = await callLLMForAgent(agent, this.ctx.conversation, userMessage);
        return {
          id: crypto.randomUUID(),
          conversationId: this.ctx.conversation.id,
          turnId: lastTurnId,
          timestamp: new Date().toISOString(),
          authorAgentId: agent.id,
          authorRole: agent.role,
          phase: 'agent_response' as const,
          visibility: 'internal_only' as const,
          content,
        };
      }),
    );

    this.ctx.conversation.messages.push(...responses);
    // MVP: skip debate
    this.state = 'MODERATOR_SUMMARIZE';
  }

  private async maybeRunDebate() {
    // MVP: not implemented, just skip
    this.state = 'MODERATOR_SUMMARIZE';
  }

  private async summarizeForUser() {
    const lastTurnId = this.ctx.currentTurnId;
    const moderator = this.ctx.agents.find(a => a.role === 'moderator');
    if (!moderator) {
      // fallback: no moderator agent defined
      this.state = 'PRESENT_TO_USER';
      return;
    }

    const turnMessages = this.ctx.conversation.messages.filter(
      m => m.turnId === lastTurnId,
    );

    const summaryContent = await callLLMForModerator(
      moderator,
      this.ctx.conversation,
      turnMessages,
      this.ctx.agents,
    );

    const summaryMessage: Message = {
      id: crypto.randomUUID(),
      conversationId: this.ctx.conversation.id,
      turnId: lastTurnId,
      timestamp: new Date().toISOString(),
      authorAgentId: moderator.id,
      authorRole: moderator.role,
      phase: 'moderator_summary',
      visibility: 'user_visible',
      content: summaryContent,
    };

    this.ctx.conversation.messages.push(summaryMessage);
    this.state = 'PRESENT_TO_USER';
  }
}

// ---------------------------------------------------------------------------
// LLM call helpers
// ---------------------------------------------------------------------------

/**
 * Build a prompt for a participant agent and call the LLM.
 */
async function callLLMForAgent(
  agent: AgentConfig,
  conversation: Conversation,
  userMessage: Message,
): Promise<string> {
  // Build a window of recent user-visible messages as context
  const recentMessages = conversation.messages
    .filter(m => m.visibility === 'user_visible')
    .slice(-10); // last 10 visible messages for context

  const chatMessages: LLMMessage[] = [
    { role: 'system', content: agent.systemPrompt },
    ...recentMessages.map(m => ({
      role: (m.authorRole === 'user' ? 'user' : 'assistant') as LLMMessage['role'],
      content: `[${m.authorRole}] ${m.content}`,
    })),
    // If the user message isn't already included above, add it explicitly
    ...(recentMessages.find(m => m.id === userMessage.id)
      ? []
      : [{ role: 'user' as const, content: userMessage.content }]),
  ];

  console.log(`  → Calling LLM for agent: ${agent.name}`);
  return callLLM(chatMessages, agent.modelId ?? DEFAULT_MODEL, agent.modelParams);
}

/**
 * Build a prompt for the moderator to summarize all agent responses.
 */
async function callLLMForModerator(
  moderator: AgentConfig,
  _conversation: Conversation,
  turnMessages: Message[],
  agents: AgentConfig[],
): Promise<string> {
  const userMsg = turnMessages.find(m => m.phase === 'user_turn');
  const agentResponses = turnMessages.filter(m => m.phase === 'agent_response');

  const agentSummaryText = agentResponses
    .map(m => {
      const name = agents.find(a => a.id === m.authorAgentId)?.name ?? m.authorAgentId;
      return `--- ${name} ---\n${m.content}`;
    })
    .join('\n\n');

  const chatMessages: LLMMessage[] = [
    { role: 'system', content: moderator.systemPrompt },
    {
      role: 'user',
      content: [
        `The user asked: "${userMsg?.content ?? '(unknown)'}"`,
        '',
        'Each panel member has responded below. Summarize for the user using this structure:',
        '1. For each agent, briefly state their position in 1-2 sentences, attributed to them by name.',
        '2. Note where they agree or disagree.',
        '3. Provide your moderated synthesis or recommendation.',
        '',
        'Panel responses:',
        '',
        agentSummaryText,
      ].join('\n'),
    },
  ];

  console.log(`  → Calling LLM for moderator: ${moderator.name}`);
  return callLLM(chatMessages, moderator.modelId ?? DEFAULT_MODEL, moderator.modelParams);
}
