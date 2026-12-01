import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createDir,
  createFile,
  decodeBuffer,
  encodeContent,
  listDir,
  listFiles,
  readTextFile,
  renamePath,
  searchFiles,
  writeTextFile,
} from './files';

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vyrnex-test-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('encodings', () => {
  it('detects plain UTF-8', () => {
    expect(decodeBuffer(Buffer.from('héllo €', 'utf-8'))).toEqual({ content: 'héllo €', encoding: 'utf8' });
  });

  it('detects and strips a UTF-8 BOM', () => {
    const buf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('abc')]);
    expect(decodeBuffer(buf)).toEqual({ content: 'abc', encoding: 'utf8bom' });
  });

  it('detects UTF-16 LE with BOM', () => {
    const buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('hi ü', 'utf16le')]);
    expect(decodeBuffer(buf)).toEqual({ content: 'hi ü', encoding: 'utf16le' });
  });

  it('falls back to Windows-1252 for invalid UTF-8', () => {
    // 0xE4 = ä, 0x80 = €
    expect(decodeBuffer(Buffer.from([0x61, 0xe4, 0x80]))).toEqual({ content: 'aä€', encoding: 'windows1252' });
  });

  it('rejects binary data', () => {
    expect(() => decodeBuffer(Buffer.from([0x89, 0x50, 0x00, 0x00]))).toThrow(/binary/i);
  });

  it.each(['utf8', 'utf8bom', 'utf16le', 'windows1252'] as const)('round-trips %s', (encoding) => {
    const text = 'Grüße, 5 € – ok\r\nline two';
    expect(decodeBuffer(encodeContent(text, encoding)).content).toBe(text);
  });

  it('replaces characters Windows-1252 cannot represent', () => {
    expect(encodeContent('a漢', 'windows1252')).toEqual(Buffer.from([0x61, 0x3f]));
  });
});

describe('reading and writing', () => {
  it('writes and reads back with the same encoding', async () => {
    const file = path.join(dir, 'a.txt');
    const mtime = await writeTextFile(file, 'ä€', 'windows1252');
    expect([...(await fs.readFile(file))]).toEqual([0xe4, 0x80]);
    const read = await readTextFile(file);
    expect(read).toMatchObject({ content: 'ä€', encoding: 'windows1252', name: 'a.txt', mtimeMs: mtime });
  });

  it('leaves no temp file behind', async () => {
    await writeTextFile(path.join(dir, 'a.txt'), 'x');
    expect(await fs.readdir(dir)).toEqual(['a.txt']);
  });

  it('refuses folders', async () => {
    await expect(readTextFile(dir)).rejects.toThrow();
  });
});

describe('file operations', () => {
  it('creates a file but never overwrites', async () => {
    const file = path.join(dir, 'new.txt');
    await createFile(file);
    await fs.writeFile(file, 'keep');
    await expect(createFile(file)).rejects.toMatchObject({ code: 'EEXIST' });
    expect(await fs.readFile(file, 'utf-8')).toBe('keep');
  });

  it('creates a folder once', async () => {
    await createDir(path.join(dir, 'sub'));
    await expect(createDir(path.join(dir, 'sub'))).rejects.toMatchObject({ code: 'EEXIST' });
  });

  it('renames and refuses to overwrite', async () => {
    await fs.writeFile(path.join(dir, 'a'), '1');
    await fs.writeFile(path.join(dir, 'b'), '2');
    await expect(renamePath(path.join(dir, 'a'), path.join(dir, 'b'))).rejects.toThrow(/already exists/);
    await renamePath(path.join(dir, 'a'), path.join(dir, 'c'));
    expect((await fs.readdir(dir)).sort()).toEqual(['b', 'c']);
  });
});

describe('listing and search', () => {
  beforeEach(async () => {
    await fs.mkdir(path.join(dir, 'src'));
    await fs.mkdir(path.join(dir, 'node_modules'));
    await fs.mkdir(path.join(dir, '.git'));
    await fs.writeFile(path.join(dir, 'src', 'main.ts'), 'const Needle = 1;\nlet other = 2;\nneedle again\n');
    await fs.writeFile(path.join(dir, 'node_modules', 'dep.js'), 'needle');
    await fs.writeFile(path.join(dir, 'readme.md'), 'no match here');
    await fs.writeFile(path.join(dir, 'image.bin'), Buffer.from([0, 1, 2, 3, 110, 101, 101, 100, 108, 101]));
  });

  it('lists folders first, sorted naturally, hiding .git', async () => {
    await fs.writeFile(path.join(dir, 'file10.txt'), '');
    await fs.writeFile(path.join(dir, 'file2.txt'), '');
    const names = (await listDir(dir)).map((e) => e.name);
    expect(names.slice(0, 2)).toEqual(['node_modules', 'src']);
    expect(names).not.toContain('.git');
    expect(names.indexOf('file2.txt')).toBeLessThan(names.indexOf('file10.txt'));
  });

  it('skips ignored folders when listing files', async () => {
    const files = (await listFiles(dir)).files.map((f) => path.relative(dir, f)).sort();
    expect(files).toEqual(['image.bin', 'readme.md', path.join('src', 'main.ts')]);
  });

  it('searches case-insensitively by default and reports one hit per line', async () => {
    const { matches } = await searchFiles(dir, 'needle', { matchCase: false, regex: false });
    expect(matches.map((m) => [path.basename(m.path), m.line, m.column])).toEqual([
      ['main.ts', 1, 7],
      ['main.ts', 3, 1],
    ]);
  });

  it('honours match case', async () => {
    const { matches } = await searchFiles(dir, 'Needle', { matchCase: true, regex: false });
    expect(matches).toHaveLength(1);
    expect(matches[0].line).toBe(1);
  });

  it('supports regular expressions', async () => {
    const { matches } = await searchFiles(dir, 'let \\w+ = \\d', { matchCase: true, regex: true });
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ line: 2, column: 1, length: 13 });
  });

  it('rejects an invalid regular expression', async () => {
    await expect(searchFiles(dir, '(', { matchCase: false, regex: true })).rejects.toThrow(/regular expression/i);
  });

  it('limits the number of matches', async () => {
    await fs.writeFile(path.join(dir, 'many.txt'), 'x\n'.repeat(50));
    const res = await searchFiles(dir, 'x', { matchCase: true, regex: false }, 10);
    expect(res.matches).toHaveLength(10);
    expect(res.truncated).toBe(true);
  });
});
