import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { EditorApi, MenuAction } from '../shared/types';

// Sandboxed preload: only import types from ../shared, never runtime values.

function subscribe<T extends unknown[]>(channel: string, cb: (...args: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, ...args: unknown[]) => cb(...(args as T));
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: EditorApi = {
  pickFiles: () => ipcRenderer.invoke('file:pick'),
  pickFolder: () => ipcRenderer.invoke('folder:pick'),
  readFile: (path) => ipcRenderer.invoke('file:read', path),
  statFile: (path) => ipcRenderer.invoke('file:stat', path),
  saveFile: (path, content, encoding) => ipcRenderer.invoke('file:save', path, content, encoding),
  saveFileAs: (content, suggestedName, encoding) => ipcRenderer.invoke('file:save-as', content, suggestedName, encoding),
  readDir: (path) => ipcRenderer.invoke('dir:read', path),
  listFiles: (root) => ipcRenderer.invoke('files:list', root),
  searchInFiles: (root, query, options) => ipcRenderer.invoke('search:run', root, query, options),
  showExplorerMenu: (target) => ipcRenderer.invoke('explorer:menu', target),
  createFile: (path) => ipcRenderer.invoke('fs:create-file', path),
  createDir: (path) => ipcRenderer.invoke('fs:create-dir', path),
  renamePath: (from, to) => ipcRenderer.invoke('fs:rename', from, to),
  trashPath: (path) => ipcRenderer.invoke('fs:trash', path),
  revealPath: (path) => ipcRenderer.send('shell:reveal', path),
  findExecutable: (candidates) => ipcRenderer.invoke('run:find', candidates),
  loadSettings: () => ipcRenderer.sendSync('settings:load') as string,
  saveSettings: (json) => ipcRenderer.send('settings:save', json),
  log: (level, message) => ipcRenderer.send('log:renderer', level, message),
  confirmUnsaved: (fileName) => ipcRenderer.invoke('dialog:confirm-unsaved', fileName),
  closeWindow: () => ipcRenderer.send('window:force-close'),
  getPathForFile: (file) => webUtils.getPathForFile(file),

  termCreate: (options) => ipcRenderer.invoke('term:create', options),
  termWrite: (id, data) => ipcRenderer.send('term:write', id, data),
  termResize: (id, cols, rows) => ipcRenderer.send('term:resize', id, cols, rows),
  termKill: (id) => ipcRenderer.send('term:kill', id),
  onTermData: (cb) => subscribe<[number, string]>('term:data', cb),
  onTermExit: (cb) => subscribe<[number, number]>('term:exit', cb),

  onMenuAction: (cb) => subscribe<[MenuAction]>('menu:action', cb),
  onOpenPaths: (cb) => subscribe<[string[]]>('app:open-paths', cb),
  onCloseRequest: (cb) => subscribe<[]>('window:close-request', cb),
};

contextBridge.exposeInMainWorld('api', api);
