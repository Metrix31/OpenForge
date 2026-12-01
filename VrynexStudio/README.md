# Vyrnex Studio

A lightweight, local code editor built with Electron, Vite and Monaco.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Compiles main/preload, starts Vite and Electron |
| `npm run build` | Production build into `dist/` |
| `npm run pack` | Builds the installer into `release/` |
| `npm test` | Unit tests (Vitest) |
| `npm run smoke` | Builds, then starts the real app and drives it (palette, terminal, run, files) |
| `npm run typecheck` | TypeScript check for main and renderer |

## Run configurations

`Run: Run` (F5) starts the selected configuration in the integrated terminal.

* **Current File** (default) detects the language by extension and uses the matching interpreter found on PATH:
  Python, Node.js, TypeScript (tsx), Java (single-file launcher, JDK 11+), C, C++, Go, Rust, Ruby, PHP, Lua, Perl, R, Dart, Swift, Julia, Shell, PowerShell, Batch.
* **Project configurations** live in `.vyrnex/run.json` inside the opened folder:

```json
{
  "configurations": [
    {
      "name": "Run server",
      "command": "python \"${workspaceFolder}/app.py\" --port 8000",
      "cwd": "${workspaceFolder}",
      "env": { "DEBUG": "1" }
    }
  ]
}
```

Variables: `${workspaceFolder}`, `${workspaceFolderBasename}`, `${file}`, `${fileDir}`, `${fileBasename}`,
`${fileBasenameNoExtension}`, `${fileExtname}`, `${relativeFile}`. They are inserted unquoted, so write `"${file}"`.
`cwd` may be relative to the project folder. The command runs in PowerShell on Windows and in `$SHELL` elsewhere.

Use `Run: Add Configuration…` for ready-made templates (npm, Maven, Gradle, Cargo, Go, .NET, pytest, make, …).
Stop (Shift+F5) sends Ctrl+C; pressing it again within 3 seconds closes the run terminal.

## Notes

* Settings, logs and window state live in the app's user-data folder (`Help → Open Log Folder`).
* The icon in `assets/icons` is a placeholder; replace `icon.png` (512 px) and `icon.ico` (256 px or larger).
