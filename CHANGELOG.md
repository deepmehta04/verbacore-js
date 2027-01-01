# Changelog

## Unreleased

- No changes yet.

## 0.1.0 - TBD (release date set when release is approved)

- Initial public SDK package scaffold for `@verbacore/sdk` (ESM, TypeScript declarations, zero runtime dependencies).
- `VerbaCore` client with configuration validation only (`apiKey`, optional `baseUrl`, `timeoutMs`, injected `fetch`); no network requests in constructor.
- Native `fetch` JSON transport for frozen VerbaCore API endpoints: `POST /api/v1/summarize`, `POST /api/v1/translate`, `POST /api/v1/qa`.
- Public methods: `summarize()`, `translate()`, and `qa()` with frozen request/response TypeScript contracts.
- Request behavior: Bearer API key auth, JSON headers, per-request timeout override, caller `AbortSignal` cancellation, no automatic retries/idempotency keys.
- Typed errors: `VerbaCoreError`, `VerbaCoreAuthenticationError`, `VerbaCoreValidationError`, `VerbaCoreRateLimitError`, `VerbaCoreTimeoutError`, `VerbaCoreServiceUnavailableError`.
- Error metadata preserved where available: `statusCode`, `code`, `message`, `details`, `requestId`, `rateLimit`, `retryAfter`.
- Not included: CLI, MCP server, admin APIs, automatic retries/idempotency, streaming, browser credential storage helpers.
- Verification status: local/CI SDK checks and consumer tarball smoke passed; authenticated production smoke against a live VerbaCore deployment is not yet completed.
