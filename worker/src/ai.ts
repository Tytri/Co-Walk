/** OpenAI-compatible LLM client. No photo or Base64 content is ever logged or stored. */

export const VOCAB = [
  'shaded', 'sunny', 'covered', 'air-conditioned', 'step-free',
  'scenic', 'quiet', 'waterfront', 'park', 'steep',
] as const;

export type LandscapeTag = (typeof VOCAB)[number];

export interface LlmClient {
  tags(photo?: string, text?: string): Promise<LandscapeTag[]>;
}

export interface AiEnv {
  LLM_BASE_URL?: string;
  LLM_MODEL?: string;
  LLM_API_KEY?: string;
  AI?: { run(model: string, input: unknown): Promise<unknown> };
}

function normalize(value: unknown): LandscapeTag[] {
  const raw = Array.isArray(value)
    ? value.map(String)
    : typeof value === 'string'
      ? VOCAB.filter((tag) => value.toLowerCase().includes(tag))
      : [];
  const unique = new Set<string>();
  for (const item of raw) {
    if ((VOCAB as readonly string[]).includes(item)) unique.add(item);
  }
  return [...unique] as LandscapeTag[];
}

function contentFrom(response: unknown): string {
  const choices = (response as { choices?: Array<{ message?: { content?: unknown } }> })?.choices;
  const content = choices?.[0]?.message?.content;
  if (Array.isArray(content)) {
    return content.map((part) => (part && typeof part === 'object' && 'text' in part ? String(part.text) : '')).join(' ');
  }
  return typeof content === 'string' ? content : '';
}

async function parseLlmContent(text: string): Promise<LandscapeTag[]> {
  try {
    return normalize(JSON.parse(text) as unknown);
  } catch {
    return normalize(text);
  }
}

export function openAiClient(env: AiEnv): LlmClient {
  return {
    async tags(photo, text) {
      if (!photo && !text) return [];
      const base = env.LLM_BASE_URL;
      const model = env.LLM_MODEL ?? '@cf/meta/llama-3.2-11b-vision-instruct';
      if (base && env.LLM_API_KEY) {
        try {
          const userContent = photo
            ? [
                ...(text ? [{ type: 'text', text }] : []),
                { type: 'image_url', image_url: { url: photo } },
              ]
            : text;
          const response = await fetch(`${base.replace(/\/$/, '')}/chat/completions`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${env.LLM_API_KEY}`,
            },
            body: JSON.stringify({
              model,
              temperature: 0,
              messages: [
                {
                  role: 'system',
                  content: `Return only a JSON array of tags from: ${VOCAB.join(', ')}. No other text.`,
                },
                { role: 'user', content: userContent },
              ],
            }),
            signal: AbortSignal.timeout(10_000),
          });
          if (!response.ok) throw new Error(`LLM HTTP ${response.status}`);
          return await parseLlmContent(contentFrom(await response.json()));
        } catch {
          // Fall through to the Workers AI binding when the OpenAI-compatible vision path fails.
        }
      }
      if (env.AI && (photo || text)) {
        try {
          const result = await env.AI.run(model, { image: photo, prompt: text ?? '' });
          return normalize(result);
        } catch {
          return [];
        }
      }
      return [];
    },
  };
}
