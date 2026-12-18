import { afterEach, describe, expect, it, vi } from 'vitest';

import { createWebSearchTool, resolveWebSearchConfig } from './web-search';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function run(tool: ReturnType<typeof createWebSearchTool>, query: string) {
  return tool.execute!({ query }, { toolCallId: 'call-1', messages: [] });
}

describe('resolveWebSearchConfig', () => {
  it('prefers Keenable when its key is set', () => {
    expect(resolveWebSearchConfig({ keenableApiKey: 'k', tavilyApiKey: 't' })).toEqual({
      provider: 'keenable',
      apiKey: 'k',
    });
  });

  it('keeps Tavily when only TAVILY_API_KEY is set', () => {
    expect(resolveWebSearchConfig({ tavilyApiKey: 't' })).toEqual({ provider: 'tavily', apiKey: 't' });
  });

  it('disables the tool when no key is set', () => {
    expect(resolveWebSearchConfig({})).toBeUndefined();
  });
});

describe('createWebSearchTool', () => {
  it('calls Keenable with the key header and maps snippets', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: unknown, init: RequestInit) => {
      calls.push({ url: String(url), init });
      return Response.json({ results: [{ title: 'T', url: 'https://example.com', snippet: 'S' }] });
    });

    const result = await run(createWebSearchTool({ provider: 'keenable', apiKey: 'k-key' }), 'q');

    expect(calls[0]?.url).toBe('https://api.keenable.ai/v1/search');
    expect((calls[0]?.init.headers as Record<string, string>)['X-API-Key']).toBe('k-key');
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({ query: 'q', max_results: 5 });
    expect(result).toEqual({ results: [{ title: 'T', url: 'https://example.com', snippet: 'S' }] });
  });

  it('still calls Tavily when configured', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: unknown) => {
      urls.push(String(url));
      return Response.json({ answer: 'A', results: [{ title: 'T', url: 'https://example.com', content: 'C' }] });
    });

    const result = await run(createWebSearchTool({ provider: 'tavily', apiKey: 't-key' }), 'q');

    expect(urls).toEqual(['https://api.tavily.com/search']);
    expect(result).toEqual({ answer: 'A', results: [{ title: 'T', url: 'https://example.com', snippet: 'C' }] });
  });

  it('reports HTTP errors instead of throwing', async () => {
    vi.stubGlobal('fetch', async () => new Response('nope', { status: 401 }));

    const result = await run(createWebSearchTool({ provider: 'keenable', apiKey: 'bad' }), 'q');

    expect(result).toEqual({ error: 'Web search failed (HTTP 401).' });
  });
});
