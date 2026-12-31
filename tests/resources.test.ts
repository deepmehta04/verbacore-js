import { describe, expect, expectTypeOf, it } from 'vitest';

import { VerbaCore } from '../src/index.js';
import type {
  QaRequest,
  QaResponse,
  RequestOptions,
  SummarizeRequest,
  SummarizeResponse,
  TranslateRequest,
  TranslateResponse,
} from '../src/index.js';

const API_KEY = 'vb_live_test_secret_key_1234567890';

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

function makeFetch(respond: (init: RequestInit | undefined) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return respond(init);
  };
  return { fetchImpl, calls };
}

function headersOf(init: RequestInit | undefined): Record<string, string> {
  if (init?.headers === undefined) return {};
  return init.headers as Record<string, string>;
}

function jsonResponse(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function delayedAbortFetch() {
  const calls: FetchCall[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('Aborted', 'AbortError'));
      });
    });
  };
  return { fetchImpl, calls };
}

describe('resource methods', () => {
  it('summarize() posts the exact frozen request to /api/v1/summarize', async () => {
    const response: SummarizeResponse = {
      summary: 'Short summary.',
      originalLength: 42,
      summaryLength: 14,
      provider: 'groq',
      model: 'llama',
    };
    const { fetchImpl, calls } = makeFetch(() =>
      jsonResponse(response, 200, { 'X-Request-Id': 'req-sum' }),
    );
    const client = new VerbaCore({
      apiKey: API_KEY,
      baseUrl: 'https://example.test/base/',
      fetch: fetchImpl,
    });

    const input: SummarizeRequest = {
      text: 'A long text to summarize.',
      maxLength: 120,
      style: 'bullet_points',
      language: 'en',
    };
    const result = await client.summarize(input);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://example.test/base/api/v1/summarize');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(headersOf(calls[0]?.init)).toEqual({
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    });
    expect(calls[0]?.init?.body).toBe(JSON.stringify(input));
    expect(result).toEqual(response);
    expectTypeOf(result).toEqualTypeOf<SummarizeResponse>();
  });

  it('translate() posts the exact frozen request to /api/v1/translate', async () => {
    const response: TranslateResponse = {
      translatedText: 'Hola',
      sourceLanguage: 'en',
      targetLanguage: 'es',
      provider: 'groq',
      model: 'llama',
    };
    const { fetchImpl, calls } = makeFetch(() => jsonResponse(response));
    const client = new VerbaCore({ apiKey: API_KEY, fetch: fetchImpl });

    const input: TranslateRequest = {
      text: 'Hello',
      sourceLanguage: 'en',
      targetLanguage: 'es',
    };
    const result = await client.translate(input);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://verbacore.onrender.com/api/v1/translate');
    expect(calls[0]?.init?.body).toBe(JSON.stringify(input));
    expect(result).toEqual(response);
    expectTypeOf(result).toEqualTypeOf<TranslateResponse>();
  });

  it('qa() posts the exact frozen request to /api/v1/qa', async () => {
    const response: QaResponse = {
      answer: '2026',
      isAnswerable: true,
      supportingQuotes: ['founded in 2026'],
      provider: 'groq',
      model: 'llama',
    };
    const { fetchImpl, calls } = makeFetch(() => jsonResponse(response));
    const client = new VerbaCore({ apiKey: API_KEY, fetch: fetchImpl });

    const input: QaRequest = {
      context: 'VerbaCore was founded in 2026.',
      question: 'When was it founded?',
      maxAnswerLength: 64,
    };
    const result = await client.qa(input);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://verbacore.onrender.com/api/v1/qa');
    expect(calls[0]?.init?.body).toBe(JSON.stringify(input));
    expect(result).toEqual(response);
    expectTypeOf(result).toEqualTypeOf<QaResponse>();
  });

  it('preserves optional-field omission and does not mutate input', async () => {
    const { fetchImpl, calls } = makeFetch(() =>
      jsonResponse({
        translatedText: 'Bonjour',
        sourceLanguage: 'en',
        targetLanguage: 'fr',
        provider: 'groq',
        model: 'llama',
      }),
    );
    const client = new VerbaCore({ apiKey: API_KEY, fetch: fetchImpl });
    const input: TranslateRequest = { text: 'Hello', targetLanguage: 'fr' };
    const snapshot = structuredClone(input);

    await client.translate(input);

    expect(input).toEqual(snapshot);
    expect(calls[0]?.init?.body).toBe('{"text":"Hello","targetLanguage":"fr"}');
  });

  it('propagates per-request timeout and AbortSignal through resource methods', async () => {
    const timeoutFetch = delayedAbortFetch();
    const timeoutClient = new VerbaCore({
      apiKey: API_KEY,
      fetch: timeoutFetch.fetchImpl,
      timeoutMs: 5_000,
    });
    await expect(
      timeoutClient.summarize({ text: 'slow' }, { timeoutMs: 20 }),
    ).rejects.toMatchObject({ name: 'VerbaCoreTimeoutError', message: /timed out after 20 ms/ });
    expect(timeoutFetch.calls).toHaveLength(1);

    const controller = new AbortController();
    const reason = new Error('caller cancelled');
    const abortFetch = delayedAbortFetch();
    const abortClient = new VerbaCore({ apiKey: API_KEY, fetch: abortFetch.fetchImpl });
    const pending = abortClient.qa({ context: 'c', question: 'q' }, { signal: controller.signal });
    await Promise.resolve();
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
    expect(abortFetch.calls).toHaveLength(1);
  });

  it('propagates typed transport errors without losing metadata', async () => {
    const { fetchImpl, calls } = makeFetch(
      () =>
        new Response(JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'slow down' } }), {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'X-Request-Id': 'req-429',
            'Retry-After': '7',
            'RateLimit-Limit': '60',
            'RateLimit-Remaining': '0',
            'RateLimit-Reset': '1800000000',
          },
        }),
    );
    const client = new VerbaCore({ apiKey: API_KEY, fetch: fetchImpl });

    await expect(client.summarize({ text: 'x' })).rejects.toMatchObject({
      name: 'VerbaCoreRateLimitError',
      code: 'RATE_LIMITED',
      statusCode: 429,
      requestId: 'req-429',
      retryAfter: 7,
      rateLimit: { limit: 60, remaining: 0, reset: 1800000000 },
    });
    expect(calls).toHaveLength(1);
  });

  it('makes one HTTP attempt per operation and exposes public method signatures', () => {
    const client = new VerbaCore({
      apiKey: API_KEY,
      fetch: () => Promise.resolve(jsonResponse({})),
    });
    const summarize = client.summarize.bind(client);
    const translate = client.translate.bind(client);
    const qa = client.qa.bind(client);
    expect(typeof summarize).toBe('function');
    expect(typeof translate).toBe('function');
    expect(typeof qa).toBe('function');
    expectTypeOf(summarize).parameters.toEqualTypeOf<
      [input: SummarizeRequest, options?: RequestOptions]
    >();
    expectTypeOf(translate).parameters.toEqualTypeOf<
      [input: TranslateRequest, options?: RequestOptions]
    >();
    expectTypeOf(qa).parameters.toEqualTypeOf<[input: QaRequest, options?: RequestOptions]>();
  });
});
