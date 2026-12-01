import fs from 'node:fs/promises';
import path from 'node:path';
import type { DirEntry, Encoding, OpenedFile, SearchMatch, SearchOptions } from '../shared/types';

const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25 MB
const MAX_SEARCH_FILE_SIZE = 1024 * 1024; // 1 MB
const MAX_WALK_FILES = 20000;
const HIDDEN = new Set(['.git', '.DS_Store', 'Thumbs.db']);
const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'release', 'out', 'build',
  'target', '__pycache__', '.venv', '.next', '.cache', 'coverage',
]);

export function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    switch (String((err as NodeJS.ErrnoException).code)) {
      case 'ENOENT': return 'The file or folder does not exist (anymore).';
      case 'EACCES':
      case 'EPERM': return 'Permission denied. Check the file permissions or whether another program has it open.';
      case 'EBUSY': return 'The file is in use by another program.';
      case 'ENOSPC': return 'Not enough disk space.';
      case 'EISDIR': return 'This is a folder, not a file.';
      case 'EEXIST': return 'A file or folder with that name already exists.';
    }
  }
  return err instanceof Error ? err.message : String(err);
}

// ---------------------------------------------------------------- Encodings

// Reverse lookup for Windows-1252 (Node has no encoder for it). Unmappable characters become "?".
const CP1252_REVERSE = (() => {
  const decoder = new TextDecoder('windows-1252');
  const map = new Map<string, number>();
  for (let byte = 0; byte < 256; byte++) map.set(decoder.decode(Uint8Array.of(byte)), byte);
  return map;
})();

/** Detects the encoding: BOM first, then valid UTF-8, otherwise Windows-1252. */
export function decodeBuffer(buffer: Buffer): { content: string; encoding: Encoding } {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { content: buffer.subarray(3).toString('utf-8'), encoding: 'utf8bom' };
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { content: buffer.subarray(2).toString('utf16le'), encoding: 'utf16le' };
  }
  if (buffer.subarray(0, 8000).includes(0)) throw new Error('Binary files cannot be opened in the text editor.');
  try {
    return { content: new TextDecoder('utf-8', { fatal: true }).decode(buffer), encoding: 'utf8' };
  } catch {
    return { content: new TextDecoder('windows-1252').decode(buffer), encoding: 'windows1252' };
  }
}

export function encodeContent(content: string, encoding: Encoding): Buffer {
  switch (encoding) {
    case 'utf8bom':
      return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(content, 'utf-8')]);
    case 'utf16le':
      return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(content, 'utf16le')]);
    case 'windows1252': {
      const bytes: number[] = [];
      for (const ch of content) bytes.push(CP1252_REVERSE.get(ch) ?? 0x3f);
      return Buffer.from(bytes);
    }
    default:
      return Buffer.from(content, 'utf-8');
  }
}

// ---------------------------------------------------------------- Read / write

export async function statMtime(filePath: string): Promise<number> {
  return (await fs.stat(filePath)).mtimeMs;
}

export async function readTextFile(filePath: string): Promise<OpenedFile> {
  const stat = await fs.stat(filePath);
  if (!stat.isFile()) throw new Error('This is not a file.');
  if (stat.size > MAX_FILE_SIZE) {
    throw new Error(`The file is too large (${(stat.size / 1048576).toFixed(1)} MB, limit 25 MB).`);
  }
  const { content, encoding } = decodeBuffer(await fs.readFile(filePath));
  return { path: filePath, name: path.basename(filePath), content, encoding, mtimeMs: stat.mtimeMs };
}

/** Writes to a temp file first and renames it, so a crash never leaves a half-written file. Returns the new mtime. */
export async function writeTextFile(filePath: string, content: string, encoding: Encoding = 'utf8'): Promise<number> {
  const data = encodeContent(content, encoding);
  const tmp = `${filePath}.${process.pid}.tmp`;
  try {
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, filePath);
  } catch {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    await fs.writeFile(filePath, data); // fallback: write directly
  }
  return statMtime(filePath);
}

// ---------------------------------------------------------------- File operations

export async function createFile(filePath: string): Promise<void> {
  await fs.writeFile(filePath, '', { flag: 'wx' }); // fails if it already exists
}

export async function createDir(dirPath: string): Promise<void> {
  await fs.mkdir(dirPath); // fails if it already exists
}

export async function renamePath(from: string, to: string): Promise<void> {
  const caseOnly = process.platform !== 'linux' && from.toLowerCase() === to.toLowerCase();
  const exists = await fs.access(to).then(() => true, () => false);
  if (exists && !caseOnly) throw new Error('A file or folder with that name already exists.');
  await fs.rename(from, to);
}

// ---------------------------------------------------------------- Listing & search

export async function listDir(dirPath: string): Promise<DirEntry[]> {
  const items = await fs.readdir(dirPath, { withFileTypes: true });
  return items
    .filter((i) => !HIDDEN.has(i.name))
    .map((i) => ({ name: i.name, path: path.join(dirPath, i.name), isDirectory: i.isDirectory() }))
    .sort(
      (a, b) =>
        Number(b.isDirectory) - Number(a.isDirectory) ||
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
    );
}

async function* walk(root: string): AsyncGenerator<string> {
  const stack = [root];
  let count = 0;
  while (stack.length > 0) {
    const dir = stack.pop() as string;
    let items;
    try {
      items = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const item of items) {
      if (item.isDirectory()) {
        if (!IGNORED_DIRS.has(item.name)) stack.push(path.join(dir, item.name));
      } else if (item.isFile()) {
        yield path.join(dir, item.name);
        if (++count >= MAX_WALK_FILES) return;
      }
    }
  }
}

export async function listFiles(root: string): Promise<{ files: string[]; truncated: boolean }> {
  const files: string[] = [];
  for await (const file of walk(root)) files.push(file);
  return { files, truncated: files.length >= MAX_WALK_FILES };
}

/** One result per matching line. */
export async function searchFiles(
  root: string,
  query: string,
  options: SearchOptions,
  maxMatches = 500,
): Promise<{ matches: SearchMatch[]; truncated: boolean }> {
  let regex: RegExp | null = null;
  if (options.regex) {
    try {
      regex = new RegExp(query, options.matchCase ? '' : 'i');
    } catch {
      throw new Error('Invalid regular expression.');
    }
  }
  const needle = options.matchCase ? query : query.toLowerCase();
  const matches: SearchMatch[] = [];

  for await (const file of walk(root)) {
    let buffer: Buffer;
    try {
      const stat = await fs.stat(file);
      if (stat.size > MAX_SEARCH_FILE_SIZE) continue;
      buffer = await fs.readFile(file);
    } catch {
      continue;
    }
    if (buffer.subarray(0, 4000).includes(0)) continue;
    const lines = buffer.toString('utf-8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      let column = -1;
      let length = query.length;
      if (regex) {
        const m = regex.exec(lines[i]);
        if (m) {
          column = m.index;
          length = Math.max(1, m[0].length);
        }
      } else {
        column = (options.matchCase ? lines[i] : lines[i].toLowerCase()).indexOf(needle);
      }
      if (column === -1) continue;
      matches.push({ path: file, line: i + 1, column: column + 1, length, preview: lines[i].trim().slice(0, 200) });
      if (matches.length >= maxMatches) return { matches, truncated: true };
    }
  }
  return { matches, truncated: false };
}
