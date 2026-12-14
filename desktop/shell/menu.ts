import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron';
import { type Command, channel } from './bridge.ts';

function send(command: Command): () => void {
  return () => BrowserWindow.getFocusedWindow()?.webContents.send(channel.command, command);
}

interface Reach {
  open(): BrowserWindow;
  tell(window: BrowserWindow, command: Command): void;
}
let reach: Reach | null = null;
export const menuReaches = (how: Reach) => {
  reach = how;
};

function inWindow(command: Command): () => void {
  return () => {
    if (!reach) return send(command)();
    reach.tell(reach.open(), command);
  };
}

const settings: MenuItemConstructorOptions = {
  label: 'Settings…',
  accelerator: 'CmdOrCtrl+,',
  click: send('settings'),
};
export function installMenu(): void {
  const mac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(mac
      ? ([
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              settings,
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ] satisfies MenuItemConstructorOptions[])
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'Open Murmello', click: () => void reach?.open() },
        { label: 'New Agent', accelerator: 'CmdOrCtrl+N', click: inWindow('new-agent') },
        { type: 'separator' },
        ...(mac ? [{ role: 'close' } as const] : [settings, { type: 'separator' } as const, { role: 'quit' } as const]),
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Sidebar', accelerator: 'CmdOrCtrl+B', click: send('toggle-sidebar') },
        { label: 'Utility Panel', accelerator: 'CmdOrCtrl+J', click: send('toggle-utility') },
        { label: 'Info', accelerator: 'CmdOrCtrl+I', click: send('toggle-info') },
        { label: 'Search or Run a Command', accelerator: 'CmdOrCtrl+K', click: send('find') },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : ([{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }] as const)),
      ],
    },
    {
      label: 'Go',
      submenu: [
        { label: 'Back', accelerator: 'CmdOrCtrl+[', click: send('back') },
        { label: 'Forward', accelerator: 'CmdOrCtrl+]', click: send('forward') },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
