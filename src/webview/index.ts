import 'mind-elixir/style.css';
import 'katex/dist/katex.min.css';

import MindElixir from 'mind-elixir';
import type {
  MindElixirData,
  MindElixirInstance,
  NodeObj,
  Options,
} from 'mind-elixir';
import * as mindElixirI18n from 'mind-elixir/i18n';
import { downloadImage } from '@mind-elixir/export-mindmap';
import katex from 'katex';
import 'katex/contrib/mhchem';


interface InjectedData {
  nodeData: NodeObj;
  isPlaintext?: boolean;
  locale?: string;
}

interface Window {
  injectedData: InjectedData;
  acquireVsCodeApi(): {
    postMessage: (message: any) => void;
  };
}
declare const window: Window & typeof globalThis;

const vsc = window.acquireVsCodeApi && window.acquireVsCodeApi();

// ─── KaTeX Math Rendering ────────────────────────────────────────────────────
function renderMath(text: string): string {
  let parsedText = text;
  // Handle display math ($$...$$)
  parsedText = parsedText.replace(/\$\$([^$]+)\$\$/g, (_, math: string) => {
    return katex.renderToString(math.trim(), {
      displayMode: true,
      output: 'html',
      throwOnError: false,
    });
  });
  // Handle inline math ($...$)
  parsedText = parsedText.replace(/\$([^$]+)\$/g, (_, math: string) => {
    return katex.renderToString(math.trim(), {
      displayMode: false,
      output: 'html',
      throwOnError: false,
    });
  });
  return parsedText;
}

// ─── Locale Resolution ───────────────────────────────────────────────────────
function resolveLocale(locale?: string): mindElixirI18n.LangPack {
  if (!locale) return mindElixirI18n.en;
  if (locale === 'zh_CN') return mindElixirI18n.zh_CN;
  if (locale === 'zh_TW') return mindElixirI18n.zh_TW;
  const key = locale as keyof typeof mindElixirI18n;
  if (key in mindElixirI18n) {
    return (mindElixirI18n as any)[key] as mindElixirI18n.LangPack;
  }
  return mindElixirI18n.en;
}

// ─── Expand / Collapse Helpers ────────────────────────────────────────────────
const setExpandedAll = (data: NodeObj, expanded: boolean) => {
  data.expanded = expanded;
  if (data.children) {
    for (let i = 0; i < data.children.length; i++) {
      setExpandedAll(data.children[i], expanded);
    }
  }
};

// ─── Init ─────────────────────────────────────────────────────────────────────
const injected: InjectedData = window.injectedData;
const isPlaintext = injected.isPlaintext ?? false;
const langPack = resolveLocale(injected.locale);

let data: MindElixirData = { nodeData: injected.nodeData };
let mind: MindElixirInstance | null = null;

// Throttle timer for plaintext save
let saveTimer: ReturnType<typeof setTimeout> | null = null;

const options: Options = {
  el: '#map',
  direction: MindElixir.RIGHT,
  draggable: true,
  editable: isPlaintext,
  contextMenu: { locale: langPack },
  toolBar: true,
  keypress: isPlaintext,
  allowUndo: isPlaintext,
  theme: MindElixir.DARK_THEME,
  // Render KaTeX math formulas in node topics
  markdown: (str: string) => renderMath(str),
};

mind = new MindElixir(options);
mind.init(data);

// ─── Plaintext Bidirectional Editing ─────────────────────────────────────────
if (isPlaintext && vsc) {
  // Listen to mind map operations and throttle save messages back to extension
  mind.bus.addListener('operation', () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      if (mind) {
        vsc.postMessage({
          command: 'save',
          data: mind.getData(),
        });
      }
      saveTimer = null;
    }, 1000);
  });

  // Also throttle arrow movement saves
  mind.bus.addListener('updateArrowDelta', () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      if (mind) {
        vsc.postMessage({
          command: 'save',
          data: mind.getData(),
        });
      }
      saveTimer = null;
    }, 2000);
  });
}

// ─── Toolbar Buttons ──────────────────────────────────────────────────────────
const toolBar = document.querySelector('.mind-elixir-toolbar.rb');

// Fullscreen cannot work inside a VS Code webview, and mind-elixir offers no
// option to hide its built-in button, so drop it from the toolbar.
toolBar?.querySelector('#fullscreen')?.remove();

// Custom buttons share one icon family (Material Icons, filled, 24px grid) and
// carry no inline alignment, so mind-elixir's `.map-container .icon` rule sizes
// and aligns them exactly like the built-in toolbar icons.
const createToolbarButton = (title: string, path: string, onClick: () => void) => {
  const button = document.createElement('span');
  button.title = title;
  button.innerHTML = `<svg class="icon" viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor"><path d="${path}"/></svg>`;
  button.addEventListener('click', onClick);
  toolBar?.appendChild(button);
};

createToolbarButton(
  'Expand All',
  'M12 5.83 15.17 9l1.41-1.41L12 3 7.41 7.59 8.83 9 12 5.83zm0 12.34L8.83 15l-1.41 1.41L12 21l4.59-4.59L15.17 15 12 18.17z',
  () => {
    if (mind) {
      setExpandedAll(mind.nodeData, true);
      mind.refresh();
      mind.bus.fire('operation', { name: 'expandAll' as any, obj: mind.nodeData });
    }
  }
);

createToolbarButton(
  'Collapse All',
  'M7.41 18.59 8.83 20 12 16.83 15.17 20l1.41-1.41L12 14l-4.59 4.59zm9.18-13.18L15.17 4 12 7.17 8.83 4 7.41 5.41 12 10l4.59-4.59z',
  () => {
    if (mind) {
      setExpandedAll(mind.nodeData, false);
      mind.refresh();
      mind.bus.fire('operation', { name: 'collapseAll' as any, obj: mind.nodeData });
    }
  }
);

createToolbarButton(
  'Export as PNG',
  'M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z',
  () => {
    if (mind) {
      void downloadImage(mind, 'png');
    }
  }
);

// Opening the desktop app needs the VS Code bridge to reach the extension host.
if (vsc) {
  createToolbarButton(
    'Open in Mind Elixir',
    'M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z',
    () => {
      if (mind) {
        vsc.postMessage({ command: 'openInDesktop', data: mind.getData() });
      }
    }
  );
}

// Listen for updates from the extension
window.addEventListener('message', event => {
  const message = event.data;
  switch (message.command) {
    case 'updateData':
      if (mind) {
        mind.nodeData = message.data;
        mind.refresh();
      }
      break;
  }
});
