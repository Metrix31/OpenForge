import { app, dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const MAX_LOG_SIZE = 1024 * 1024; // 1 MB, then rotated once to main.log.old
let logFile: string | null = null;

export function logDir(): string {
  return path.join(app.getPath('userData'), 'logs');
}

function resolveLogFile(): string {
  if (logFile !== null) return logFile;
  try {
    fs.mkdirSync(logDir(), { recursive: true });
    const file = path.join(logDir(), 'main.log');
    try {
      if (fs.statSync(file).size > MAX_LOG_SIZE) fs.renameSync(file, `${file}.old`);
    } catch {
      /* no log yet */
    }
    logFile = file;
  } catch {
    logFile = '';
  }
  return logFile;
}

export function log(level: 'info' | 'warn' | 'error', message: string): void {
  const line = `${new Date().toISOString()} [${level}] ${message}\n`;
  if (!app.isPackaged) process.stdout.write(line);
  const file = resolveLogFile();
  if (!file) return;
  try {
    fs.appendFileSync(file, line);
  } catch {
    /* logging must never throw */
  }
}

let shownCrashDialog = false;

export function installCrashHandlers(): void {
  process.on('uncaughtException', (err) => {
    log('error', `uncaughtException: ${err.stack ?? err.message}`);
    if (!shownCrashDialog) {
      shownCrashDialog = true;
      dialog.showErrorBox('Vyrnex Studio ran into an error', `${err.message}\n\nDetails were written to:\n${logDir()}`);
    }
  });
  process.on('unhandledRejection', (reason) => {
    log('error', `unhandledRejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`);
  });
}
