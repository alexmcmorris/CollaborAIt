export type AgentRole = 'user' | 'moderator' | 'participant';

export interface Personality {
  talkativeness: number;      // 0–1
  riskAversion: number;       // 0–1
  focusAreaTags: string[];    // e.g. ['api', 'perf']
}

export interface ContextSource {
  type: 'static' | 'rag' | 'api';
  params: Record<string, unknown>;
}

import { ModelParams } from './types';

export interface AgentConfig {
  id: string;
  name: string;
  role: AgentRole;
  systemPrompt: string;
  personality: Personality;
  contextSources: ContextSource[];
  // For later: tools, model selection, etc.
  modelId?: string;
  modelParams?: ModelParams;
}
