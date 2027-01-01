# @verbacore/sdk

Official TypeScript/JavaScript SDK for the [VerbaCore](https://verbacore.onrender.com) text intelligence API.

## Requirements

- Node.js >= 20 (CI-validated on Node 20.x and 22.x)
- A VerbaCore API key kept on a trusted server (never in browser/mobile/untrusted client code)

## Installation

```bash
npm install @verbacore/sdk
```

## Usage

```ts
import { VerbaCore } from '@verbacore/sdk';

const client = new VerbaCore({
  apiKey: process.env.VERBACORE_API_KEY!,
});

const summary = await client.summarize({
  text: 'VerbaCore provides text intelligence APIs for developers.',
  style: 'concise',
});

const translation = await client.translate({
  text: 'Hello, how are you?',
  sourceLanguage: 'en',
  targetLanguage: 'es',
});

const answer = await client.qa({
  context: 'VerbaCore was founded in 2026.',
  question: 'When was VerbaCore founded?',
});

console.log(summary.summary);
console.log(translation.translatedText);
console.log(answer.answer, answer.isAnswerable, answer.supportingQuotes);
```

## API

### `new VerbaCore(options)`

- `apiKey: string` (required)
- `baseUrl?: string` (default: `https://verbacore.onrender.com`)
- `timeoutMs?: number` (default: `70000`)
- `fetch?: typeof globalThis.fetch` (optional transport override for testing)

The constructor validates configuration only and makes no network requests.

### `client.summarize(input, options?)`

`POST /api/v1/summarize`

```ts
await client.summarize({
  text: string,
  maxLength?: number,
  style?: 'concise' | 'detailed' | 'bullet_points',
  language?: string,
});
```

Returns `SummarizeResponse` (`summary`, `originalLength`, `summaryLength`, `provider`, `model`).

### `client.translate(input, options?)`

`POST /api/v1/translate`

```ts
await client.translate({
  text: string,
  sourceLanguage?: string,
  targetLanguage: string,
});
```

Returns `TranslateResponse` (`translatedText`, `sourceLanguage`, `targetLanguage`, `provider`, `model`).

### `client.qa(input, options?)`

`POST /api/v1/qa`

```ts
await client.qa({
  context: string,
  question: string,
  maxAnswerLength?: number,
});
```

Returns `QaResponse` (`answer`, `isAnswerable`, `supportingQuotes`, `provider`, `model`).

### Request options

All resource methods accept:

```ts
{
  signal?: AbortSignal;
  timeoutMs?: number;
}
```

## Behavior

- Uses native `fetch` with zero runtime dependencies.
- Sends `Authorization: Bearer <apiKey>`, `Content-Type: application/json`, and `Accept: application/json`.
- Sends one HTTP request per method call (no automatic retries, no idempotency keys).
- Validates request path/body locally before sending; server-side validation remains authoritative.
- Supports per-request timeout overrides and caller `AbortSignal` cancellation.
- Distinguishes SDK timeouts (`VerbaCoreTimeoutError`) from caller cancellation (caller abort reason is rethrown).
- Preserves response metadata on typed errors: `statusCode`, `code`, `message`, `details`, `requestId`, `rateLimit`, `retryAfter`.
- Never exposes API keys in public properties, errors, or network error messages.

## Errors

The SDK throws typed `VerbaCoreError` subclasses where applicable:

- `VerbaCoreAuthenticationError` (401/403, `UNAUTHORIZED`/`FORBIDDEN`)
- `VerbaCoreValidationError` (400/413, validation/input-too-large)
- `VerbaCoreRateLimitError` (429, `RATE_LIMITED`/`AI_PROVIDER_RATE_LIMIT`)
- `VerbaCoreTimeoutError` (SDK timeout or `AI_PROVIDER_TIMEOUT`)
- `VerbaCoreServiceUnavailableError` (503/service/concurrency/provider-not-configured)
- `VerbaCoreError` (fallback, including provider 502 and unknown frozen-compatible cases)

## Server-side credential security warning

**Keep your VerbaCore API key on a trusted server.** Do not embed API keys in browser, mobile, or other untrusted client-side code. This SDK does not provide browser credential storage.

## Release verification status

- CI validates typecheck, lint, format, build, tests, package contents, consumer tarball install smoke, and production dependency audit on Node 20.x and 22.x.
- Authenticated production smoke (`scripts/production-smoke.mjs`) is available but **has not yet been completed** against a live VerbaCore deployment with real credentials. Do not claim production compatibility until that smoke passes.

## Not implemented / out of scope

- CLI
- MCP server
- Admin APIs
- Automatic retries / idempotency
- Streaming
- Browser credential storage helpers

## Development

```bash
npm ci
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
npm run pack:check
npm audit --omit=dev
```

## License

MIT
