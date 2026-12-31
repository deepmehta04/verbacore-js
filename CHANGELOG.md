# Changelog

## 0.1.0 - Unreleased

- Initial SDK scaffold (configuration, public contract types, typed error foundations).
- Core JSON HTTP transport using native `fetch` with zero runtime dependencies.
- Bearer authentication, configurable base URL, injected `fetch`, timeouts, cancellation, response metadata parsing, and frozen error-code/status mapping.
- Implemented public resource methods: `summarize()`, `translate()`, and `qa()` using the frozen VerbaCore contract.
- Not implemented yet: CLI, MCP, admin APIs, retries/idempotency, streaming.
