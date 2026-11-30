"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/extension.ts
var extension_exports = {};
__export(extension_exports, {
  activate: () => activate,
  deactivate: () => deactivate
});
module.exports = __toCommonJS(extension_exports);
var vscode2 = __toESM(require("vscode"));

// src/providers/wordEditorProvider.ts
var vscode = __toESM(require("vscode"));

// src/parsers/docBinaryParser.ts
var DocBinaryParser = class _DocBinaryParser {
  data;
  view;
  constructor(buffer) {
    this.data = buffer;
    this.view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  }
  static isOle2(buffer) {
    if (buffer.length < 8) return false;
    return buffer[0] === 208 && buffer[1] === 207 && buffer[2] === 17 && buffer[3] === 224 && buffer[4] === 161 && buffer[5] === 177 && buffer[6] === 26 && buffer[7] === 225;
  }
  parse() {
    try {
      const extracted = this.extractFromStreams();
      if (extracted && extracted.trim().length > 50) {
        return this.buildStructuredDoc(extracted);
      }
      const runs = this.extractTextRuns();
      return this.buildStructuredDoc(runs);
    } catch (err) {
      console.error("DocBinaryParser error:", err);
      const fallback = this.extractTextRuns();
      return this.buildStructuredDoc(fallback, err?.message);
    }
  }
  /**
   * Parse OLE2 Streams and read WordDocument / 1Table / Summary
   */
  extractStreams() {
    const streams = {};
    if (!_DocBinaryParser.isOle2(this.data)) return streams;
    try {
      const sectorSizePower = this.view.getUint16(30, true);
      const sectorSize = 1 << sectorSizePower;
      const firstDirSector = this.view.getUint32(48, true);
      const fatSectorIndices = [];
      for (let i = 0; i < 109; i++) {
        const sec = this.view.getUint32(76 + i * 4, true);
        if (sec === 4294967294 || sec === 4294967295) break;
        fatSectorIndices.push(sec);
      }
      const fat = [];
      for (const secIndex of fatSectorIndices) {
        const offset = (secIndex + 1) * sectorSize;
        if (offset + sectorSize > this.data.length) break;
        for (let i = 0; i < sectorSize; i += 4) {
          fat.push(this.view.getUint32(offset + i, true));
        }
      }
      const getStreamData = (startSector, size) => {
        const chunks = [];
        let current = startSector;
        let bytesLeft = size;
        const visited = /* @__PURE__ */ new Set();
        while (current !== 4294967294 && current !== 4294967295 && current < fat.length && !visited.has(current) && bytesLeft > 0) {
          visited.add(current);
          const offset = (current + 1) * sectorSize;
          const readLen = Math.min(bytesLeft, sectorSize);
          if (offset + readLen <= this.data.length) {
            chunks.push(this.data.subarray(offset, offset + readLen));
          }
          bytesLeft -= readLen;
          current = fat[current];
        }
        const total = chunks.reduce((acc, c) => acc + c.length, 0);
        const res = new Uint8Array(total);
        let ptr = 0;
        for (const c of chunks) {
          res.set(c, ptr);
          ptr += c.length;
        }
        return res;
      };
      const dirEntriesBuffer = getStreamData(firstDirSector, 1024 * 64);
      const dirView = new DataView(dirEntriesBuffer.buffer, dirEntriesBuffer.byteOffset, dirEntriesBuffer.byteLength);
      for (let i = 0; i + 128 <= dirEntriesBuffer.length; i += 128) {
        const nameLen = dirView.getUint16(i + 64, true);
        if (nameLen === 0) continue;
        let name = "";
        for (let j = 0; j < Math.min(nameLen - 2, 64); j += 2) {
          name += String.fromCharCode(dirView.getUint16(i + j, true));
        }
        const objType = dirView.getUint8(i + 66);
        const startSec = dirView.getUint32(i + 116, true);
        const streamSize = dirView.getUint32(i + 120, true);
        if (objType === 2 && streamSize > 0) {
          if (!streams[name] || streamSize > streams[name].length) {
            streams[name] = getStreamData(startSec, streamSize);
          }
        }
      }
    } catch (e) {
      console.warn("Error reading OLE2 streams:", e);
    }
    return streams;
  }
  extractFromStreams() {
    const streams = this.extractStreams();
    const wordStream = streams["WordDocument"] || streams["worddocument"];
    if (!wordStream) return "";
    const view = new DataView(wordStream.buffer, wordStream.byteOffset, wordStream.byteLength);
    const wIdent = view.getUint16(0, true);
    if (wIdent !== 42476 && wIdent !== 42460) return "";
    const flags = view.getUint16(10, true);
    const is1Table = (flags & 512) !== 0;
    const tableStream = streams[is1Table ? "1Table" : "0Table"] || streams["1Table"] || streams["0Table"];
    if (tableStream && wordStream.length > 422) {
      try {
        const fcClx = view.getUint32(418, true);
        const lcbClx = view.getUint32(422, true);
        let clxPos = fcClx;
        while (clxPos < fcClx + lcbClx && clxPos < tableStream.length) {
          const type = tableStream[clxPos];
          if (type === 1) {
            const cb = tableStream[clxPos + 1] | tableStream[clxPos + 2] << 8;
            clxPos += 3 + cb;
          } else if (type === 2) {
            const tView = new DataView(tableStream.buffer, tableStream.byteOffset, tableStream.byteLength);
            const lcb = tView.getUint32(clxPos + 1, true);
            const numPieces = (lcb - 4) / 12;
            const cps = [];
            for (let p = 0; p <= numPieces; p++) {
              cps.push(tView.getUint32(clxPos + 5 + p * 4, true));
            }
            const pcdOffset = clxPos + 5 + (numPieces + 1) * 4;
            let fullText = "";
            for (let p = 0; p < numPieces; p++) {
              const fc = tView.getUint32(pcdOffset + p * 8 + 2, true);
              const isAnsi = (fc & 1073741824) !== 0;
              const realFc = isAnsi ? (fc & ~1073741824) / 2 : fc;
              const len = cps[p + 1] - cps[p];
              if (isAnsi) {
                fullText += this.decodeCp1251(wordStream.subarray(realFc, realFc + len));
              } else {
                fullText += new TextDecoder("utf-16le").decode(wordStream.subarray(realFc, realFc + len * 2));
              }
            }
            if (fullText && fullText.trim().length > 20) {
              return fullText;
            }
            break;
          } else {
            break;
          }
        }
      } catch (err) {
        console.warn("Piece table parse error:", err);
      }
    }
    const fcMin = view.getUint32(24, true);
    if (fcMin < wordStream.length) {
      const rawSlice = wordStream.subarray(fcMin);
      const u16Text = new TextDecoder("utf-16le").decode(rawSlice);
      if (this.isCleanText(u16Text)) {
        return u16Text;
      }
      const cp1251 = this.decodeCp1251(rawSlice);
      if (this.isCleanText(cp1251)) {
        return cp1251;
      }
    }
    return "";
  }
  /**
   * High-precision extractor that scans for Unicode (UTF-16LE) and Windows-1251 text sequences
   */
  extractTextRuns() {
    const lines = [];
    const fullUtf16 = new TextDecoder("utf-16le").decode(this.data);
    const regex = /([\u0400-\u04FF\u0020-\u007E\t\r\n«»—–\d.,:;!?()\[\]\/\\+=*<>%№"-]{4,})/g;
    let match;
    while ((match = regex.exec(fullUtf16)) !== null) {
      let str = match[1].trim();
      if (str.length > 5 && !str.startsWith("Microsoft") && !str.startsWith("Word.Picture") && !str.startsWith("bjbj") && !str.includes("CompObj") && this.isCleanText(str)) {
        str = str.replace(/[\x00-\x08\x0B\x0E-\x1F]/g, "");
        if (str.length > 3) {
          lines.push(str);
        }
      }
    }
    if (lines.length < 3) {
      const cp1251Text = this.decodeCp1251(this.data);
      const cpMatches = cp1251Text.match(/([\u0400-\u04FF\u0020-\u007E«»—–\d.,:;!?()\[\]]{5,})/g);
      if (cpMatches) {
        for (const m of cpMatches) {
          if (this.isCleanText(m)) lines.push(m.trim());
        }
      }
    }
    return lines.join("\n\n");
  }
  isCleanText(str) {
    if (!str || str.length < 5) return false;
    let valid = 0;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c >= 1024 && c <= 1279 || c >= 32 && c <= 126 || c === 10 || c === 13 || c === 9 || c === 171 || c === 187 || c === 8211 || c === 8212) {
        valid++;
      }
    }
    return valid / str.length >= 0.85;
  }
  buildStructuredDoc(rawText, error) {
    const rawPageChunks = rawText.split("\f");
    const pages = [];
    const allParagraphs = [];
    for (let pageIdx = 0; pageIdx < rawPageChunks.length; pageIdx++) {
      const chunk = rawPageChunks[pageIdx];
      const rawLines = chunk.split(/\r\n|\r|\n/);
      const pageParagraphs = [];
      let currentTableRows = [];
      const isTitlePage = pageIdx === 0 && /(?:Пенза|Москва|Санкт-Петербург|20\d\d)/i.test(chunk);
      for (let line of rawLines) {
        line = line.trim();
        if (!line) continue;
        if (line.includes("\x07") || line.includes("	") && line.split("	").length >= 3) {
          const cells = (line.includes("\x07") ? line.split("\x07") : line.split("	")).map((c) => c.trim()).filter((c) => c.length > 0);
          if (cells.length > 1) {
            currentTableRows.push(cells);
            continue;
          }
        } else if (currentTableRows.length > 0) {
          pageParagraphs.push({ type: "table", tableData: currentTableRows });
          allParagraphs.push({ type: "table", tableData: currentTableRows });
          currentTableRows = [];
        }
        let para;
        if (line.length < 90 && /^(Лабораторная работа|Раздел|Глава|Цель работы|Задание|Введение|Выводы)/i.test(line)) {
          para = { type: "heading1", text: line, style: { bold: true, align: "center" } };
        } else if (line.length < 110 && /^(\d+\.|\d+\.\d+|Часть \d+)/i.test(line)) {
          para = { type: "heading2", text: line, style: { bold: true, align: "left" } };
        } else {
          const align = isTitlePage ? "center" : "left";
          para = { type: "paragraph", text: line, style: { align } };
        }
        pageParagraphs.push(para);
        allParagraphs.push(para);
      }
      if (currentTableRows.length > 0) {
        pageParagraphs.push({ type: "table", tableData: currentTableRows });
        allParagraphs.push({ type: "table", tableData: currentTableRows });
      }
      if (pageParagraphs.length > 0) {
        let currentSheetParas = [];
        let currentChars = 0;
        const CHARS_PER_SHEET = 2200;
        for (const p of pageParagraphs) {
          const len = p.text ? p.text.length : 200;
          if (currentChars + len > CHARS_PER_SHEET && currentSheetParas.length > 0) {
            pages.push({
              pageNumber: pages.length + 1,
              paragraphs: currentSheetParas
            });
            currentSheetParas = [p];
            currentChars = len;
          } else {
            currentSheetParas.push(p);
            currentChars += len;
          }
        }
        if (currentSheetParas.length > 0) {
          pages.push({
            pageNumber: pages.length + 1,
            paragraphs: currentSheetParas
          });
        }
      }
    }
    if (pages.length === 0) {
      pages.push({ pageNumber: 1, paragraphs: allParagraphs });
    }
    const totalChars = allParagraphs.reduce((sum, p) => sum + (p.text?.length || 0), 0);
    return {
      success: true,
      format: "doc-binary",
      title: allParagraphs.find((p) => p.type === "heading1")?.text,
      paragraphs: allParagraphs,
      pages,
      meta: {
        totalCharacters: totalChars,
        estimatedPages: pages.length,
        hasTables: allParagraphs.some((p) => p.type === "table"),
        isEncrypted: false
      },
      error
    };
  }
  decodeCp1251(bytes) {
    let result = "";
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b < 128) {
        result += String.fromCharCode(b);
      } else if (b >= 192 && b <= 255) {
        result += String.fromCharCode(1040 + (b - 192));
      } else if (b === 168) {
        result += "\u0401";
      } else if (b === 184) {
        result += "\u0451";
      } else if (b === 171) {
        result += "\xAB";
      } else if (b === 187) {
        result += "\xBB";
      } else if (b === 150) {
        result += "\u2013";
      } else if (b === 151) {
        result += "\u2014";
      } else {
        result += String.fromCharCode(b);
      }
    }
    return result;
  }
};

// src/providers/wordEditorProvider.ts
var WordCustomEditorProvider = class _WordCustomEditorProvider {
  constructor(context) {
    this.context = context;
  }
  static viewType = "wordViewer.preview";
  static register(context) {
    const provider = new _WordCustomEditorProvider(context);
    const providerRegistration = vscode.window.registerCustomEditorProvider(
      _WordCustomEditorProvider.viewType,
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
  async openCustomDocument(uri, _openContext, _token) {
    return { uri, dispose: () => {
    } };
  }
  async resolveCustomEditor(document, webviewPanel, _token) {
    const webview = webviewPanel.webview;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.context.extensionUri, "media")
      ]
    };
    const filename = document.uri.path.split("/").pop() || "document";
    const disposables = [];
    let disposed = false;
    let loadSeq = 0;
    let reloadTimer;
    const post = (message) => {
      if (!disposed) {
        void webview.postMessage(message);
      }
    };
    const sendDocumentData = async () => {
      const seq = ++loadSeq;
      try {
        const stat = await vscode.workspace.fs.stat(document.uri);
        if (stat.size > MAX_FILE_BYTES) {
          post({
            type: "error",
            message: `\u0424\u0430\u0439\u043B \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u0431\u043E\u043B\u044C\u0448\u043E\u0439 \u0434\u043B\u044F \u043F\u0440\u043E\u0441\u043C\u043E\u0442\u0440\u0430 (${Math.round(stat.size / 1048576)} \u041C\u0411).`
          });
          return;
        }
        const fileData = await vscode.workspace.fs.readFile(document.uri);
        if (seq !== loadSeq) {
          return;
        }
        if (DocBinaryParser.isOle2(fileData)) {
          const parser = new DocBinaryParser(fileData);
          const protection = detectProtection(parser.extractStreams());
          if (protection) {
            post({ type: "error", message: protection });
            return;
          }
          post({ type: "loadDocData", filename, parsedResult: parser.parse() });
        } else if (looksLikeRtf(fileData)) {
          post({
            type: "error",
            message: "\u042D\u0442\u043E RTF-\u0444\u0430\u0439\u043B \u0441 \u0440\u0430\u0441\u0448\u0438\u0440\u0435\u043D\u0438\u0435\u043C Word. \u0412\u0441\u0442\u0440\u043E\u0435\u043D\u043D\u044B\u0439 \u043F\u0440\u043E\u0441\u043C\u043E\u0442\u0440 \u0435\u0433\u043E \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442."
          });
        } else {
          post({
            type: "loadDocxData",
            filename,
            data: Buffer.from(fileData).toString("base64"),
            isBase64: true
          });
        }
      } catch (err) {
        post({
          type: "error",
          message: `\u041E\u0448\u0438\u0431\u043A\u0430 \u0447\u0442\u0435\u043D\u0438\u044F \u0444\u0430\u0439\u043B\u0430: ${err?.message || err}`
        });
      }
    };
    disposables.push(
      webview.onDidReceiveMessage(async (message) => {
        switch (message?.type) {
          case "webviewReady":
            await sendDocumentData();
            break;
          case "openInSystem":
            await openInSystemApp(document.uri);
            break;
          case "showError":
            vscode.window.showErrorMessage(String(message.message));
            break;
        }
      })
    );
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.joinPath(document.uri, ".."), "*")
    );
    const scheduleReload = (uri) => {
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
  getHtmlForWebview(webview, documentUri) {
    const jszipUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "media", "jszip.min.js")
    );
    const docxPreviewUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "media", "docx-preview.min.js")
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "media", "viewer.css")
    );
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "media", "viewer.js")
    );
    const filename = escapeHtml(documentUri.path.split("/").pop() || "Word Document");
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
                <button class="tool-btn" id="btn-prev-page" title="\u041F\u0440\u0435\u0434\u044B\u0434\u0443\u0449\u0430\u044F \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430 (PageUp)">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M11 3L5 8l6 5V3z"/>
                    </svg>
                </button>
                <div class="page-counter">
                    <span>\u0421\u0442\u0440.</span>
                    <input type="number" id="current-page-input" value="1" min="1" max="1" />
                    <span>\u0438\u0437 <span id="total-pages-span">1</span></span>
                </div>
                <button class="tool-btn" id="btn-next-page" title="\u0421\u043B\u0435\u0434\u0443\u044E\u0449\u0430\u044F \u0441\u0442\u0440\u0430\u043D\u0438\u0446\u0430 (PageDown)">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M5 3l6 5-6 5V3z"/>
                    </svg>
                </button>
            </div>

            <!-- Zoom and Actions -->
            <div class="toolbar-group toolbar-right">
                <!-- Search Button -->
                <button class="tool-btn" id="btn-search" title="\u041F\u043E\u0438\u0441\u043A \u043F\u043E \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0443 (Ctrl+F)">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001c.03.04.062.078.098.115l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85a1.007 1.007 0 0 0-.115-.1zM12 6.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z"/>
                    </svg>
                </button>

                <div class="toolbar-divider"></div>

                <!-- Zoom Controls -->
                <button class="tool-btn" id="btn-zoom-out" title="\u0423\u043C\u0435\u043D\u044C\u0448\u0438\u0442\u044C (Ctrl + -)">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M4 8a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 0 1h-7A.5.5 0 0 1 4 8z"/>
                    </svg>
                </button>
                <span class="zoom-text" id="zoom-text">100%</span>
                <button class="tool-btn" id="btn-zoom-in" title="\u0423\u0432\u0435\u043B\u0438\u0447\u0438\u0442\u044C (Ctrl + +)">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M8 4a.5.5 0 0 1 .5.5v3h3a.5.5 0 0 1 0 1h-3v3a.5.5 0 0 1-1 0v-3h-3a.5.5 0 0 1 0-1h3v-3A.5.5 0 0 1 8 4z"/>
                    </svg>
                </button>
                <button class="tool-btn" id="btn-fit-width" title="\u041F\u043E \u0448\u0438\u0440\u0438\u043D\u0435 \u043E\u043A\u043D\u0430">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M1.5 2a.5.5 0 0 0-.5.5v11a.5.5 0 0 0 1 0V3h12v10.5a.5.5 0 0 0 1 0v-11a.5.5 0 0 0-.5-.5h-13z"/>
                        <path d="M5.5 8l2.5-2.5V7h2V5.5L12.5 8 10 10.5V9H8v1.5L5.5 8z"/>
                    </svg>
                </button>

                <div class="toolbar-divider"></div>

                <!-- Theme Toggle -->
                <button class="tool-btn" id="btn-theme-toggle" title="\u041F\u0435\u0440\u0435\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u0442\u0435\u043C\u043D\u044B\u0439 \u0440\u0435\u0436\u0438\u043C \u043B\u0438\u0441\u0442\u0430">
                    <svg id="icon-moon" viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M6 .278a.768.768 0 0 1 .08.858 7.208 7.208 0 0 0-.878 3.46c0 4.021 3.278 7.277 7.318 7.277.527 0 1.04-.055 1.533-.16a.787.787 0 0 1 .81.316.733.733 0 0 1-.031.893A8.349 8.349 0 0 1 8.344 16C3.734 16 0 12.286 0 7.71 0 4.266 2.114 1.312 5.124.06A.752.752 0 0 1 6 .278z"/>
                    </svg>
                </button>

                <!-- Open in external app -->
                <button class="tool-btn" id="btn-open-system" title="\u041E\u0442\u043A\u0440\u044B\u0442\u044C \u0432 \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u043E\u043C \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0438 Word">
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor">
                        <path d="M8.636 3.5a.5.5 0 0 0-.5-.5H1.5A1.5 1.5 0 0 0 0 4.5v10A1.5 1.5 0 0 0 1.5 16h10a1.5 1.5 0 0 0 1.5-1.5V7.864a.5.5 0 0 0-1 0V14.5a.5.5 0 0 1-.5.5h-10a.5.5 0 0 1-.5-.5v-10a.5.5 0 0 1 .5-.5h6.636a.5.5 0 0 0 .5-.5z"/>
                        <path d="M16 .5a.5.5 0 0 0-.5-.5h-5a.5.5 0 0 0 0 1h3.793L6.146 9.146a.5.5 0 1 0 .708.708L15 1.707V5.5a.5.5 0 0 0 1 0v-5z"/>
                    </svg>
                </button>
            </div>
        </header>

        <!-- Search Bar Overlay (Ctrl+F) -->
        <div id="search-overlay" class="search-overlay hidden">
            <input type="text" id="search-input" placeholder="\u041F\u043E\u0438\u0441\u043A \u0432 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0435..." />
            <span id="search-results-count">0 / 0</span>
            <button class="search-btn" id="search-prev" title="\u041F\u0440\u0435\u0434\u044B\u0434\u0443\u0449\u0435\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0435\u043D\u0438\u0435 (Shift+Enter)">\u25B2</button>
            <button class="search-btn" id="search-next" title="\u0421\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0435\u043D\u0438\u0435 (Enter)">\u25BC</button>
            <button class="search-btn" id="search-close" title="\u0417\u0430\u043A\u0440\u044B\u0442\u044C (Esc)">\u2715</button>
        </div>

        <!-- Document Viewer Body -->
        <main id="document-viewport">
            <div id="document-scaler">
                <div id="document-content">
                    <div class="loading-state">
                        <div class="spinner"></div>
                        <p>\u0417\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0430...</p>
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
};
var MAX_FILE_BYTES = 150 * 1024 * 1024;
function escapeHtml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function looksLikeRtf(bytes) {
  return bytes.length > 5 && bytes[0] === 123 && bytes[1] === 92 && bytes[2] === 114 && bytes[3] === 116 && bytes[4] === 102;
}
function detectProtection(streams) {
  if (streams["EncryptedPackage"] || streams["EncryptionInfo"]) {
    return "\u0414\u043E\u043A\u0443\u043C\u0435\u043D\u0442 \u0437\u0430\u0449\u0438\u0449\u0451\u043D \u043F\u0430\u0440\u043E\u043B\u0435\u043C. \u041E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 \u0435\u0433\u043E \u0432\u043E \u0432\u043D\u0435\u0448\u043D\u0435\u043C \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0438.";
  }
  const word = streams["WordDocument"];
  if (word && word.length > 11) {
    const flags = word[10] | word[11] << 8;
    if (flags & 256) {
      return "\u0414\u043E\u043A\u0443\u043C\u0435\u043D\u0442 .doc \u0437\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D. \u041E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 \u0435\u0433\u043E \u0432\u043E \u0432\u043D\u0435\u0448\u043D\u0435\u043C \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0438.";
    }
  }
  return void 0;
}
async function openInSystemApp(uri) {
  if (vscode.env.remoteName) {
    vscode.window.showWarningMessage(
      "\u0412 \u0443\u0434\u0430\u043B\u0451\u043D\u043D\u043E\u043C \u043E\u043A\u0440\u0443\u0436\u0435\u043D\u0438\u0438 (SSH/WSL/\u043A\u043E\u043D\u0442\u0435\u0439\u043D\u0435\u0440) \u0444\u0430\u0439\u043B \u043D\u0435\u043B\u044C\u0437\u044F \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u0432 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0438 \u043D\u0430 \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0439 \u043C\u0430\u0448\u0438\u043D\u0435."
    );
    return;
  }
  try {
    await vscode.env.openExternal(uri);
  } catch (e) {
    vscode.window.showErrorMessage(`\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u0442\u043A\u0440\u044B\u0442\u044C \u0432 \u0441\u0438\u0441\u0442\u0435\u043C\u043D\u043E\u043C \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0438: ${e?.message}`);
  }
}
function getNonce() {
  let text = "";
  const possible = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}

// src/extension.ts
function getActiveDocumentUri() {
  const input = vscode2.window.tabGroups.activeTabGroup.activeTab?.input;
  if (input instanceof vscode2.TabInputCustom || input instanceof vscode2.TabInputText) {
    return input.uri;
  }
  return vscode2.window.activeTextEditor?.document.uri;
}
function activate(context) {
  context.subscriptions.push(WordCustomEditorProvider.register(context));
  context.subscriptions.push(
    vscode2.commands.registerCommand("wordViewer.openInWord", async (uri) => {
      const targetUri = uri ?? getActiveDocumentUri();
      if (targetUri) {
        await openInSystemApp(targetUri);
      } else {
        vscode2.window.showInformationMessage("\u041F\u043E\u0436\u0430\u043B\u0443\u0439\u0441\u0442\u0430, \u0432\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0444\u0430\u0439\u043B \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0430 \u0434\u043B\u044F \u043E\u0442\u043A\u0440\u044B\u0442\u0438\u044F.");
      }
    })
  );
}
function deactivate() {
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  activate,
  deactivate
});
//# sourceMappingURL=extension.js.map
