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

## AI chat analysis

Two layers, both behind interfaces in `src/core/ai/types.ts`, with the keyword rules as the fallback:

1. **On-device tagger** (free, nothing leaves the browser). `Xenova/multilingual-e5-small` (int8, about 120 MB, downloaded once from Hugging Face and cached) runs in the shared offscreen document (`src/offscreen/`) and tags every comment with a mood and an intent by its nearest labeled examples (`src/core/ai/examples.ts`), plus a small keyword bonus. To fix a wrong tag, add the comment to the examples.
2. **Claude summary and suggestions.** Every few seconds Claude reads the last minute of chat and returns a mood summary, up to 3 suggestions, hot products and comments to answer on air. The rubric is the `live-insights` skill (`native-host/skill/live-insights/SKILL.md`).

Builds: `npm run build` is the **local** build (Claude Code on this Mac through a native messaging helper). `npm run build -- --flavor=commercial` swaps in the Anthropic API provider, which talks to a key-holding proxy that does not exist yet.

### Install the local helper (macOS, once)

Needs Node 18+ and the Claude Code CLI, signed in.

```bash
bash native-host/install.sh      # --uninstall to remove
```

It copies the helper to `~/.live-copilot/`, registers it with Chrome as `com.livecopilot.claude`, and installs the skill to `~/.claude/skills/live-insights/`. The local build has a fixed extension id (`jjmbnbdacgfpmgphnpkeoloohdkhomke`) so the helper knows who may call it. Then open the side panel, click **AI**, and turn on **Claude summary and suggestions**. Helper log: `~/.live-copilot/helper.log`.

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
