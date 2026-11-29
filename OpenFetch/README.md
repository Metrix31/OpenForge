# OpenFetch

**OpenFetch** is an interactive GitHub Release downloader. Browse releases, select one or more assets, and download them with progress reporting and SHA-256 verification when GitHub provides a checksum.

> Download. Verify. Done.

## Features

- Browse releases from any public GitHub repository
- Use the default repository: `Metrix31/OpenFetch-releases`
- Select a release interactively
- Download one, several, a range, or all assets from a release
- Resume interrupted downloads when the server supports range requests
- Verify SHA-256 checksums when a GitHub asset digest is available
- Show download progress, speed, and estimated remaining time
- Optional GitHub token to help with API rate limits

## Requirements

- Python 3.10 or newer (the script uses modern Python syntax)
- `httpx`
- `rich`

The installation scripts install the Python dependencies for the current user.

## Installation

### Windows

1. Download or clone this repository.
2. Open PowerShell in the project directory.
3. Run:

   ```powershell
   .\install.ps1
   ```

If PowerShell blocks the script, you may be able to run it for this session with:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\install.ps1
```

### Linux

1. Download or clone this repository.
2. Open a terminal in the project directory.
3. Run:

   ```bash
   chmod +x install.sh
   ./install.sh
   ```

The Linux installer places the launcher in `~/.local/bin`. Ensure that directory is on your `PATH`.

## Usage

Launch OpenFetch using the installed command:

```text
openfetch
```

Or run the Python file directly:

```bash
python openfetch.py
```

At the repository prompt, enter either:

- `owner/repo` (for example, `Metrix31/OpenFetch-releases`)
- A GitHub repository URL
- Press Enter to use `Metrix31/OpenFetch-releases`

Then select a release and the asset(s) to download.

### Selection examples

| Input | Meaning |
|---|---|
| `1` | Select item 1 |
| `1,3` | Select items 1 and 3 |
| `2-4` | Select items 2 through 4 |
| `all` or `a` | Select all items |
| `b` | Go back (where supported) |
| `q` | Quit (at repository/release prompt) |

## Downloads

By default, downloaded files are placed in the `downloads` folder in the current working directory.

OpenFetch can resume a partial download when a partial file exists and the remote server supports HTTP range requests. Downloaded files are checked against the asset size and GitHub's SHA-256 digest when those values are available.

## GitHub API token (optional)

A token can help when GitHub API rate limits are reached. Set the `GITHUB_TOKEN` environment variable.

### PowerShell (current session)

```powershell
$env:GITHUB_TOKEN = "your-token"
openfetch
```

### Linux (current session)

```bash
export GITHUB_TOKEN="your-token"
openfetch
```

Do not commit or share your token.

## Uninstall

- **Windows:** Remove the OpenFetch installation directory from your user profile and remove the OpenFetch entry from your user `PATH` if the installer added it.
- **Linux:** Remove `~/.local/bin/openfetch` and `~/.local/share/openfetch`. If you added `~/.local/bin` to your `PATH` during installation, that PATH entry can remain.

## License

See the repository's license file, if included.
