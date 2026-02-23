/**
 * main.ts — Simple interactive test runner for the CollaborAIt multi-agent system.
 *
 * Usage:
 *   npm start
 *   or
 *   node scripts/start.js
 *
 * Prerequisites:
 *   1. LM Studio is running with Local Server enabled (default: http://localhost:1234)
 *   2. A DeepSeek model is loaded in LM Studio
 *   3. Set `LM_STUDIO_MODEL` env var to match the model name shown in LM Studio, e.g.:
 *        LM_STUDIO_MODEL="deepseek-r1-distill-qwen-7b" npm start
 */

import * as readline from 'readline';
import { AgentConfig } from './agent';
import { Conversation } from './conversation';
import { ModeratorMachine } from './moderatorMachine';
import { DEFAULT_MODEL } from './llmClient';

// ---------------------------------------------------------------------------
// Agent definitions — edit these to change the panel's personalities/domains
// ---------------------------------------------------------------------------
const agents: AgentConfig[] = [
  {
    id: 'moderator-1',
    name: 'Moderator',
    role: 'moderator',
    systemPrompt: [
      'You are a neutral moderator facilitating a panel discussion between multiple expert agents.',
      'When summarizing, you MUST:',
      '1. Briefly attribute each distinct viewpoint to the agent who expressed it, by name.',
      '2. Highlight where the agents agree and where they disagree.',
      '3. Offer a final synthesis or recommendation, making clear it is your moderated conclusion.',
      'Do not merge all views into a single anonymous voice. The user should be able to tell who said what.',
    ].join(' '),
    personality: { talkativeness: 0.5, riskAversion: 0.8, focusAreaTags: [] },
    contextSources: [],
    modelId: DEFAULT_MODEL,
    modelParams: { temperature: 0.3 },
  },
  {
    id: 'agent-architect',
    name: 'Architect',
    role: 'participant',
    systemPrompt: [
      'You are a senior software architect with deep expertise in system design,',
      'scalability, and long-term maintainability. You think in abstractions and tradeoffs.',
      'Give thoughtful, structured answers. Be direct and opinionated.',
    ].join(' '),
    personality: { talkativeness: 0.7, riskAversion: 0.6, focusAreaTags: ['architecture', 'design'] },
    contextSources: [],
    modelId: DEFAULT_MODEL,
    modelParams: { temperature: 0.7 },
  },
  {
    id: 'agent-pragmatist',
    name: 'Pragmatist',
    role: 'participant',
    systemPrompt: [
      'You are a pragmatic senior engineer who values shipping working software.',
      'You push back on over-engineering and prefer simple, proven solutions.',
      'Give practical, grounded answers. Call out unnecessary complexity.',
    ].join(' '),
    personality: { talkativeness: 0.8, riskAversion: 0.3, focusAreaTags: ['implementation', 'delivery'] },
    contextSources: [],
    modelId: DEFAULT_MODEL,
    modelParams: { temperature: 0.6 },
  },
];

// ---------------------------------------------------------------------------
// Conversation setup
// ---------------------------------------------------------------------------
const conversation: Conversation = {
  id: crypto.randomUUID(),
  createdAt: new Date().toISOString(),
  messages: [],
};

const machine = new ModeratorMachine({
  conversation,
  agents,
  currentTurnId: 0,
  selectedAgentIds: [],
});

// ---------------------------------------------------------------------------
// REPL loop
// ---------------------------------------------------------------------------
async function main() {
  // NOTE: Deprecation warnings will be shown to help surface upstream
  // library issues; do not suppress them here.
  // Pretty console header with fixed-width box
  const innerWidth = 50;
  const isDebug = process.env.DEBUG === 'true';
  const debugLabel = isDebug ? ' DEBUG ' : '';
  const top = (() => {
    const labelLen = debugLabel.length;
    const pad = Math.max(0, innerWidth - labelLen);
    const left = Math.floor(pad / 2);
    const right = pad - left;
    return `╔${'═'.repeat(left)}${debugLabel}${'═'.repeat(right)}╗`;
  })();
  const sep = `╠${'═'.repeat(innerWidth)}╣`;
  const bottom = `╚${'═'.repeat(innerWidth)}╝`;

  const center = (text: string) => {
    const pad = Math.max(0, innerWidth - text.length);
    const left = Math.floor(pad / 2);
    const right = pad - left;
    return `║${' '.repeat(left)}${text}${' '.repeat(right)}║`;
  };

  const printKV = (left: string, right: string) => {
    const leftStr = `  ${left}`;
    const sep = ' ';
    const spaceAvailable = innerWidth - leftStr.length - sep.length;
    const rightTrim = right.length > spaceAvailable ? right.slice(0, spaceAvailable - 3) + '...' : right;
    return `║${leftStr}${sep}${rightTrim.padEnd(spaceAvailable)}║`;
  };

  const printAgent = (name: string, params: unknown) => {
    const nameField = `   - ${name}`;
    const sep = ' ';
    const paramsStr = JSON.stringify(params ?? {});
    const spaceForParams = innerWidth - nameField.length - sep.length;
    const paramsTrim = paramsStr.length > spaceForParams ? paramsStr.slice(0, spaceForParams - 3) + '...' : paramsStr;
    return `║${nameField}${sep}${paramsTrim.padEnd(spaceForParams)}║`;
  };

  console.log(top);
  const title = `CollaborAIt — Multi-Agent Panel${isDebug ? ' (DEBUG)' : ''}`;
  console.log(center(title));
  console.log(sep);
  console.log(printKV('Model :', DEFAULT_MODEL));
  const participantNames = agents.filter(a => a.role === 'participant').map(a => a.name).join(', ');
  console.log(printKV('Agents:', participantNames));
  console.log(printKV('Agent model params (per-agent overrides):', ''));
  for (const a of agents) {
    console.log(printAgent(a.name, a.modelParams ?? {}));
  }
  console.log(bottom);
  console.log('Type your message and press Enter. Ctrl+C to quit.\n');

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  const ask = () => {
    rl.question('You: ', async (input) => {
      const trimmed = input.trim();
      if (!trimmed) { ask(); return; }

      machine.handleUserMessage({
        conversationId: conversation.id,
        timestamp: new Date().toISOString(),
        authorAgentId: 'user',
        authorRole: 'user',
        content: trimmed,
      });

      console.log('\n[Processing...]\n');
      try {
        const { visible, internal } = await machine.runTurn();

        // Show internal agent responses first if DEBUG is on
        if (process.env.DEBUG === 'true' && internal.length > 0) {
          console.log('┌─ DEBUG: internal agent responses ─────────────────┐');
          for (const msg of internal) {
            const label = agents.find(a => a.id === msg.authorAgentId)?.name ?? msg.authorAgentId;
            console.log(`│\n│  ── ${label} (${msg.phase}) ──`);
            msg.content.split('\n').forEach((line: string) => console.log(`│  ${line}`));
          }
          console.log('└───────────────────────────────────────────────────┘\n');
        }

        for (const msg of visible) {
          if (msg.authorRole === 'user') continue; // don't echo back the user's own message
          const label = agents.find(a => a.id === msg.authorAgentId)?.name ?? msg.authorAgentId;
          console.log(`\n── ${label} (${msg.phase}) ──`);
          console.log(msg.content);
        }
      } catch (err) {
        console.error('\n[Error during turn]', err);
      }

      console.log();
      ask();
    });
  };

  ask();
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
