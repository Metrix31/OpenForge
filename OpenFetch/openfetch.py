
#!/usr/bin/env python3
"""
OpenFetch - GitHub Release Downloader

Dependencies:
    pip install httpx rich

Optional:
    GITHUB_TOKEN environment variable
"""

import hashlib
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

import httpx
from rich.console import Console
from rich.filesize import decimal
from rich.panel import Panel
from rich.progress import (
    BarColumn,
    DownloadColumn,
    Progress,
    TextColumn,
    TimeRemainingColumn,
    TransferSpeedColumn,
)
from rich.table import Table

# =========================================================
# Configuration
# =========================================================

API = "https://api.github.com"
DOWNLOAD_DIR = Path("downloads")
CHUNK_SIZE = 64 * 1024
MAX_RELEASES = 30

console = Console()


# =========================================================
# UI
# =========================================================

def banner() -> None:
    console.print(
        Panel(
            "[bold cyan]OPENFETCH[/]\n"
            "[dim]GitHub Release Downloader[/]\n"
            "[dim]Download. Verify. Done.[/]",
            border_style="cyan",
            padding=(1, 3),
        )
    )


def rule(title: str) -> None:
    console.print()
    console.rule(f"[bold cyan]{title}[/]", style="cyan")
    console.print()


def info(message: str) -> None:
    console.print(f"[cyan]●[/] {message}")


def success(message: str) -> None:
    console.print(f"[green]✓[/] {message}")


def warning(message: str) -> None:
    console.print(f"[yellow]![/] {message}")


def error(message: str) -> None:
    console.print(f"[red]✗[/] {message}")


def prompt(message: str, title: str = "OpenFetch") -> str:
    console.print(
        Panel(
            message,
            title=f"[bold cyan]{title}[/]",
            border_style="cyan",
            padding=(1, 2),
        )
    )
    return console.input("[bold cyan]› [/]").strip()


def status_panel(message: str, style: str = "cyan") -> None:
    console.print(
        Panel(
            message,
            border_style=style,
            padding=(1, 2),
        )
    )


# =========================================================
# GitHub
# =========================================================

def parse_repo(text: str) -> tuple[str, str]:
    text = text.strip()

    if text.endswith(".git"):
        text = text[:-4]

    if text in ("", " "):
        return "Metrix31", "OpenFetch-releases"

    text = text.rstrip("/")

    if text.startswith(("https://", "http://")):
        parsed = urlparse(text)

        if parsed.netloc.lower() not in (
            "github.com",
            "www.github.com",
        ):
            raise ValueError("Only GitHub URLs are supported.")

        parts = parsed.path.strip("/").split("/")

    else:
        text = text.removeprefix("github.com/")
        parts = text.split("/")

    if len(parts) != 2:
        raise ValueError("Use owner/repo or a GitHub repository URL.")

    owner, repo = parts

    if not re.fullmatch(r"[A-Za-z0-9-]+", owner):
        raise ValueError("Invalid owner name.")

    if not re.fullmatch(r"[A-Za-z0-9._-]+", repo):
        raise ValueError("Invalid repository name.")

    return owner, repo


def github_headers() -> dict:
    headers = {
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }

    token = os.environ.get("GITHUB_TOKEN")

    if token:
        headers["Authorization"] = f"Bearer {token}"

    return headers


def get_releases(
    client: httpx.Client,
    owner: str,
    repo: str,
) -> list[dict]:

    response = client.get(
        f"{API}/repos/{owner}/{repo}/releases",
        params={"per_page": MAX_RELEASES},
        headers=github_headers(),
    )

    if response.status_code == 404:
        raise RuntimeError("Repository not found or inaccessible.")

    if response.status_code in (403, 429):
        raise RuntimeError(
            "GitHub API rate limit reached. "
            "Try again later or configure GITHUB_TOKEN."
        )

    response.raise_for_status()

    data = response.json()

    if not isinstance(data, list):
        raise RuntimeError("Unexpected GitHub API response.")

    return data


# =========================================================
# Tables
# =========================================================

def show_releases(releases: list[dict]) -> None:
    table = Table(
        title="[bold cyan]RELEASES[/]",
        border_style="bright_black",
        header_style="bold cyan",
        expand=True,
    )

    table.add_column("#", justify="right", width=4)
    table.add_column("Version")
    table.add_column("Release name")
    table.add_column("Date", width=12)
    table.add_column("Files", justify="right", width=6)

    for i, release in enumerate(releases, 1):
        version = release.get("tag_name", "?")

        if release.get("prerelease"):
            version += " [yellow]PRE[/]"

        if release.get("draft"):
            version += " [dim]DRAFT[/]"

        table.add_row(
            str(i),
            version,
            release.get("name") or "-",
            (release.get("published_at") or "-")[:10],
            str(len(release.get("assets", []))),
        )

    console.print(table)


def show_assets(assets: list[dict]) -> None:
    table = Table(
        title="[bold cyan]ASSETS[/]",
        border_style="bright_black",
        header_style="bold cyan",
        expand=True,
    )

    table.add_column("#", justify="right", width=4)
    table.add_column("Filename")
    table.add_column("Size", justify="right", width=12)
    table.add_column("Checksum", width=10)

    for i, asset in enumerate(assets, 1):
        digest = asset.get("digest")

        table.add_row(
            str(i),
            asset.get("name", "?"),
            decimal(asset.get("size", 0)),
            "[green]SHA-256[/]" if digest else "[dim]-[/]",
        )

    console.print(table)


# =========================================================
# Selection
# =========================================================

def pick(text: str, count: int) -> list[int]:
    text = text.strip().lower()

    if count <= 0:
        raise ValueError("Nothing to select.")

    if text in ("a", "all"):
        return list(range(count))

    if not text:
        raise ValueError("Empty selection.")

    result = []

    for part in text.split(","):
        part = part.strip()

        if not part:
            raise ValueError("Invalid selection.")

        if "-" in part:
            bounds = part.split("-", 1)

            if len(bounds) != 2:
                raise ValueError("Invalid range.")

            if not all(x.strip().isdigit() for x in bounds):
                raise ValueError("Ranges must contain numbers.")

            lo, hi = map(int, bounds)

            if lo > hi:
                raise ValueError("Ranges must be ascending.")

            result.extend(range(lo - 1, hi))

        else:
            if not part.isdigit():
                raise ValueError("Selection must contain numbers.")

            result.append(int(part) - 1)

    if not result:
        raise ValueError("No selection.")

    if any(i < 0 or i >= count for i in result):
        raise ValueError("Selection out of range.")

    return list(dict.fromkeys(result))


def select_one(text: str, count: int) -> int:
    result = pick(text, count)

    if len(result) != 1:
        raise ValueError("Please select exactly one item.")

    return result[0]


# =========================================================
# File & checksum utilities
# =========================================================

def safe_filename(name: str) -> str:
    name = Path(name).name

    name = name.replace("\x00", "")

    if name in ("", ".", ".."):
        raise ValueError("Invalid asset filename.")

    return name


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()

    with path.open("rb") as file:
        while chunk := file.read(1024 * 1024):
            digest.update(chunk)

    return digest.hexdigest()


# =========================================================
# Download
# =========================================================

def download(
    client: httpx.Client,
    asset: dict,
    progress: Progress,
) -> Path:

    DOWNLOAD_DIR.mkdir(parents=True, exist_ok=True)

    filename = safe_filename(asset["name"])
    dest = DOWNLOAD_DIR / filename
    part = dest.with_name(dest.name + ".part")

    expected_size = asset.get("size")
    expected_digest = (asset.get("digest") or "").removeprefix(
        "sha256:"
    )

    done = part.stat().st_size if part.exists() else 0

    # Restart invalid partial files.
    if expected_size is not None and done > expected_size:
        part.unlink()
        done = 0

    task = progress.add_task(
        filename,
        total=expected_size,
        completed=done,
    )

    if expected_size is None or done < expected_size:

        headers = {}

        if done:
            headers["Range"] = f"bytes={done}-"

        with client.stream(
            "GET",
            asset["browser_download_url"],
            headers=headers,
        ) as response:

            response.raise_for_status()

            # Handle servers that ignore the Range request.
            if done and response.status_code == 200:
                done = 0
                progress.update(task, completed=0)

            elif done and response.status_code == 206:
                content_range = response.headers.get("Content-Range", "")

                match = re.match(r"bytes (\d+)-", content_range)

                if not match or int(match.group(1)) != done:
                    raise RuntimeError(
                        f"Invalid resume response for {filename}."
                    )

            elif done and response.status_code != 206:
                raise RuntimeError(
                    f"Unexpected response when resuming {filename}."
                )

            mode = "ab" if done else "wb"

            with part.open(mode) as file:
                for chunk in response.iter_bytes(CHUNK_SIZE):
                    if not chunk:
                        continue

                    file.write(chunk)
                    progress.update(task, advance=len(chunk))

    # Check size if the API provided one.
    if expected_size is not None:
        actual_size = part.stat().st_size

        if actual_size != expected_size:
            raise RuntimeError(
                f"Size mismatch for {filename}: "
                f"{actual_size} / {expected_size} bytes."
            )

    # Verify checksum before finalizing.
    if expected_digest:
        actual_digest = sha256_of(part)

        if actual_digest.lower() != expected_digest.lower():
            part.unlink(missing_ok=True)

            raise RuntimeError(
                f"SHA-256 verification failed for {filename}."
            )

        success(f"SHA-256 verified: {filename}")

    # Replace the final file only after validation.
    part.replace(dest)

    return dest


def make_progress() -> Progress:
    return Progress(
        TextColumn("[bold cyan]{task.description}"),
        BarColumn(),
        DownloadColumn(),
        TransferSpeedColumn(),
        TimeRemainingColumn(),
        console=console,
        expand=True,
    )


# =========================================================
# Workflow
# =========================================================

def main() -> None:
    banner()

    console.print(
        "[dim]Enter a repository to browse its releases.[/]\n"
        "[dim]q = quit | b = back | all = select all[/]"
    )

    with httpx.Client(
        follow_redirects=True,
        timeout=httpx.Timeout(60.0, connect=15.0),
    ) as client:

        while True:
            try:
                # Repository
                rule("REPOSITORY")

                text = prompt(
                    "Enter owner/repo or a GitHub URL.\nPress ENTER for default ( official Metrix31/OpenFetch-releases )."
                )

                if text.lower() in ("q", "quit", "exit"):
                    break

                owner, repo = parse_repo(text)

                info(f"Fetching releases from {owner}/{repo}...")

                releases = get_releases(client, owner, repo)

                if not releases:
                    warning("No releases found.")
                    continue

                # Release selection
                rule("RELEASE")

                show_releases(releases)

                release_input = prompt(
                    "Select a release number | q = quit"
                )

                if release_input.lower() == "q":
                    break

                if release_input.lower() == "b":
                    continue

                release_index = select_one(
                    release_input,
                    len(releases),
                )

                release = releases[release_index]
                assets = release.get("assets", [])

                if not assets:
                    warning("This release contains no assets.")
                    continue

                # Asset selection
                rule("ASSETS")

                show_assets(assets)

                asset_input = prompt(
                    "Select assets (1,3 | 2-4 | all | b = back)"
                )

                if asset_input.lower() == "b":
                    continue

                chosen = pick(asset_input, len(assets))

                # Download
                rule("DOWNLOAD")

                status_panel(
                    f"[bold]Repository:[/] {owner}/{repo}\n"
                    f"[bold]Release:[/] {release.get('tag_name', '?')}\n"
                    f"[bold]Selected files:[/] {len(chosen)}",
                    "cyan",
                )

                with make_progress() as progress:
                    for idx in chosen:
                        download(client, assets[idx], progress)

                success("All downloads completed.")

                status_panel(
                    f"[bold green]Download location[/]\n"
                    f"{DOWNLOAD_DIR.resolve()}",
                    "green",
                )

            except ValueError as exc:
                error(str(exc))

            except RuntimeError as exc:
                error(str(exc))

            except httpx.HTTPError as exc:
                error(f"Network error: {exc}")

            except (KeyboardInterrupt, EOFError):
                console.print()
                warning("Interrupted.")
                break

            console.print()

    console.print()
    console.print("[bold cyan]OpenFetch[/] [dim]closed.[/]")


# =========================================================
# Entry point
# =========================================================

if __name__ == "__main__":
    sys.exit(main())
