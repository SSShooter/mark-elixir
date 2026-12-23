import * as vscode from 'vscode';
import type { MindElixirData } from 'mind-elixir';

const APP_URL = 'mind-elixir://open';
const SERVICE_URL = 'http://127.0.0.1:6595/create-mindmap';
const PING_URL = 'http://127.0.0.1:6595/ping';
const DOWNLOAD_URL = 'https://desktop.mind-elixir.com/';
const LAUNCH_TIMEOUT = 8000;
const SETTLE_DELAY = 1000;
const PING_INTERVAL = 100;

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const isServiceUp = async () => {
  try {
    return (await fetch(PING_URL)).ok;
  } catch {
    return false;
  }
};

const waitForService = async () => {
  const startTime = Date.now();
  while (Date.now() - startTime <= LAUNCH_TIMEOUT) {
    if (await isServiceUp()) return true;
    await delay(PING_INTERVAL);
  }
  return false;
};

/**
 * Launch Mind Elixir Desktop and hand it the mind map data.
 *
 * Mirrors `@mind-elixir/open-desktop`, which cannot run in the extension host
 * because it drives the app through browser globals (`document`, `window`).
 */
export const launchMindElixir = async (data: MindElixirData, source: string) => {
  const appWasRunning = await isServiceUp();

  await vscode.env.openExternal(vscode.Uri.parse(APP_URL));

  if (!appWasRunning) {
    // The app was just launched: wait for its local service. A timeout means
    // the protocol handler never started anything, i.e. the app is missing.
    if (!(await waitForService())) {
      await vscode.env.openExternal(vscode.Uri.parse(DOWNLOAD_URL));
      throw new Error('Mind Elixir Desktop is not installed');
    }
    // The service is up, but the app's webview may still be attaching its
    // listener -- sending right away would drop the first payload.
    await delay(SETTLE_DELAY);
  }

  const response = await fetch(SERVICE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mindmap: JSON.stringify(data), source }),
  });

  if (!response.ok) {
    throw new Error('Failed to send mind map data to Mind Elixir Desktop');
  }
};
