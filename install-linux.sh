#!/bin/sh
# Set up Usage Monitor for AI on Linux: virtual environment, command, menu entry.
set -eu

here=$(dirname -- "$(readlink -f -- "$0")")
bin="$HOME/.local/bin"
data="${XDG_DATA_HOME:-$HOME/.local/share}"

# The GTK libraries come from the distribution, not from pip.
if ! /usr/bin/python3 - <<'EOF'
import sys
try:
    import gi
    gi.require_version('Gtk', '3.0')
    gi.require_version('WebKit2', '4.1')
    try:
        gi.require_version('AppIndicator3', '0.1')
    except ValueError:
        gi.require_version('AyatanaAppIndicator3', '0.1')
except (ImportError, ValueError) as error:
    sys.exit(f'Missing system package: {error}')
EOF
then
    echo 'On Fedora: sudo dnf install python3-gobject libappindicator-gtk3 webkit2gtk4.1' >&2
    exit 1
fi

/usr/bin/python3 -m venv --system-site-packages "$here/.venv"
"$here/.venv/bin/python" -m pip install --quiet --disable-pip-version-check -r "$here/requirements.txt"

mkdir -p "$bin" "$data/applications" "$data/icons/hicolor/256x256/apps"
ln -sf "$here/usage-monitor-for-claude" "$bin/usage-monitor-for-claude"
"$here/.venv/bin/python" - "$here/usage_monitor_for_claude.ico" "$data/icons/hicolor/256x256/apps/usage-monitor-for-ai.png" <<'EOF'
import sys
from PIL import Image
Image.open(sys.argv[1]).convert('RGBA').resize((256, 256)).save(sys.argv[2])
EOF
cat > "$data/applications/usage-monitor-for-ai.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Usage Monitor for AI
Comment=Claude Code, Codex and Gemini quotas in the system tray
Exec="$bin/usage-monitor-for-claude"
Icon=usage-monitor-for-ai
Terminal=false
Categories=Utility;
EOF

echo 'Done. Start "Usage Monitor for AI" from the application menu.'
