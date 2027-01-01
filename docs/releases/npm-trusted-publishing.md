# npm Trusted Publishing / Release Workflow Configuration

This document describes the required GitHub and npm configuration for `.github/workflows/release.yml`.

## Release workflow security model

- Workflow file: `.github/workflows/release.yml`
- Trigger: `workflow_dispatch` only (manual). The workflow refuses to run unless dispatched from `refs/heads/main`.
- Input: `tag` (required), must match `vX.Y.Z` and match `package.json` version.
- Validation job (`validate`): checks repository/tag/ref/SHA/version, runs all SDK checks, creates the release tarball, and uploads it as a workflow artifact. **No `id-token: write` permission.**
- Publish job (`publish`): runs only after `validate` succeeds (`needs: validate`), uses GitHub environment `npm-production`, downloads the validated tarball, re-verifies name/version/tag, then publishes that exact tarball with npm provenance. **Has `id-token: write` only in this job.**
- No `NPM_TOKEN` or long-lived npm credentials are used.

## npm Trusted Publisher configuration (exact)

Configure this in npm for package `@verbacore/sdk` (package settings -> Trusted Publisher / Publishing access, GitHub Actions):

- **Publisher:** GitHub Actions
- **Repository owner:** `deepmehta04`
- **Repository name:** `verbacore-js`
- **Workflow filename:** `release.yml`
- **Environment name:** `npm-production`

Notes:

- The workflow filename must match exactly: `release.yml` (the file in `.github/workflows/release.yml`).
- The environment name must match exactly: `npm-production`.
- npm trusted publishing requires npm CLI support in CI; the workflow upgrades npm to `11.6.1` before publish.
- Publish command uses `npm publish <validated-tarball> --provenance --access public`.

## GitHub environment approval configuration (exact)

Create a GitHub Actions environment in `deepmehta04/verbacore-js`:

- **Environment name:** `npm-production`
- **Required reviewers:** enable and add trusted maintainer reviewer(s) (at least the package owner/release maintainer). Require approval before publish job can use OIDC/environment.
- **Deployment branches/tags policy:** restrict to protected branches/tags as appropriate; the workflow itself also enforces dispatch from `main` and publishes only the requested validated `vX.Y.Z` tag tarball.
- **Secrets:** none required for npm publishing (OIDC trusted publishing). Do not add `NPM_TOKEN`.

Recommended:

- Require repository admin/maintainer review for environment approvals.
- Protect `main` and require PR/review/CI checks before merge.
- Create release tags only from approved commits on `main`.

## Pre-publish operator checklist

1. Confirm npm account owns/can publish `@verbacore` / `@verbacore/sdk`.
2. Run authenticated production smoke with approved credentials (`scripts/production-smoke.mjs`); do not claim production compatibility until it passes.
3. Finalize `CHANGELOG.md` release date and release notes.
4. Merge release prep commit to `main` and ensure CI is green.
5. Create and push approved tag `vX.Y.Z` from the verified commit.
6. Dispatch `Release` workflow from `main` with `tag=vX.Y.Z`.
7. Approve `npm-production` environment deployment when prompted.
8. Verify published package: `npm view @verbacore/sdk version` and clean install smoke.
