// Pure logic for run configurations: no DOM, no Electron. Unit-tested in run-config.test.ts.

export type ShellFamily = 'powershell' | 'posix';

export interface RunConfig {
  name: string;
  command: string;
  cwd?: string;
  env?: Record<string, string>;
}

export interface VarContext {
  workspaceFolder: string | null;
  file: string | null;
}

// ---------------------------------------------------------------- Path helpers

const sepOf = (p: string) => (p.includes('\\') ? '\\' : '/');
const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

function dirOf(p: string): string {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  if (i < 0) return '.';
  if (i === 0) return p.slice(0, 1);
  if (i === 2 && p[1] === ':') return p.slice(0, 3);
  return p.slice(0, i);
}

export function joinPath(dir: string, ...parts: string[]): string {
  const sep = sepOf(dir);
  return [dir.replace(/[\\/]+$/, ''), ...parts].join(sep);
}

const isAbsolute = (p: string) => /^([A-Za-z]:[\\/]|[\\/])/.test(p);

// ---------------------------------------------------------------- Shell syntax

/** Single-quotes a value for the given shell. PowerShell also treats typographic quotes as quotes. */
export function quote(value: string, shell: ShellFamily): string {
  if (shell === 'powershell') return `'${value.replace(/['\u2018\u2019\u201A\u201B]/g, (m) => m + m)}'`;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Runs steps one after another and stops at the first failure. (`&&` does not exist in Windows PowerShell 5.1.) */
export function chain(steps: string[], shell: ShellFamily): string {
  if (shell === 'posix') return steps.join(' && ');
  const [first, ...rest] = steps;
  return rest.length > 0 ? `${first}; if ($?) { ${chain(rest, shell)} }` : first;
}

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function envPrefix(env: Record<string, string> | undefined, shell: ShellFamily): string {
  if (!env) return '';
  return Object.entries(env)
    .map(([key, value]) => (shell === 'powershell' ? `$env:${key}=${quote(value, shell)}; ` : `export ${key}=${quote(value, shell)}; `))
    .join('');
}

// ---------------------------------------------------------------- Variables

/** Replaces ${workspaceFolder}, ${file}, ${fileDir}, ... Values are inserted as-is, so quote them in the command: "${file}". */
export function expandVariables(text: string, ctx: VarContext): string {
  return text.replace(/\$\{(\w+)\}/g, (match, name: string) => {
    const { file, workspaceFolder: ws } = ctx;
    const needFile = () => {
      if (!file) throw new Error(`\${${name}} needs an open, saved file.`);
      return file;
    };
    switch (name) {
      case 'workspaceFolder':
      case 'workspaceFolderBasename':
        if (!ws) throw new Error(`\${${name}} needs an open folder.`);
        return name === 'workspaceFolder' ? ws : base(ws);
      case 'file':
        return needFile();
      case 'fileDir':
        return dirOf(needFile());
      case 'fileBasename':
        return base(needFile());
      case 'fileBasenameNoExtension': {
        const b = base(needFile());
        const dot = b.lastIndexOf('.');
        return dot > 0 ? b.slice(0, dot) : b;
      }
      case 'fileExtname': {
        const b = base(needFile());
        const dot = b.lastIndexOf('.');
        return dot > 0 ? b.slice(dot) : '';
      }
      case 'relativeFile': {
        const f = needFile();
        return ws && f.startsWith(ws) ? f.slice(ws.length).replace(/^[\\/]/, '') : f;
      }
      default:
        return match; // unknown: leave untouched
    }
  });
}

// ---------------------------------------------------------------- Config file

export type ParseResult = { ok: true; configs: RunConfig[] } | { ok: false; error: string };

export function parseRunConfig(text: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `Invalid JSON (${(err as Error).message})` };
  }
  const list = (data as { configurations?: unknown } | null)?.configurations;
  if (!Array.isArray(list)) return { ok: false, error: 'Expected an object with a "configurations" array.' };

  const configs: RunConfig[] = [];
  for (const [index, item] of list.entries()) {
    const c = (item ?? {}) as Record<string, unknown>;
    const where = `Configuration #${index + 1}`;
    if (typeof c.name !== 'string' || !c.name.trim()) return { ok: false, error: `${where} needs a "name".` };
    if (typeof c.command !== 'string' || !c.command.trim()) return { ok: false, error: `${where} ("${c.name}") needs a "command".` };
    if (c.cwd !== undefined && typeof c.cwd !== 'string') return { ok: false, error: `${where} ("${c.name}"): "cwd" must be a string.` };
    if (configs.some((x) => x.name === c.name)) return { ok: false, error: `Duplicate configuration name "${c.name}".` };

    let env: Record<string, string> | undefined;
    if (c.env !== undefined) {
      if (typeof c.env !== 'object' || c.env === null || Array.isArray(c.env)) return { ok: false, error: `${where} ("${c.name}"): "env" must be an object.` };
      env = {};
      for (const [key, value] of Object.entries(c.env as Record<string, unknown>)) {
        if (!ENV_NAME.test(key) || typeof value !== 'string') return { ok: false, error: `${where} ("${c.name}"): invalid environment variable "${key}".` };
        env[key] = value;
      }
    }
    configs.push({ name: c.name, command: c.command, ...(c.cwd !== undefined ? { cwd: c.cwd } : {}), ...(env ? { env } : {}) });
  }
  return { ok: true, configs };
}

/** Resolves variables, working directory and environment into the final command line. Throws a readable Error. */
export function buildCommand(config: RunConfig, ctx: VarContext, shell: ShellFamily): { command: string; cwd: string | null } {
  const expandedEnv = config.env
    ? Object.fromEntries(Object.entries(config.env).map(([k, v]) => [k, expandVariables(v, ctx)]))
    : undefined;
  const command = envPrefix(expandedEnv, shell) + expandVariables(config.command, ctx);

  let cwd: string | null;
  if (config.cwd) {
    const expanded = expandVariables(config.cwd, ctx);
    cwd = isAbsolute(expanded) || !ctx.workspaceFolder ? expanded : joinPath(ctx.workspaceFolder, expanded);
  } else {
    cwd = ctx.workspaceFolder ?? (ctx.file ? dirOf(ctx.file) : null);
  }
  return { command, cwd };
}

// ---------------------------------------------------------------- Built-in runners ("run current file")

export interface RunnerArgs {
  exe: string;
  file: string;
  dir: string;
  stem: string;
  win: boolean;
  shell: ShellFamily;
}

export interface Runner {
  label: string;
  extensions: string[];
  windowsOnly?: boolean;
  /** Candidate executables, first one found on PATH wins. */
  executables(win: boolean): string[];
  build(a: RunnerArgs): string;
}

const q = (a: RunnerArgs, value: string) => quote(value, a.shell);
const exec = (a: RunnerArgs, p: string) => (a.shell === 'powershell' ? `& ${q(a, p)}` : q(a, p));
const simple = (label: string, extensions: string[], exes: string[], prefix = ''): Runner => ({
  label,
  extensions,
  executables: () => exes,
  build: (a) => `${a.exe}${prefix ? ' ' + prefix : ''} ${q(a, a.file)}`,
});
const compiled = (label: string, extensions: string[], exes: string[]): Runner => ({
  label,
  extensions,
  executables: () => exes,
  build: (a) => {
    const out = joinPath(a.dir, a.stem + (a.win ? '.exe' : ''));
    return chain([`${a.exe} ${q(a, a.file)} -o ${q(a, out)}`, exec(a, out)], a.shell);
  },
});

export const RUNNERS: Runner[] = [
  {
    label: 'Python',
    extensions: ['.py', '.pyw'],
    executables: (win) => (win ? ['python', 'py'] : ['python3', 'python']),
    build: (a) => `${a.exe} ${q(a, a.file)}`,
  },
  simple('Node.js', ['.js', '.mjs', '.cjs'], ['node']),
  simple('TypeScript', ['.ts', '.mts', '.cts'], ['npx'], '--yes tsx'),
  simple('Java', ['.java'], ['java']),
  compiled('C', ['.c'], ['gcc', 'clang', 'cc']),
  compiled('C++', ['.cpp', '.cc', '.cxx'], ['g++', 'clang++', 'c++']),
  simple('Go', ['.go'], ['go'], 'run'),
  compiled('Rust', ['.rs'], ['rustc']),
  simple('Ruby', ['.rb'], ['ruby']),
  simple('PHP', ['.php'], ['php']),
  simple('Lua', ['.lua'], ['lua']),
  simple('Perl', ['.pl'], ['perl']),
  simple('R', ['.r'], ['Rscript']),
  simple('Dart', ['.dart'], ['dart'], 'run'),
  simple('Swift', ['.swift'], ['swift']),
  simple('Julia', ['.jl'], ['julia']),
  simple('Shell', ['.sh', '.bash'], ['bash', 'sh']),
  {
    label: 'PowerShell',
    extensions: ['.ps1'],
    executables: (win) => (win ? ['powershell', 'pwsh'] : ['pwsh']),
    build: (a) => `${a.exe} -NoProfile ${a.win ? '-ExecutionPolicy Bypass ' : ''}-File ${q(a, a.file)}`,
  },
  {
    label: 'Batch',
    extensions: ['.bat', '.cmd'],
    windowsOnly: true,
    executables: () => ['cmd'],
    build: (a) => exec(a, a.file),
  },
];

export function findRunner(filePath: string, win: boolean): Runner | null {
  const name = base(filePath).toLowerCase();
  const dot = name.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = name.slice(dot);
  return RUNNERS.find((r) => r.extensions.includes(ext) && (win || !r.windowsOnly)) ?? null;
}

export function runnerArgs(exe: string, file: string, win: boolean, shell: ShellFamily): RunnerArgs {
  const b = base(file);
  const dot = b.lastIndexOf('.');
  return { exe, file, dir: dirOf(file), stem: dot > 0 ? b.slice(0, dot) : b, win, shell };
}

// ---------------------------------------------------------------- Templates for "Add Configuration"

export interface RunTemplate {
  label: string;
  config: RunConfig;
}

export function buildTemplates(win: boolean, shell: ShellFamily): RunTemplate[] {
  const py = win ? 'python' : 'python3';
  const gradle = win ? '.\\gradlew.bat' : './gradlew';
  const call = shell === 'powershell' ? '& ' : '';
  const outC = (suffix: string) => `"\${fileDir}/\${fileBasenameNoExtension}${suffix}"`;
  const exeSuffix = win ? '.exe' : '';
  const t = (label: string, command: string, name = label): RunTemplate => ({
    label,
    config: { name, command, cwd: '${workspaceFolder}' },
  });
  return [
    t('Python: run current file', `${py} "\${file}"`),
    t('Python: pytest', `${py} -m pytest`),
    t('Node.js: run current file', 'node "${file}"'),
    t('npm: start', 'npm start'),
    t('npm: run dev', 'npm run dev'),
    t('npm: test', 'npm test'),
    t('npm: run build', 'npm run build'),
    t('Java: run current file (single-file launcher, JDK 11+)', 'java "${file}"'),
    t('Maven: test', 'mvn test'),
    t('Maven: package', 'mvn package'),
    t('Gradle: run', `${gradle} run`),
    t('Gradle: test', `${gradle} test`),
    t('C: compile and run current file', chain([`gcc "\${file}" -o ${outC(exeSuffix)}`, `${call}${outC(exeSuffix)}`], shell)),
    t('C++: compile and run current file', chain([`g++ "\${file}" -o ${outC(exeSuffix)}`, `${call}${outC(exeSuffix)}`], shell)),
    t('Go: run package', 'go run .'),
    t('Go: test', 'go test ./...'),
    t('Rust: cargo run', 'cargo run'),
    t('Rust: cargo test', 'cargo test'),
    t('.NET: dotnet run', 'dotnet run'),
    t('Make', 'make'),
  ];
}

export const SAMPLE_CONFIG = `{
  "configurations": [
    {
      "name": "Say hello",
      "command": "echo Hello from Vyrnex Studio",
      "cwd": "\${workspaceFolder}"
    }
  ]
}
`;
