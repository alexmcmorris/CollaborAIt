import { ModelParams } from './types';

// LM Studio runs a local OpenAI-compatible server.
// Default: http://localhost:1234/v1
// The API key value doesn't matter — LM Studio doesn't validate it.
const LM_STUDIO_BASE_URL = process.env.LM_STUDIO_URL ?? 'http://localhost:1234/v1';

// The model identifier must match the name shown in LM Studio's Local Server tab.
// Common DeepSeek examples:
//   'deepseek-r1-distill-qwen-7b'
//   'deepseek-coder-v2-lite-instruct'
// You can also override this via env var: LM_STUDIO_MODEL
export const DEFAULT_MODEL = process.env.LM_STUDIO_MODEL ?? 'deepseek-r1-distill-qwen-7b';

// We use a lightweight fetch-based client to avoid pulling in the OpenAI SDK
// (which pulls node-fetch / whatwg-url / punycode). LM Studio exposes an
// OpenAI-compatible HTTP API at the configured base URL.
const API_KEY = process.env.LM_STUDIO_API_KEY ?? 'lm-studio';

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface LLMRequestPayload {
  model: string;
  messages: LLMMessage[];
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
  stop?: string[];
}

type ResponseLike = {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  json(): Promise<Record<string, unknown>>;
};

type FetchLike = (input: string, init?: RequestInit) => Promise<ResponseLike>;

/**
 * Send a list of messages to the local LM Studio model and return the response text.
 */
export async function callLLM(
  messages: LLMMessage[],
  modelId: string = DEFAULT_MODEL,
  modelParams?: ModelParams,
): Promise<string> {
  // Read env defaults (optional)
  const envTemperature = process.env.LM_STUDIO_TEMPERATURE
    ? parseFloat(process.env.LM_STUDIO_TEMPERATURE)
    : undefined;
  const envMaxTokens = process.env.LM_STUDIO_MAX_TOKENS
    ? parseInt(process.env.LM_STUDIO_MAX_TOKENS, 10)
    : undefined;
  const envTopP = process.env.LM_STUDIO_TOP_P
    ? parseFloat(process.env.LM_STUDIO_TOP_P)
    : undefined;
  const envStream = process.env.LM_STUDIO_STREAM
    ? process.env.LM_STUDIO_STREAM === 'true'
    : undefined;

  const merged = {
    temperature: modelParams?.temperature ?? envTemperature ?? 0.7,
    // Default to a large token window to support long-context models (e.g. 40k)
    max_tokens: modelParams?.max_tokens ?? envMaxTokens ?? 40000,
    top_p: modelParams?.top_p ?? envTopP,
    stream: modelParams?.stream ?? envStream ?? false,
    stop: modelParams?.stop,
  };

  if (merged.stream) {
    throw new Error('Streaming responses are not yet supported by callLLM; set stream=false');
  }

  const payload: LLMRequestPayload = {
    model: modelId,
    messages,
    temperature: merged.temperature,
  };
  if (merged.max_tokens !== undefined) payload.max_tokens = merged.max_tokens;
  if (merged.top_p !== undefined) payload.top_p = merged.top_p;
  if (merged.stop !== undefined) payload.stop = merged.stop;

  // Call the LM Studio /chat/completions endpoint directly using fetch.
  const url = LM_STUDIO_BASE_URL.replace(/\/$/, '') + '/chat/completions';
  const globalFetch = (globalThis as unknown as { fetch?: FetchLike }).fetch;
  let fetchImpl: FetchLike | undefined = globalFetch;
  if (!fetchImpl) {
    try {
      const mod = await import('node-fetch');
      // node-fetch v3+ exports the fetch function as default
      fetchImpl = (mod && (mod.default ?? mod)) as unknown as FetchLike;
    } catch (err) {
      throw new Error('No fetch implementation available');
    }
  }

  const resp = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${API_KEY}`,
    },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const txt = await resp.text().catch(() => '<no body>');
    throw new Error(`LLM HTTP error ${resp.status}: ${txt}`);
  }

  const completion = await resp.json();

  // Safely extract the message content using runtime checks
  const content = extractContentFromCompletion(completion);
  if (!content) {
    throw new Error('LLM returned an empty response');
  }
  return stripThinking(content).trim();
}

function extractContentFromCompletion(completion: unknown): string | undefined {
  if (typeof completion !== 'object' || completion === null) return undefined;
  const top = completion as Record<string, unknown>;
  const choices = top.choices;
  if (!Array.isArray(choices) || choices.length === 0) return undefined;
  const first = choices[0];
  if (typeof first !== 'object' || first === null) return undefined;
  const message = (first as Record<string, unknown>).message;
  if (typeof message !== 'object' || message === null) return undefined;
  const content = (message as Record<string, unknown>).content;
  return typeof content === 'string' ? content : undefined;
}

/**
 * Remove <think>...</think> blocks produced by reasoning models (DeepSeek R1, o1, etc.).
 * Works whether or not the model is in "thinking" mode — if there's no <think> block, the
 * string is returned unchanged.
 */
export function stripThinking(text: string): string {
  // Remove everything from <think> to </think> (including the tags), across newlines
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}
