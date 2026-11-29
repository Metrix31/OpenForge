#!/usr/bin/env bash
set -euo pipefail

install_dir="$HOME/.local/share/openfetch"
bin_dir="$HOME/.local/bin"
source_script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/openfetch.py"

if [[ ! -f "$source_script" ]]; then
    echo "Error: openfetch.py was not found next to install.sh." >&2
    echo "Place install.sh and openfetch.py in the same directory." >&2
    exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
    echo "Error: Python 3 was not found. Install Python 3.10+ and try again." >&2
    exit 1
fi

mkdir -p "$install_dir" "$bin_dir"
cp "$source_script" "$install_dir/openfetch.py"

echo "Creating Python virtual environment and installing dependencies..."
python3 -m venv "$install_dir/venv"
"$install_dir/venv/bin/python" -m pip install --upgrade pip
"$install_dir/venv/bin/python" -m pip install httpx rich

cat > "$bin_dir/openfetch" <<EOF
#!/usr/bin/env bash
exec "$install_dir/venv/bin/python" "$install_dir/openfetch.py" "\$@"
EOF
chmod +x "$bin_dir/openfetch"

path_line='export PATH="$HOME/.local/bin:$PATH"'
for rc_file in "$HOME/.bashrc" "$HOME/.zshrc"; do
    if [[ -f "$rc_file" ]] && ! grep -Fq '$HOME/.local/bin' "$rc_file"; then
        printf '\n%s\n' "$path_line" >> "$rc_file"
    fi
done

echo
echo "OpenFetch installed!"
echo "Try: openfetch"
echo "Installed in: $install_dir"
if [[ ":$PATH:" != *":$bin_dir:"* ]]; then
    echo "Note: ~/.local/bin was added to shell configuration. Restart your shell or run:"
    echo '  export PATH="$HOME/.local/bin:$PATH"'
fi
