import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  DEFAULT_BASE_URL,
  DEFAULT_TIMEOUT_MS,
  VerbaCore,
  VerbaCoreAuthenticationError,
  VerbaCoreError,
  VerbaCoreRateLimitError,
  VerbaCoreServiceUnavailableError,
  VerbaCoreTimeoutError,
  VerbaCoreValidationError,
} from '../src/index.js';
import type {
  ApiErrorBody,
  ClientOptions,
  ErrorCode,
  QaRequest,
  QaResponse,
  RequestOptions,
  SummarizeRequest,
  SummarizeResponse,
  TranslateRequest,
  TranslateResponse,
} from '../src/index.js';

const VALID_KEY = 'vb_live_testkey123456789012345678901234';

describe('VerbaCore client configuration', () => {
  it('constructs with required config and defaults', () => {
    const client = new VerbaCore({ apiKey: VALID_KEY });
    expect(client).toBeInstanceOf(VerbaCore);
    expect(client.baseUrl).toBe(DEFAULT_BASE_URL);
    expect(client.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
  });

  it('accepts custom baseUrl, timeoutMs, and fetch', () => {
    const fetchImpl = (() => Promise.reject(new Error('unused'))) as unknown as typeof fetch;
    const client = new VerbaCore({
      apiKey: VALID_KEY,
      baseUrl: 'https://example.test/api/',
      timeoutMs: 1234,
      fetch: fetchImpl,
    });
    expect(client.baseUrl).toBe('https://example.test/api');
    expect(client.timeoutMs).toBe(1234);
  });

  it('rejects missing or empty API keys', () => {
    expect(() => new VerbaCore({} as ClientOptions)).toThrow(/apiKey/);
    expect(() => new VerbaCore({ apiKey: '' })).toThrow(/apiKey/);
    expect(() => new VerbaCore({ apiKey: '   ' })).toThrow(/apiKey/);
  });

  it('rejects invalid base URLs', () => {
    expect(() => new VerbaCore({ apiKey: VALID_KEY, baseUrl: 'not-a-url' })).toThrow(/baseUrl/);
    expect(() => new VerbaCore({ apiKey: VALID_KEY, baseUrl: 'ftp://example.com' })).toThrow(
      /baseUrl/,
    );
    expect(
      () => new VerbaCore({ apiKey: VALID_KEY, baseUrl: 'https://user:pass@example.com' }),
    ).toThrow(/baseUrl/);
    expect(() => new VerbaCore({ apiKey: VALID_KEY, baseUrl: 'https://example.com?x=1' })).toThrow(
      /baseUrl/,
    );
    expect(() => new VerbaCore({ apiKey: VALID_KEY, baseUrl: 'https://example.com#frag' })).toThrow(
      /baseUrl/,
    );
    expect(() => new VerbaCore({ apiKey: VALID_KEY, baseUrl: 123 as unknown as string })).toThrow(
      /baseUrl/,
    );
  });

  it('rejects invalid timeout values', () => {
    expect(() => new VerbaCore({ apiKey: VALID_KEY, timeoutMs: 0 })).toThrow(/timeoutMs/);
    expect(() => new VerbaCore({ apiKey: VALID_KEY, timeoutMs: -1 })).toThrow(/timeoutMs/);
    expect(() => new VerbaCore({ apiKey: VALID_KEY, timeoutMs: 1.5 })).toThrow(/timeoutMs/);
    expect(() => new VerbaCore({ apiKey: VALID_KEY, timeoutMs: Number.NaN })).toThrow(/timeoutMs/);
  });

  it('rejects missing fetch when no global fetch exists', () => {
    const original = globalThis.fetch;
    // @ts-expect-error - intentionally simulate missing global fetch
    globalThis.fetch = undefined;
    try {
      expect(() => new VerbaCore({ apiKey: VALID_KEY })).toThrow(/fetch/);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('does not expose the API key via public properties or enumeration', () => {
    const client = new VerbaCore({ apiKey: VALID_KEY });
    expect('apiKey' in client).toBe(false);
    expect(Object.keys(client)).not.toContain('apiKey');
    expect(Object.getOwnPropertyNames(client)).not.toContain('apiKey');
    expect(JSON.stringify(client)).not.toContain(VALID_KEY);
  });

  it('does not leak the API key in validation errors', () => {
    const secret = 'vb_live_super_secret_should_not_leak';
    try {
      new VerbaCore({ apiKey: secret, baseUrl: 'bad-url' });
      throw new Error('expected constructor to throw');
    } catch (err) {
      const e = err as Error;
      expect(e.message).not.toContain(secret);
      expect(String(e)).not.toContain(secret);
    }
  });
});

describe('typed error foundations', () => {
  it('maps documented API error codes to typed errors', () => {
    const base: ApiErrorBody = {
      error: { code: 'UNAUTHORIZED', message: 'bad key', requestId: 'req-1' },
    };
    const auth = VerbaCoreError.fromApiError(base, 401);
    expect(auth).toBeInstanceOf(VerbaCoreAuthenticationError);
    expect(auth.code).toBe('UNAUTHORIZED');
    expect(auth.requestId).toBe('req-1');
    expect(auth.statusCode).toBe(401);

    expect(
      VerbaCoreError.fromApiError({ error: { code: 'VALIDATION_ERROR', message: 'x' } }, 400),
    ).toBeInstanceOf(VerbaCoreValidationError);
    expect(
      VerbaCoreError.fromApiError({ error: { code: 'RATE_LIMITED', message: 'x' } }, 429),
    ).toBeInstanceOf(VerbaCoreRateLimitError);
    expect(
      VerbaCoreError.fromApiError({ error: { code: 'AI_PROVIDER_RATE_LIMIT', message: 'x' } }, 429),
    ).toBeInstanceOf(VerbaCoreRateLimitError);
    expect(
      VerbaCoreError.fromApiError({ error: { code: 'AI_PROVIDER_TIMEOUT', message: 'x' } }, 504),
    ).toBeInstanceOf(VerbaCoreTimeoutError);
    expect(
      VerbaCoreError.fromApiError({ error: { code: 'SERVICE_UNAVAILABLE', message: 'x' } }, 503),
    ).toBeInstanceOf(VerbaCoreServiceUnavailableError);
  });

  it('falls back to base error for unknown codes without inventing classes', () => {
    const err = VerbaCoreError.fromApiError(
      {
        error: {
          code: 'SOMETHING_NEW' as ErrorCode,
          message: 'future',
        },
      },
      599,
    );
    expect(err).toBeInstanceOf(VerbaCoreError);
    expect(err).not.toBeInstanceOf(VerbaCoreAuthenticationError);
    expect(err.code).toBeUndefined();
    expect(err.statusCode).toBe(599);
  });
});

describe('public contract types', () => {
  it('exports frozen request/response shapes', () => {
    expectTypeOf<SummarizeRequest>().toExtend<{ text: string }>();
    expectTypeOf<SummarizeResponse>().toExtend<{
      summary: string;
      originalLength: number;
      summaryLength: number;
      provider: string;
      model: string;
    }>();
    expectTypeOf<TranslateRequest>().toExtend<{ text: string; targetLanguage: string }>();
    expectTypeOf<TranslateResponse>().toExtend<{
      translatedText: string;
      sourceLanguage: string;
      targetLanguage: string;
      provider: string;
      model: string;
    }>();
    expectTypeOf<QaRequest>().toExtend<{ context: string; question: string }>();
    expectTypeOf<QaResponse>().toExtend<{
      answer: string;
      isAnswerable: boolean;
      supportingQuotes: string[];
      provider: string;
      model: string;
    }>();
    expectTypeOf<RequestOptions>().toExtend<{ signal?: AbortSignal; timeoutMs?: number }>();
    expectTypeOf<ErrorCode>().toExtend<string>();
  });
});
