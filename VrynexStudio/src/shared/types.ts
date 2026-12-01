// Types only: safe to import from main, preload and renderer (`import type`).

export type Encoding = 'utf8' | 'utf8bom' | 'utf16le' | 'windows1252';

export interface OpenedFile {
  path: string;
  name: string;
  content: string;
  encoding: Encoding;
  mtimeMs: number;
}

export interface DirEntry {
  name: string;
  path: string;
  isDirectory: boolean;
}

export interface SearchMatch {
  path: string;
  line: number;
  column: number;
  length: number;
  preview: string;
}

export type Result<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };

export type UnsavedChoice = 'save' | 'discard' | 'cancel';

export interface SearchOptions {
  matchCase: boolean;
  regex: boolean;
}

export type ExplorerAction = 'new-file' | 'new-folder' | 'rename' | 'delete' | 'reveal' | 'copy-path';

export interface TerminalCreateOptions {
  cwd: string | null;
  cols: number;
  rows: number;
}

export type MenuAction =
  | 'new-file'
  | 'open-file'
  | 'open-folder'
  | 'close-folder'
  | 'save'
  | 'save-as'
  | 'save-all'
  | 'close-tab'
  | 'quick-open'
  | 'change-encoding'
  | 'command-palette'
  | 'find'
  | 'replace'
  | 'goto-line'
  | 'find-in-files'
  | 'run'
  | 'stop-run'
  | 'select-run-config'
  | 'edit-run-configs'
  | 'add-run-config'
  | 'toggle-sidebar'
  | 'toggle-terminal'
  | 'new-terminal'
  | 'kill-terminal'
  | 'toggle-word-wrap'
  | 'toggle-minimap'
  | 'toggle-auto-save'
  | 'toggle-theme'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset';

export interface EditorApi {
  pickFiles(): Promise<string[]>;
  pickFolder(): Promise<string | null>;
  readFile(path: string): Promise<Result<{ file: OpenedFile }>>;
  statFile(path: string): Promise<Result<{ mtimeMs: number }>>;
  saveFile(path: string, content: string, encoding: Encoding): Promise<Result<{ mtimeMs: number }>>;
  /** `path: null` means the dialog was cancelled. */
  saveFileAs(content: string, suggestedName: string, encoding: Encoding): Promise<Result<{ path: string | null; mtimeMs: number }>>;
  readDir(path: string): Promise<Result<{ entries: DirEntry[] }>>;
  listFiles(root: string): Promise<Result<{ files: string[]; truncated: boolean }>>;
  searchInFiles(root: string, query: string, options: SearchOptions): Promise<Result<{ matches: SearchMatch[]; truncated: boolean }>>;
  showExplorerMenu(target: { isDirectory: boolean; isRoot: boolean }): Promise<ExplorerAction | null>;
  createFile(path: string): Promise<Result>;
  createDir(path: string): Promise<Result>;
  renamePath(from: string, to: string): Promise<Result>;
  /** `deleted: false` means the user cancelled the confirmation. */
  trashPath(path: string): Promise<Result<{ deleted: boolean }>>;
  revealPath(path: string): void;
  /** Returns the first candidate that exists on PATH, or null. */
  findExecutable(candidates: string[]): Promise<string | null>;
  loadSettings(): string;
  saveSettings(json: string): void;
  log(level: 'warn' | 'error', message: string): void;
  confirmUnsaved(fileName: string): Promise<UnsavedChoice>;
  closeWindow(): void;
  getPathForFile(file: File): string;

  termCreate(options: TerminalCreateOptions): Promise<Result<{ id: number; shell: string }>>;
  termWrite(id: number, data: string): void;
  termResize(id: number, cols: number, rows: number): void;
  termKill(id: number): void;
  onTermData(cb: (id: number, data: string) => void): () => void;
  onTermExit(cb: (id: number, exitCode: number) => void): () => void;

  onMenuAction(cb: (action: MenuAction) => void): () => void;
  onOpenPaths(cb: (paths: string[]) => void): () => void;
  onCloseRequest(cb: () => void): () => void;
}
