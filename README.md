<p align="center"><img src="https://raw.githubusercontent.com/open-orbit/orbit/main/docs/brand/orbit-logo.png" width="360" alt="Open ORBIT logo"></p>

# ORBIT TypeScript SDK

A Node.js SDK and CLI for Staging Exchange `0.1.0` and the composed-twin
`0.2.0-draft.1` contract. Its semantics are implemented independently of the
Python SDK. The validators resolve bundled schemas and local links offline.

```sh
npm ci --ignore-scripts
npm test
node dist/cli.js inspect fixtures/composed-twin/staging-site.json
npm pack
```

Construct `Document` from JSON text, use `resolve(collection, id)` for local
records, and `inspect()` for the profile-specific inspection view. `validate()`
returns structured diagnostics. Node.js 22 or newer is required. See
[sdk.json](sdk.json) for exact schema pins.
