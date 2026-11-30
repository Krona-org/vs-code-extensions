import * as vscode from 'vscode';
import { DocBinaryParser } from '../parsers/docBinaryParser';

/**
 * Custom Readonly Editor Provider for Word Documents (.docx, .doc, .dotx)
 */
export class WordCustomEditorProvider implements vscode.CustomReadonlyEditorProvider {
    public static readonly viewType = 'wordViewer.preview';

    constructor(private readonly context: vscode.ExtensionContext) {}

    public static register(context: vscode.ExtensionContext): vscode.Disposable {
        const provider = new WordCustomEditorProvider(context);
        const providerRegistration = vscode.window.registerCustomEditorProvider(
            WordCustomEditorProvider.viewType,
            provider,
            {
                webviewOptions: {
                    retainContextWhenHidden: true
                },
                supportsMultipleEditorsPerDocument: true
            }
        );
        return providerRegistration;
    }

    public async openCustomDocument(
        uri: vscode.Uri,
        _openContext: vscode.CustomDocumentOpenContext,
        _token: vscode.CancellationToken
    ): Promise<vscode.CustomDocument> {
        return { uri, dispose: () => {} };
    }

    public async resolveCustomEditor(
        document: vscode.CustomDocument,
        webviewPanel: vscode.WebviewPanel,
        _token: vscode.CancellationToken
    ): Promise<void> {
        const webview = webviewPanel.webview;
        webview.options = {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this.context.extensionUri, 'media')
            ]
        };

        const filename = document.uri.path.split('/').pop() || 'document';
        const disposables: vscode.Disposable[] = [];
        let disposed = false;
        let loadSeq = 0;
        let reloadTimer: ReturnType<typeof setTimeout> | undefined;

        const post = (message: unknown) => {
            if (!disposed) {
                void webview.postMessage(message);
            }
        };

        // Read the file and send it to the webview. Re-used for file-change reloads.
        const sendDocumentData = async () => {
            const seq = ++loadSeq;
            try {
                const stat = await vscode.workspace.fs.stat(document.uri);
                if (stat.size > MAX_FILE_BYTES) {
                    post({
                        type: 'error',
                        message: `Файл слишком большой для просмотра (${Math.round(stat.size / 1048576)} МБ).`
                    });
                    return;
                }

                const fileData = await vscode.workspace.fs.readFile(document.uri);
                if (seq !== loadSeq) {
                    return; // a newer load superseded this one
                }

                if (DocBinaryParser.isOle2(fileData)) {
                    const parser = new DocBinaryParser(fileData);

                    const protection = detectProtection(parser.extractStreams());
                    if (protection) {
                        post({ type: 'error', message: protection });
                        return;
                    }

                    post({ type: 'loadDocData', filename, parsedResult: parser.parse() });
                } else if (looksLikeRtf(fileData)) {
                    post({
                        type: 'error',
                        message: 'Это RTF-файл с расширением Word. Встроенный просмотр его не поддерживает.'
                    });
                } else {
                    // OOXML (.docx / .dotx): send as base64 string to avoid JSON Buffer serialization corruption across VS Code IPC
                    post({
                        type: 'loadDocxData',
                        filename,
                        data: Buffer.from(fileData).toString('base64'),
                        isBase64: true
                    });
                }
            } catch (err: any) {
                post({
                    type: 'error',
                    message: `Ошибка чтения файла: ${err?.message || err}`
                });
            }
        };

        // Messages from the webview. Registered BEFORE the html is assigned.
        disposables.push(
            webview.onDidReceiveMessage(async (message) => {
                switch (message?.type) {
                    case 'webviewReady':
                        await sendDocumentData();
                        break;

                    case 'openInSystem':
                        await openInSystemApp(document.uri);
                        break;

                    case 'showError':
                        vscode.window.showErrorMessage(String(message.message));
                        break;
                }
            })
        );

        // Reload when the file changes on disk (e.g. it was re-saved from Word)
        const watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(vscode.Uri.joinPath(document.uri, '..'), '*')
        );
        const scheduleReload = (uri: vscode.Uri) => {
            if (uri.toString() !== document.uri.toString()) {
                return;
            }
            if (reloadTimer) {
                clearTimeout(reloadTimer);
            }
            reloadTimer = setTimeout(() => void sendDocumentData(), 300);
        };
        disposables.push(watcher, watcher.onDidChange(scheduleReload), watcher.onDidCreate(scheduleReload));

        webviewPanel.onDidDispose(() => {
            disposed = true;
            if (reloadTimer) {
                clearTimeout(reloadTimer);
            }
            disposables.forEach((d) => d.dispose());
        });

        webview.html = this.getHtmlForWebview(webview, document.uri);
    }

    private getHtmlForWebview(webview: vscode.Webview, documentUri: vscode.Uri): string {
        const jszipUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this.context.extensionUri, 'media', 'jszip.min.js')
        );
        const docxPreviewUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this.context.extensionUri, 'media', 'docx-preview.min.js')
        );
        const styleUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this.context.extensionUri, 'media', 'viewer.css')
        );
        const scriptUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this.context.extensionUri, 'media', 'viewer.js')
        );

        const filename = escapeHtml(documentUri.path.split('/').pop() || 'Word Document');
        const nonce = getNonce();

        return `<!DOCTYPE html>
<html lang="ru">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data: blob:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}' ${webview.cspSource}; font-src ${webview.cspSource} data: blob:;">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${filename}</title>
    <link rel="stylesheet" href="${styleUri}">
</head>
<body class="theme-paper-mode">
    <div id="app-container">
        <!-- Modern Floating / Fixed Header Toolbar -->
        <header id="viewer-toolbar">
            <div class="toolbar-group toolbar-left">
                <span class="file-badge" id="file-badge">DOCX</span>
                <span class="file-name" id="file-name" title="${filename}">${filename}</span>
            </div>

            <!-- Page Navigation -->
            <div class="toolbar-group toolbar-center">
                <button class="tool-btn" id="btn-prev-page" title="Предыдущая страница (PageUp)">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M11 3L5 8l6 5V3z"/>
                    </svg>
                </button>
                <div class="page-counter">
                    <span>Стр.</span>
                    <input type="number" id="current-page-input" value="1" min="1" max="1" />
                    <span>из <span id="total-pages-span">1</span></span>
                </div>
                <button class="tool-btn" id="btn-next-page" title="Следующая страница (PageDown)">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M5 3l6 5-6 5V3z"/>
                    </svg>
                </button>
            </div>

            <!-- Zoom and Actions -->
            <div class="toolbar-group toolbar-right">
                <!-- Search Button -->
                <button class="tool-btn" id="btn-search" title="Поиск по документу (Ctrl+F)">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001c.03.04.062.078.098.115l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85a1.007 1.007 0 0 0-.115-.1zM12 6.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z"/>
                    </svg>
                </button>

                <div class="toolbar-divider"></div>

                <!-- Zoom Controls -->
                <button class="tool-btn" id="btn-zoom-out" title="Уменьшить (Ctrl + -)">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M4 8a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 0 1h-7A.5.5 0 0 1 4 8z"/>
                    </svg>
                </button>
                <span class="zoom-text" id="zoom-text">100%</span>
                <button class="tool-btn" id="btn-zoom-in" title="Увеличить (Ctrl + +)">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M8 4a.5.5 0 0 1 .5.5v3h3a.5.5 0 0 1 0 1h-3v3a.5.5 0 0 1-1 0v-3h-3a.5.5 0 0 1 0-1h3v-3A.5.5 0 0 1 8 4z"/>
                    </svg>
                </button>
                <button class="tool-btn" id="btn-fit-width" title="По ширине окна">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M1.5 2a.5.5 0 0 0-.5.5v11a.5.5 0 0 0 1 0V3h12v10.5a.5.5 0 0 0 1 0v-11a.5.5 0 0 0-.5-.5h-13z"/>
                        <path d="M5.5 8l2.5-2.5V7h2V5.5L12.5 8 10 10.5V9H8v1.5L5.5 8z"/>
                    </svg>
                </button>

                <div class="toolbar-divider"></div>

                <!-- Theme Toggle -->
                <button class="tool-btn" id="btn-theme-toggle" title="Переключить темный режим листа">
                    <svg id="icon-moon" viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M6 .278a.768.768 0 0 1 .08.858 7.208 7.208 0 0 0-.878 3.46c0 4.021 3.278 7.277 7.318 7.277.527 0 1.04-.055 1.533-.16a.787.787 0 0 1 .81.316.733.733 0 0 1-.031.893A8.349 8.349 0 0 1 8.344 16C3.734 16 0 12.286 0 7.71 0 4.266 2.114 1.312 5.124.06A.752.752 0 0 1 6 .278z"/>
                    </svg>
                </button>

                <!-- Open in external app -->
                <button class="tool-btn" id="btn-open-system" title="Открыть в системном приложении Word">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M8.636 3.5a.5.5 0 0 0-.5-.5H1.5A1.5 1.5 0 0 0 0 4.5v10A1.5 1.5 0 0 0 1.5 16h10a1.5 1.5 0 0 0 1.5-1.5V7.864a.5.5 0 0 0-1 0V14.5a.5.5 0 0 1-.5.5h-10a.5.5 0 0 1-.5-.5v-10a.5.5 0 0 1 .5-.5h6.636a.5.5 0 0 0 .5-.5z"/>
                        <path d="M16 .5a.5.5 0 0 0-.5-.5h-5a.5.5 0 0 0 0 1h3.793L6.146 9.146a.5.5 0 1 0 .708.708L15 1.707V5.5a.5.5 0 0 0 1 0v-5z"/>
                    </svg>
                </button>
            </div>
        </header>

        <!-- Search Bar Overlay (Ctrl+F) -->
        <div id="search-overlay" class="search-overlay hidden">
            <input type="text" id="search-input" placeholder="Поиск в документе..." />
            <span id="search-results-count">0 / 0</span>
            <button class="search-btn" id="search-prev" title="Предыдущее совпадение (Shift+Enter)">▲</button>
            <button class="search-btn" id="search-next" title="Следующее совпадение (Enter)">▼</button>
            <button class="search-btn" id="search-close" title="Закрыть (Esc)">✕</button>
        </div>

        <!-- Document Viewer Body -->
        <main id="document-viewport">
            <div id="document-scaler">
                <div id="document-content">
                    <div class="loading-state">
                        <div class="spinner"></div>
                        <p>Загрузка документа...</p>
                    </div>
                </div>
            </div>
        </main>
    </div>

    <!-- Vendor Libraries -->
    <script nonce="${nonce}" src="${jszipUri}"></script>
    <script nonce="${nonce}" src="${docxPreviewUri}"></script>
    <!-- Extension Webview Logic -->
    <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
    }
}

/** Files larger than this are not loaded into the webview. */
const MAX_FILE_BYTES = 150 * 1024 * 1024;

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function looksLikeRtf(bytes: Uint8Array): boolean {
    return bytes.length > 5 && bytes[0] === 0x7b && bytes[1] === 0x5c && bytes[2] === 0x72 && bytes[3] === 0x74 && bytes[4] === 0x66; // {\rtf
}

/**
 * Password protection: encrypted OOXML is an OLE2 container with an EncryptedPackage stream,
 * encrypted .doc has the fEncrypted bit (0x0100) in the FIB flags.
 */
function detectProtection(streams: Record<string, Uint8Array>): string | undefined {
    if (streams['EncryptedPackage'] || streams['EncryptionInfo']) {
        return 'Документ защищён паролем. Откройте его во внешнем приложении.';
    }
    const word = streams['WordDocument'];
    if (word && word.length > 0x0b) {
        const flags = word[0x0a] | (word[0x0b] << 8);
        if (flags & 0x0100) {
            return 'Документ .doc зашифрован. Откройте его во внешнем приложении.';
        }
    }
    return undefined;
}

/** Opens a file with the OS default application (not possible from remote windows). */
export async function openInSystemApp(uri: vscode.Uri): Promise<void> {
    if (vscode.env.remoteName) {
        vscode.window.showWarningMessage(
            'В удалённом окружении (SSH/WSL/контейнер) файл нельзя открыть в приложении на локальной машине.'
        );
        return;
    }
    try {
        await vscode.env.openExternal(uri);
    } catch (e: any) {
        vscode.window.showErrorMessage(`Не удалось открыть в системном приложении: ${e?.message}`);
    }
}

function getNonce(): string {
    let text = '';
    const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    for (let i = 0; i < 32; i++) {
        text += possible.charAt(Math.floor(Math.random() * possible.length));
    }
    return text;
}
