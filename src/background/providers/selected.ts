// Which provider this build ships. scripts/build.mjs swaps this module for local.ts or commercial.ts
// by --flavor, so the local build never bundles the API client and the commercial build never
// bundles native messaging. This file (local) is what the type checker and tests see.
export * from './local';
