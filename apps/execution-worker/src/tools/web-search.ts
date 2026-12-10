import { jsonSchema, tool } from 'ai';

const KEENABLE_ENDPOINT = 'https://api.keenable.ai/v1/search';
const TAVILY_ENDPOINT = 'https://api.tavily.com/search';
const MAX_RESULTS = 5;

export type WebSearchProvider = 'keenable' | 'tavily';
export type WebSearchConfig = { provider: WebSearchProvider; apiKey: string };

type SearchHit = { title: string; url: string; snippet: string };
type KeenableResponse = { results?: { title: string; url: string; snippet?: string }[] };
type TavilyResponse = { answer?: string; results?: { title: string; url: string; content: string }[] };

// Keenable is the default provider; Tavily stays supported, so a worker that only
// has TAVILY_API_KEY set keeps searching through Tavily exactly as before.
export function resolveWebSearchConfig(keys: {
  keenableApiKey?: string;
  tavilyApiKey?: string;
}): WebSearchConfig | undefined {
  if (keys.keenableApiKey) return { provider: 'keenable', apiKey: keys.keenableApiKey };
  if (keys.tavilyApiKey) return { provider: 'tavily', apiKey: keys.tavilyApiKey };
  return undefined;
}

async function searchKeenable(query: string, apiKey: string) {
  const response = await fetch(KEENABLE_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify({ query, mode: 'realtime', max_results: MAX_RESULTS }),
  });
  if (!response.ok) return { error: `Web search failed (HTTP ${response.status}).` };

  const data = (await response.json()) as KeenableResponse;
  const results: SearchHit[] = (data.results ?? []).slice(0, MAX_RESULTS).map((result) => ({
    title: result.title,
    url: result.url,
    snippet: result.snippet ?? '',
  }));
  return { results };
}

async function searchTavily(query: string, apiKey: string) {
  const response = await fetch(TAVILY_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ query, search_depth: 'basic', max_results: MAX_RESULTS, include_answer: true }),
  });
  if (!response.ok) return { error: `Web search failed (HTTP ${response.status}).` };

  const data = (await response.json()) as TavilyResponse;
  const results: SearchHit[] = (data.results ?? []).slice(0, MAX_RESULTS).map((result) => ({
    title: result.title,
    url: result.url,
    snippet: result.content,
  }));
  return { answer: data.answer ?? '', results };
}

export function createWebSearchTool(config: WebSearchConfig) {
  return tool({
    description:
      'Search the web for current or external information. Use it when the answer needs up-to-date facts, recent events, or sources that were not provided. Returns the top result snippets with URLs.',
    inputSchema: jsonSchema<{ query: string }>({
      type: 'object',
      properties: {
        query: { type: 'string', description: 'The search query' },
      },
      required: ['query'],
      additionalProperties: false,
    }),
    execute: async ({ query }) => {
      try {
        return config.provider === 'keenable'
          ? await searchKeenable(query, config.apiKey)
          : await searchTavily(query, config.apiKey);
      } catch (error) {
        return { error: error instanceof Error ? error.message : 'Web search failed.' };
      }
    },
  });
}
