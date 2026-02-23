# Multi-Agent Collaboration System – MVP Design

## 1. Goals and Scope

- Support small multi‑agent conversations (3–4 agents + user) with:
  - Clear roles and module ownership.
  - A moderator that keeps order and summarizes.
- Be domain‑agnostic: same core works for software design meetings or film critic panels, with different agent configs and RAG sources.

Out of scope for MVP:

- Dynamic agent creation.
- Fancy UI (3D, TTS).
- Long‑term cross‑session memory.

---

## 2. Core Concepts

### 2.1 Agent

Logical persona wrapping an LLM + context.

Fields:

- `id: string`
- `name: string` (e.g., "Architect", "API Owner", "Film Critic A")
- `role: enum` = `moderator | participant | user`
- `system_prompt: string`
- `personality: { talkativeness, risk_aversion, focus_area_tags[] }`
- `context_sources: { type, params }[]` (e.g., module docs, code, film notes)
- `tools: ToolDescriptor[]` (optional for later)

Each participant agent is a single‑agent system with its own prompt and optional memory.

---

## 3. Message Schema (MVP)

Basic, domain‑agnostic schema.

```ts
type AgentRole = 'user' | 'moderator' | 'participant';

type ConversationPhase =
  | 'user_turn'
  | 'agent_response'
  | 'moderator_summary'
  | 'internal_debate';

type MessageVisibility = 'user_visible' | 'internal_only';

interface Message {
  id: string;
  conversation_id: string;
  turn_id: number;
  timestamp: string;

  author_agent_id: string;
  author_role: AgentRole;

  phase: ConversationPhase;
  visibility: MessageVisibility;

  in_reply_to_message_id?: string;

  content: string;

  tags?: string[];
  priority?: number;
  confidence?: number;

  moderator_notes?: string;
}
```

Key points:

- `phase` shows which stage created the message.
- `visibility` supports internal‑only vs user‑visible messages.
- `in_reply_to_message_id` enables threads / reply relationships.

---

## 4. Turn Protocol

One turn = user input plus one "wave" of agent activity mediated by the moderator.

Per turn:

1. User sends message (`phase = user_turn`).
2. Moderator selects which agents should respond.
3. Selected agents generate responses in parallel (`phase = agent_response`).
4. Moderator may trigger an internal mini‑debate, then collates and summarizes.
5. Moderator sends summary (and selected agent messages) to the user (`phase = moderator_summary`).
6. Control returns to user.

This follows the supervisor/orchestrator pattern for agent systems.

---

## 5. Moderator State Machine (MVP)

### 5.1 States

```text
IDLE
  ↓ (new conversation)
AWAIT_USER_INPUT
  ↓ (user message received)
SELECT_AGENTS
  ↓
COLLECT_AGENT_RESPONSES
  ↓
OPTIONAL_INTERNAL_DEBATE
  ↓
MODERATOR_SUMMARIZE
  ↓
PRESENT_TO_USER
  ↘
   AWAIT_USER_INPUT (next turn) or END_CONVERSATION
```

### 5.2 State Responsibilities

**AWAIT_USER_INPUT**

- Input: user message.
- Actions:
  - Persist message (`phase = user_turn`).
  - Increment `turn_id`.
- Next: `SELECT_AGENTS`.

**SELECT_AGENTS**

- Inputs:
  - Last user message, history, agent metadata.
- MVP logic:
  - Always include moderator.
  - Include all participants, or a filtered subset by focus tags.
- Output: `selected_agent_ids[]`.
- Next: `COLLECT_AGENT_RESPONSES`.

**COLLECT_AGENT_RESPONSES**

- Actions:
  - Call each selected participant agent's LLM with:
    - Recent conversation window.
    - Its RAG/module context.
  - Each returns content plus optional `priority`/`tags`.
- Emit `Message` per response with:
  - `phase = agent_response`.
  - `visibility = internal_only`.
- Next:
  - Straight to `MODERATOR_SUMMARIZE`, or
  - `OPTIONAL_INTERNAL_DEBATE` if a simple rule says "we need debate".

**OPTIONAL_INTERNAL_DEBATE** (MVP: very simple or skipped)

- Optional extra round when there is clear disagreement.
- Moderator prompts a subset of agents for brief rebuttals.
- Messages: `phase = internal_debate`, `visibility = internal_only`.
- Next: `MODERATOR_SUMMARIZE`.

**MODERATOR_SUMMARIZE**

- Moderator sees:
  - User message.
  - All agent responses for this turn.
  - Any internal debate messages.
- Produces:
  - Short user‑visible summary (`phase = moderator_summary`, `visibility = user_visible`).
  - Optional selection of individual agent replies to surface.
- Next: `PRESENT_TO_USER`.

**PRESENT_TO_USER**

- System sends summary + selected messages to UI.
- Next:
  - `END_CONVERSATION` or
  - `AWAIT_USER_INPUT` for next turn.

The moderator is itself an agent, but the state machine and storage live in your orchestrator code.

---

## 6. Context and Compression

### 6.1 Canonical Log

- Store a full log of all `Message` objects.
- Use this for:
  - Replay.
  - Meeting notes.
  - Domain‑specific summaries.

### 6.2 Agent Context (MVP)

Each agent LLM call receives:

- Last K user‑visible messages.
- The agent's last M messages.
- Recent moderator summaries.

No per‑agent personalization yet; that's enough for small N and short sessions.

### 6.3 Future: Personalized Compression

Later, add a context compressor (moderator or helper) that:

- Filters conversation by tags/module relevance.
- Summarizes changes since each agent's last turn.

This is standard context‑engineering for multi‑agent systems.

---

## 7. Domain Abstraction

Core engine is domain‑agnostic.

Domain‑specific elements:

- Agent configs (system prompts, personalities, focus tags).
- RAG sources (code/docs vs film data).

Examples:

- Software design:
  - Agents: Architect, API Owner, Infra/SRE, QA/Risk, Moderator, User.
  - Context: code, ADRs, design docs.

- Film critics:
  - Agents: visual critic, writing critic, acting critic, Moderator, User.
  - Context: plot summaries, reviews, cast/crew info.

Same schema and state machine, different config and data.

---

## 8. MVP UI Implications

MVP UI can be a linear chat:

- Each message shows:
  - Speaker name/avatar.
  - Phase badge (`User`, `Panel`, `Summary`, `Debate`).
- For each user turn:
  - Show moderator summary first.
  - Show surfaced agent messages grouped under it.

Keep `in_reply_to_message_id` for future threads or "parallel lanes" views.

---

## 9. Future Enhancements (Designed For, Not Implemented)

- Richer internal debate mode (trigger rules, more rounds).
- Per‑agent personalized context compression.
- Multiple models:
  - Stronger model for moderator, cheaper for specialists.
- Side conversations:
  - Use `in_reply_to_message_id` + `visibility` for subthreads.
- More expressive state machines for specific workflows (requirements, code review).
