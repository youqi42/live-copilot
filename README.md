# LIVE Copilot

Real-time moderation and insights layer for livestream shopping. Chrome extension (Manifest V3) with a side panel. Starts with TikTok Shop LIVE Manager (`https://shop.tiktok.com/streamer/live/*`); other platforms plug in as adapters.

Plan: [LIVE Copilot: v1 architecture plan](https://claude.ai/artifact/XbxN23NCiJUFqjSMtuWbyF)

## Status

| Step | What | State |
| --- | --- | --- |
| 1 | TikTok adapter, read-only (chat, purchases, cart and view events, stats, products, health), verified on a real LIVE 2026-11-28 | ✅ |
| 2 | Side panel | in design |
| 3–9 | Rules + audit (Suggest), mute API, Auto, insights, reports, keyword sync, LLM | planned |

## Build and load

```bash
npm install
npm run build          # outputs dist/
```

1. Open `chrome://extensions`, turn on **Developer mode**.
2. **Load unpacked** and pick the `dist/` folder.
3. Open (or refresh) TikTok LIVE Manager, then click the LIVE Copilot toolbar icon to open the side panel.

After pulling new code: `npm run build`, press the reload icon on the extension card, then refresh the LIVE Manager tab.

## Tests

```bash
npm test               # unit tests (Vitest)
npm run typecheck
npm run build && npm run test:e2e   # loads the built extension against a mock LIVE Manager page
```

The e2e test serves `tests/fixtures/mock-live-manager.html` in place of shop.tiktok.com (a fake Arco virtual list with a fake React fiber tree), so it never touches real TikTok. Set `CHROMIUM_PATH` if Playwright's bundled Chromium isn't installed.

## Layout

- `src/page/` MAIN-world script: reads React state once a second, observes (never sends) streamer_desktop requests.
- `src/bridge/` ISOLATED-world relay to the service worker.
- `src/background/` service worker: owns state, persists it, feeds the panel.
- `src/adapters/` platform-neutral types + `tiktok/` (every TikTok selector, fiber path and endpoint lives here).
- `src/core/` platform-neutral engines (moderation, insights, reports, host stub).
- `src/sidepanel/` React side panel.

## Notice

Later steps use undocumented internal TikTok endpoints. They can change without notice and using them may conflict with TikTok's terms. They are isolated in the adapter, feature-flagged, and fall back to suggest-only. Step 1 reads page data only and sends no requests of its own. No viewer data leaves the browser.
