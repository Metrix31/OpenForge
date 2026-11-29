# OpenFetch Windows installer
$ErrorActionPreference = "Stop"

$installDir = Join-Path $env:LOCALAPPDATA "OpenFetch"
$launcherDir = Join-Path $env:LOCALAPPDATA "OpenFetch\bin"
$sourceScript = Join-Path $PSScriptRoot "openfetch.py"

if (-not (Test-Path $sourceScript)) {
    Write-Error "openfetch.py was not found next to install.ps1. Put the installer and openfetch.py in the same folder."
}

# Locate Python
$pythonCmd = $null
foreach ($candidate in @("python", "py")) {
    try {
        $null = & $candidate --version 2>$null
        if ($LASTEXITCODE -eq 0) { $pythonCmd = $candidate; break }
    } catch {}
}
if (-not $pythonCmd) {
    Write-Error "Python was not found. Install Python 3.10+ and try again."
}

New-Item -ItemType Directory -Force -Path $installDir | Out-Null
New-Item -ItemType Directory -Force -Path $launcherDir | Out-Null
Copy-Item -Force $sourceScript (Join-Path $installDir "openfetch.py")

Write-Host "Installing dependencies (httpx, rich)..." -ForegroundColor Cyan
& $pythonCmd -m pip install --user httpx rich
if ($LASTEXITCODE -ne 0) {
    Write-Error "Dependency installation failed."
}

$launcher = Join-Path $launcherDir "openfetch.cmd"
@"
@echo off
$pythonCmd "$installDir\openfetch.py" %*
"@ | Set-Content -Encoding ASCII $launcher

# Add launcher directory to the user PATH, if needed.
$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
$pathEntries = @($userPath -split ";" | Where-Object { $_ -and $_.Trim() })
if ($pathEntries -notcontains $launcherDir) {
    [Environment]::SetEnvironmentVariable("Path", (($pathEntries + $launcherDir) -join ";"), "User")
    Write-Host "Added OpenFetch launcher directory to your user PATH." -ForegroundColor Green
}

Write-Host ""
Write-Host "OpenFetch installed!" -ForegroundColor Green
Write-Host "Open a new terminal and run: openfetch" -ForegroundColor Cyan
Write-Host "Installed in: $installDir"
