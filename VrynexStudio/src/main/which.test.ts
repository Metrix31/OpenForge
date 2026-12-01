import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { findExecutable } from './which';

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vyrnex-which-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('findExecutable', () => {
  it('finds an executable file on PATH (POSIX)', async () => {
    await fs.writeFile(path.join(dir, 'mytool'), '#!/bin/sh\n', { mode: 0o755 });
    expect(await findExecutable('mytool', { PATH: `/nonexistent:${dir}` }, 'linux')).toBe(path.join(dir, 'mytool'));
  });

  it('ignores files without the executable bit (POSIX)', async () => {
    await fs.writeFile(path.join(dir, 'plain'), 'x', { mode: 0o644 });
    expect(await findExecutable('plain', { PATH: dir }, 'linux')).toBeNull();
  });

  it('returns null when nothing matches', async () => {
    expect(await findExecutable('does-not-exist', { PATH: dir }, 'linux')).toBeNull();
  });

  it('honours PATHEXT on Windows', async () => {
    await fs.writeFile(path.join(dir, 'npx.CMD'), '@echo off\n');
    const env = { Path: dir, PATHEXT: '.EXE;.CMD' };
    expect(await findExecutable('npx', env, 'win32')).toBe(path.join(dir, 'npx.CMD'));
  });
});
