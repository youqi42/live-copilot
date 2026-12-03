#!/bin/bash
# Installs the LIVE Copilot local helper (Chrome native messaging host) and the live-insights skill.
# macOS. Run from anywhere:   bash native-host/install.sh
# Undo:                       bash native-host/install.sh --uninstall
set -euo pipefail

HOST_NAME="com.livecopilot.claude"
EXT_ID="jjmbnbdacgfpmgphnpkeoloohdkhomke"   # fixed by the key in native-host/extension-key.txt
SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/.live-copilot"
CHROME_DIR="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
SKILL_DIR="$HOME/.claude/skills/live-insights"

if [[ "${1:-}" == "--uninstall" ]]; then
  rm -f "$CHROME_DIR/$HOST_NAME.json"
  rm -rf "$DEST/host.mjs" "$DEST/run.sh" "$DEST/skill"
  echo "Removed the helper. (Left $SKILL_DIR in place; delete it yourself if you want.)"
  exit 0
fi

NODE="$(command -v node || true)"
CLAUDE="$(command -v claude || true)"
if [[ -z "$NODE" ]]; then echo "Node.js not found. Install Node 18+ first."; exit 1; fi
if [[ -z "$CLAUDE" ]]; then echo "Claude Code CLI not found on PATH. Install it and sign in (run 'claude' once), then rerun this."; exit 1; fi

mkdir -p "$DEST/work" "$DEST/skill" "$CHROME_DIR" "$SKILL_DIR"
cp "$SRC/host.mjs" "$DEST/host.mjs"
cp -R "$SRC/skill/live-insights" "$DEST/skill/"
cp "$SRC/skill/live-insights/SKILL.md" "$SKILL_DIR/SKILL.md"

# Chrome starts native hosts with a bare environment, so pin absolute paths.
cat > "$DEST/run.sh" <<RUN
#!/bin/bash
export PATH="$(dirname "$NODE"):$(dirname "$CLAUDE"):/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin"
export LIVE_COPILOT_CLAUDE="$CLAUDE"
exec "$NODE" "$DEST/host.mjs"
RUN
chmod +x "$DEST/run.sh"

cat > "$CHROME_DIR/$HOST_NAME.json" <<JSON
{
  "name": "$HOST_NAME",
  "description": "LIVE Copilot local helper (runs Claude Code)",
  "path": "$DEST/run.sh",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$EXT_ID/"]
}
JSON

echo "Installed."
echo "  Helper:   $DEST/run.sh  (node $NODE, claude $CLAUDE)"
echo "  Skill:    $SKILL_DIR/SKILL.md  (edit it to change how Claude reads chat)"
echo "  Chrome:   $CHROME_DIR/$HOST_NAME.json"
echo "  Extension id it answers: $EXT_ID"
"$CLAUDE" --version || true
