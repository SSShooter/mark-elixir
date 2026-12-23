import * as vscode from 'vscode';
import * as path from 'path';
import rehypeHighlight from 'rehype-highlight';
import { MindElixirPanel } from './panel';
import { launchMindElixir } from './desktop';
import type { MindElixirData } from 'mind-elixir';
import { plaintextToMindElixir, mindElixirToPlaintext } from 'mind-elixir/plaintextConverter';
import { parseMarkdown as parseMarkdownDoc, readFrontmatterTitle } from '@mind-elixir/import-markdown';

/**
 * Get mind-elixir locale from VS Code language setting.
 * Maps VS Code language IDs to mind-elixir locale strings.
 */
function getMindElixirLocale(): string {
  const lang = vscode.env.language; // e.g. 'zh-cn', 'en', 'ja'
  if (lang.startsWith('zh-tw') || lang.startsWith('zh-hant')) return 'zh_TW';
  if (lang.startsWith('zh')) return 'zh_CN';
  if (lang.startsWith('ja')) return 'ja';
  if (lang.startsWith('pt')) return 'pt';
  if (lang.startsWith('ru')) return 'ru';
  if (lang.startsWith('de')) return 'de';
  if (lang.startsWith('fr')) return 'fr';
  if (lang.startsWith('es')) return 'es';
  if (lang.startsWith('it')) return 'it';
  if (lang.startsWith('ko')) return 'ko';
  return 'en';
}

/**
 * Parse a document into MindElixir data. Shared by the preview panel and the
 * "Open in Mind Elixir" command.
 */
const parseDocument = (document: vscode.TextDocument, isPlaintext: boolean) => {
  const text = document.getText();
  const basename = path.basename(document.fileName, path.extname(document.fileName));

  if (isPlaintext) {
    // Use plaintextToMindElixir converter for Plaintext format
    return { data: plaintextToMindElixir(text, basename), title: basename };
  }

  // Parse as Markdown
  //
  // The markdown -> MindElixir conversion itself lives in
  // `@mind-elixir/import-markdown`, shared with the Obsidian plugin
  // (`obsidian-mindmap`). Everything specific to this extension arrives
  // through that package's options:
  //
  //   - `rehypePlugins`  syntax-highlight fenced code blocks. The
  //     webview injects `public/hljs.css` to colour the `hljs-*` spans,
  //     so this is load-bearing, not decoration.
  //   - `imageSize`       every image is forced into a 200x100 box.
  //   - `frontmatter`     a `title:` key in the YAML block replaces the
  //     file name as the root topic.
  //   - `h1AsRoot`        the `mindElixirMarkdown.h1AsRoot` setting.
  const config = vscode.workspace.getConfiguration('mindElixirMarkdown');
  const useH1AsRoot = config.get('h1AsRoot');

  // A frontmatter `title:` is the document's real title. It seeds the
  // root topic (inside the package, via `frontmatter: 'title'`) AND
  // names the panel -- but the panel name must survive `h1AsRoot`, which
  // replaces the root topic with the H1 text. Hence the separate read.
  const title = readFrontmatterTitle(text) || basename;

  const data = parseMarkdownDoc(text, {
    filename: basename,
    // `getConfiguration().get()` is typed `unknown`. The pre-migration
    // code only used the value in a truthiness test, so the looseness
    // never surfaced; passing it into a typed option does, hence the
    // explicit narrowing. A non-boolean setting is treated as "off",
    // which is what the old truthiness test did for every falsy value.
    h1AsRoot: useH1AsRoot === true,
    frontmatter: 'title',
    rehypePlugins: [rehypeHighlight],
    imageSize: { width: 200, height: 100 },
  });

  // The pre-migration implementation hard-coded the root id as 'root';
  // the package generates a random one. Pin it back, so the debounced
  // re-parse below hands the webview a tree whose root keeps its
  // identity instead of appearing to be a different document.
  data.nodeData.id = 'root';

  return { data, title };
};

export const markdownToMindElixir = (context: vscode.ExtensionContext) => {
  return async () => {
    const editor = vscode.window.activeTextEditor;

    if (!editor) {
      vscode.window.showInformationMessage('No active editor');
      return;
    }
    const document = editor.document;
    const locale = getMindElixirLocale();

    // Detect Mind Elixir Plaintext format (starts with "- ")
    const isPlaintext = document.getText().trimStart().startsWith('- ');

    const parsed = parseDocument(document, isPlaintext);
    const data = parsed.data.nodeData;
    const title = parsed.title;

    const mindElixirPanel = new MindElixirPanel(
      context.extensionUri,
      title + ' - Mark Elixir',
      isPlaintext,
      locale
    );

    await mindElixirPanel.init(data);

    let isUpdatingFromWebview = false;

    // Handle messages from webview
    mindElixirPanel.panel.webview.onDidReceiveMessage(async (message: any) => {
      switch (message.command) {
        case 'save': {
          // Plaintext bidirectional editing: write mind map data back to file
          if (!isPlaintext) return;
          try {
            isUpdatingFromWebview = true;
            const plaintext = mindElixirToPlaintext(message.data);
            const encoder = new TextEncoder();
            await vscode.workspace.fs.writeFile(
              document.uri,
              encoder.encode(plaintext)
            );
            setTimeout(() => {
              isUpdatingFromWebview = false;
            }, 500);
          } catch (e) {
            vscode.window.showErrorMessage(`Mark Elixir: failed to save file: ${e}`);
            isUpdatingFromWebview = false;
          }
          return;
        }
        case 'openInDesktop': {
          // The panel hands over its live tree, so plaintext edits made in the
          // map are carried into the desktop app.
          await openInDesktop(message.data, document.uri.toString());
          return;
        }
        default:
          break;
      }
    });

    let updateTimer: NodeJS.Timeout | null = null;

    const changeDocumentSubscription = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.toString() === document.uri.toString()) {
        if (isUpdatingFromWebview) return;
        
        if (updateTimer) {
          clearTimeout(updateTimer);
        }
        updateTimer = setTimeout(() => {
          try {
            const { data: updatedData } = parseDocument(e.document, isPlaintext);
            mindElixirPanel.panel.webview.postMessage({
              command: 'updateData',
              data: updatedData.nodeData,
            });
          } catch (err) {
            console.error('Error updating mind map data:', err);
          }
        }, 300); // debounce 300ms
      }
    });

    mindElixirPanel.panel.onDidDispose(() => {
      changeDocumentSubscription.dispose();
      if (updateTimer) {
        clearTimeout(updateTimer);
      }
    });

    context.subscriptions.push(mindElixirPanel.panel, changeDocumentSubscription);
  };
};

const openInDesktop = async (data: MindElixirData, source: string) => {
  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Opening in Mind Elixir...',
      },
      () => launchMindElixir(data, source)
    );
  } catch (e) {
    vscode.window.showErrorMessage(`Mark Elixir: ${e instanceof Error ? e.message : e}`);
  }
};

export const openInMindElixir = () => {
  return async () => {
    const editor = vscode.window.activeTextEditor;

    if (!editor) {
      vscode.window.showInformationMessage('No active editor');
      return;
    }
    const document = editor.document;
    const isPlaintext = document.getText().trimStart().startsWith('- ');
    const { data } = parseDocument(document, isPlaintext);

    await openInDesktop(data, document.uri.toString());
  };
};
