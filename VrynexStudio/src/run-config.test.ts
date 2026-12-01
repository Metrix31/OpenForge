import { describe, expect, it } from 'vitest';
import {
  buildCommand,
  buildTemplates,
  chain,
  envPrefix,
  expandVariables,
  findRunner,
  parseRunConfig,
  quote,
  runnerArgs,
} from './run-config';

describe('quote', () => {
  it('single-quotes for POSIX and escapes embedded quotes', () => {
    expect(quote('a b', 'posix')).toBe("'a b'");
    expect(quote("it's", 'posix')).toBe("'it'\\''s'");
  });

  it('single-quotes for PowerShell and doubles quotes, including typographic ones', () => {
    expect(quote('C:\\my dir\\a.py', 'powershell')).toBe("'C:\\my dir\\a.py'");
    expect(quote("it's", 'powershell')).toBe("'it''s'");
    expect(quote('it\u2019s', 'powershell')).toBe("'it\u2019\u2019s'");
  });
});

describe('chain', () => {
  it('uses && for POSIX', () => {
    expect(chain(['a', 'b', 'c'], 'posix')).toBe('a && b && c');
  });

  it('nests $? checks for PowerShell (no && in Windows PowerShell 5.1)', () => {
    expect(chain(['a', 'b'], 'powershell')).toBe('a; if ($?) { b }');
    expect(chain(['a', 'b', 'c'], 'powershell')).toBe('a; if ($?) { b; if ($?) { c } }');
    expect(chain(['a'], 'powershell')).toBe('a');
  });
});

describe('envPrefix', () => {
  it('builds export / $env prefixes', () => {
    expect(envPrefix({ A: '1', B: 'x y' }, 'posix')).toBe("export A='1'; export B='x y'; ");
    expect(envPrefix({ A: '1' }, 'powershell')).toBe("$env:A='1'; ");
    expect(envPrefix(undefined, 'posix')).toBe('');
  });
});

describe('expandVariables', () => {
  const ctx = { workspaceFolder: '/home/me/proj', file: '/home/me/proj/src/app.test.py' };

  it('expands the common variables', () => {
    expect(expandVariables('${workspaceFolder}|${file}|${fileDir}|${fileBasename}|${fileBasenameNoExtension}|${fileExtname}|${relativeFile}', ctx)).toBe(
      '/home/me/proj|/home/me/proj/src/app.test.py|/home/me/proj/src|app.test.py|app.test|.py|src/app.test.py',
    );
  });

  it('handles Windows paths', () => {
    const win = { workspaceFolder: 'C:\\proj', file: 'C:\\proj\\main.py' };
    expect(expandVariables('${fileDir} ${fileBasename} ${relativeFile}', win)).toBe('C:\\proj main.py main.py');
  });

  it('leaves unknown variables untouched', () => {
    expect(expandVariables('${env}', ctx)).toBe('${env}');
  });

  it('explains what is missing', () => {
    expect(() => expandVariables('${file}', { workspaceFolder: null, file: null })).toThrow(/open, saved file/);
    expect(() => expandVariables('${workspaceFolder}', { workspaceFolder: null, file: null })).toThrow(/open folder/);
  });
});

describe('parseRunConfig', () => {
  it('accepts a valid file', () => {
    const res = parseRunConfig(JSON.stringify({ configurations: [{ name: 'A', command: 'echo', cwd: 'sub', env: { X: '1' } }] }));
    expect(res).toEqual({ ok: true, configs: [{ name: 'A', command: 'echo', cwd: 'sub', env: { X: '1' } }] });
  });

  it.each([
    ['not json', /Invalid JSON/],
    [JSON.stringify({}), /"configurations" array/],
    [JSON.stringify({ configurations: [{ command: 'x' }] }), /needs a "name"/],
    [JSON.stringify({ configurations: [{ name: 'a' }] }), /needs a "command"/],
    [JSON.stringify({ configurations: [{ name: 'a', command: 'x', env: { 'bad name': '1' } }] }), /invalid environment variable/],
    [JSON.stringify({ configurations: [{ name: 'a', command: 'x' }, { name: 'a', command: 'y' }] }), /Duplicate/],
  ])('rejects %s', (text, message) => {
    const res = parseRunConfig(text);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(message);
  });
});

describe('buildCommand', () => {
  const ctx = { workspaceFolder: '/w', file: '/w/a.py' };

  it('uses the workspace as default working directory', () => {
    expect(buildCommand({ name: 'n', command: 'python "${file}"' }, ctx, 'posix')).toEqual({ command: 'python "/w/a.py"', cwd: '/w' });
  });

  it('resolves relative cwd against the workspace and applies env', () => {
    const res = buildCommand({ name: 'n', command: 'run', cwd: 'sub', env: { MODE: 'dev' } }, ctx, 'powershell');
    expect(res).toEqual({ command: "$env:MODE='dev'; run", cwd: '/w/sub' });
  });

  it('keeps absolute cwd and expands variables in it', () => {
    expect(buildCommand({ name: 'n', command: 'x', cwd: '${fileDir}' }, ctx, 'posix').cwd).toBe('/w');
  });
});

describe('built-in runners', () => {
  it('finds runners by extension, case-insensitively', () => {
    expect(findRunner('/x/App.PY', false)?.label).toBe('Python');
    expect(findRunner('/x/Main.java', false)?.label).toBe('Java');
    expect(findRunner('/x/readme.md', false)).toBeNull();
    expect(findRunner('/x/Makefile', false)).toBeNull();
  });

  it('only offers batch files on Windows', () => {
    expect(findRunner('C:\\a.bat', true)?.label).toBe('Batch');
    expect(findRunner('/a.bat', false)).toBeNull();
  });

  it('builds a Python command per shell', () => {
    const runner = findRunner('/p/a b.py', false)!;
    expect(runner.build(runnerArgs('python3', '/p/a b.py', false, 'posix'))).toBe("python3 '/p/a b.py'");
    expect(runner.executables(true)).toEqual(['python', 'py']);
    expect(runner.executables(false)).toEqual(['python3', 'python']);
  });

  it('builds compile-and-run commands that stop on compile errors', () => {
    const runner = findRunner('/p/hello.c', false)!;
    expect(runner.build(runnerArgs('gcc', '/p/hello.c', false, 'posix'))).toBe("gcc '/p/hello.c' -o '/p/hello' && '/p/hello'");
    expect(runner.build(runnerArgs('gcc', 'C:\\p\\hello.c', true, 'powershell'))).toBe(
      "gcc 'C:\\p\\hello.c' -o 'C:\\p\\hello.exe'; if ($?) { & 'C:\\p\\hello.exe' }",
    );
  });

  it('uses the single-file launcher for Java and tsx for TypeScript', () => {
    expect(findRunner('/p/Main.java', false)!.build(runnerArgs('java', '/p/Main.java', false, 'posix'))).toBe("java '/p/Main.java'");
    expect(findRunner('/p/a.ts', false)!.build(runnerArgs('npx', '/p/a.ts', false, 'posix'))).toBe("npx --yes tsx '/p/a.ts'");
  });
});

describe('templates', () => {
  it('produce valid configs with unique names for both shells', () => {
    for (const [win, shell] of [[true, 'powershell'], [false, 'posix']] as const) {
      const templates = buildTemplates(win, shell);
      expect(templates.length).toBeGreaterThan(10);
      expect(new Set(templates.map((t) => t.config.name)).size).toBe(templates.length);
      const parsed = parseRunConfig(JSON.stringify({ configurations: templates.map((t) => t.config) }));
      expect(parsed.ok).toBe(true);
    }
  });

  it('use PowerShell-safe chaining on Windows', () => {
    const c = buildTemplates(true, 'powershell').find((t) => t.label.startsWith('C:'))!;
    expect(c.config.command).toContain('; if ($?) { & ');
    expect(c.config.command).not.toContain('&&');
  });
});
