import fs from 'node:fs/promises';
import path from 'node:path';

/** Finds an executable on PATH (honours PATHEXT on Windows). Returns the full path or null. */
export async function findExecutable(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): Promise<string | null> {
  const win = platform === 'win32';
  const pathVar = (win ? (env.Path ?? env.PATH) : env.PATH) ?? '';
  const extensions = win ? (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : [''];
  const tryExtensions = win && path.extname(name) !== '' ? [''] : extensions;

  for (const rawDir of pathVar.split(win ? ';' : ':')) {
    const dir = rawDir.replace(/^"|"$/g, '');
    if (!dir) continue;
    for (const ext of tryExtensions) {
      const full = path.join(dir, name + ext);
      try {
        const stat = await fs.stat(full);
        if (stat.isFile() && (win || (stat.mode & 0o111) !== 0)) return full;
      } catch {
        /* not here */
      }
    }
  }
  return null;
}
