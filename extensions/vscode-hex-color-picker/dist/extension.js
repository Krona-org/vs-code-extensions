"use strict";

const vscode = require("vscode");

// Matches quoted or bare HEX colors (#RRGGBB, #AARRGGBB / #RRGGBBAA, #RGB)
// and Qt.rgba(r, g, b, a) expressions
const COLOR_TOKEN_REGEX = /(["'])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3}))\1|(?<![0-9A-Za-z_"'])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b)|\bQt\.rgba\(\s*([0-9]*\.?[0-9]+)\s*,\s*([0-9]*\.?[0-9]+)\s*,\s*([0-9]*\.?[0-9]+)\s*(?:,\s*([0-9]*\.?[0-9]+)\s*)?\)/g;

const BUILTIN_COLOR_LANGUAGES = new Set([
	"css",
	"less",
	"scss",
	"postcss",
	"html"
]);

const DEFAULT_CUSTOM_COLORS = [
	{ name: "App Background", color: "#12141A" },
	{ name: "Card Surface", color: "#1B1F2A" },
	{ name: "Primary Blue", color: "#3BB2F6" },
	{ name: "Online Green", color: "#22C55E" },
	{ name: "Text Primary", color: "#E2E8F0" },
	{ name: "Text Muted", color: "#94A3B8" },
	{ name: "Accent Sky", color: "#60A5FA" },
	{ name: "Frost Emerald", color: "#52B788" }
];

function getConfig() {
	const cfg = vscode.workspace.getConfiguration("hexColorPicker");
	return {
		defaultColor: cfg.get("defaultColor", "#1B1F2A"),
		uppercase: cfg.get("uppercase", true),
		alphaPosition: cfg.get("alphaPosition", "prefix"),
		wrapInQuotes: cfg.get("wrapInQuotes", true),
		customColors: cfg.get("customColors", DEFAULT_CUSTOM_COLORS),
		customPalettes: cfg.get("customPalettes", {})
	};
}

function clamp(val, min, max) {
	return Math.max(min, Math.min(max, val));
}

function parseHexToRgba255(hexText, alphaPosition) {
	if (!hexText || typeof hexText !== "string") return null;
	const raw = hexText.trim().replace(/^["']|["']$/g, "").replace(/^#/, "");
	let r = 0, g = 0, b = 0, a = 255;

	if (raw.length === 3) {
		r = parseInt(raw[0] + raw[0], 16);
		g = parseInt(raw[1] + raw[1], 16);
		b = parseInt(raw[2] + raw[2], 16);
	} else if (raw.length === 6) {
		r = parseInt(raw.slice(0, 2), 16);
		g = parseInt(raw.slice(2, 4), 16);
		b = parseInt(raw.slice(4, 6), 16);
	} else if (raw.length === 8) {
		if (alphaPosition === "suffix") {
			r = parseInt(raw.slice(0, 2), 16);
			g = parseInt(raw.slice(2, 4), 16);
			b = parseInt(raw.slice(4, 6), 16);
			a = parseInt(raw.slice(6, 8), 16);
		} else {
			a = parseInt(raw.slice(0, 2), 16);
			r = parseInt(raw.slice(2, 4), 16);
			g = parseInt(raw.slice(4, 6), 16);
			b = parseInt(raw.slice(6, 8), 16);
		}
	} else {
		return null;
	}

	if ([r, g, b, a].some((n) => Number.isNaN(n))) {
		return null;
	}

	return { r, g, b, a };
}

function parseHexToColor(hexText, alphaPosition) {
	const rgba = parseHexToRgba255(hexText, alphaPosition);
	if (!rgba) {
		return null;
	}
	return new vscode.Color(rgba.r / 255, rgba.g / 255, rgba.b / 255, rgba.a / 255);
}

function toHexByte255(byteVal) {
	const clamped = clamp(Math.round(byteVal), 0, 255);
	return clamped.toString(16).padStart(2, "0");
}

function formatRgba255ToHex(r, g, b, a, uppercase, alphaPosition) {
	const rHex = toHexByte255(r);
	const gHex = toHexByte255(g);
	const bHex = toHexByte255(b);
	const aByte = clamp(Math.round(a), 0, 255);

	let hex;
	if (aByte < 255) {
		const aHex = toHexByte255(aByte);
		hex = alphaPosition === "suffix"
			? `#${rHex}${gHex}${bHex}${aHex}`
			: `#${aHex}${rHex}${gHex}${bHex}`;
	} else {
		hex = `#${rHex}${gHex}${bHex}`;
	}

	return uppercase ? hex.toUpperCase() : hex.toLowerCase();
}

function formatColorToHex(color, uppercase, alphaPosition) {
	return formatRgba255ToHex(
		color.red * 255,
		color.green * 255,
		color.blue * 255,
		color.alpha * 255,
		uppercase,
		alphaPosition
	);
}

function formatFloat(val0to1) {
	const rounded = Math.round(clamp(val0to1, 0, 1) * 100) / 100;
	return Number(rounded.toFixed(2)).toString();
}

function formatColorToQtRgba(color) {
	const r = formatFloat(color.red);
	const g = formatFloat(color.green);
	const b = formatFloat(color.blue);
	const a = formatFloat(color.alpha);
	return `Qt.rgba(${r}, ${g}, ${b}, ${a})`;
}

function parseColorTokenMatch(match, alphaPosition) {
	if (match[2]) {
		const color = parseHexToColor(match[2], alphaPosition);
		if (!color) return null;
		return {
			color,
			format: "quoted",
			quote: match[1]
		};
	}
	if (match[3]) {
		const color = parseHexToColor(match[3], alphaPosition);
		if (!color) return null;
		return {
			color,
			format: "bare",
			quote: '"'
		};
	}
	if (match[4] !== undefined) {
		const r = clamp(parseFloat(match[4]), 0, 1);
		const g = clamp(parseFloat(match[5]), 0, 1);
		const b = clamp(parseFloat(match[6]), 0, 1);
		const a = match[7] !== undefined ? clamp(parseFloat(match[7]), 0, 1) : 1;
		if ([r, g, b, a].some((n) => Number.isNaN(n))) return null;
		return {
			color: new vscode.Color(r, g, b, a),
			format: "qtrgba",
			quote: '"'
		};
	}
	return null;
}

class HexDocumentColorProvider {
	provideDocumentColors(document, token) {
		if (BUILTIN_COLOR_LANGUAGES.has(document.languageId)) {
			return [];
		}

		const { alphaPosition } = getConfig();
		const text = document.getText();
		const results = [];

		COLOR_TOKEN_REGEX.lastIndex = 0;
		let match;
		while ((match = COLOR_TOKEN_REGEX.exec(text)) !== null) {
			if (token && token.isCancellationRequested) {
				break;
			}
			const parsed = parseColorTokenMatch(match, alphaPosition);
			if (!parsed) {
				continue;
			}
			const startPos = document.positionAt(match.index);
			const endPos = document.positionAt(match.index + match[0].length);
			results.push(new vscode.ColorInformation(new vscode.Range(startPos, endPos), parsed.color));
		}

		return results;
	}

	provideColorPresentations(color, context) {
		const { uppercase, alphaPosition } = getConfig();
		const hexBare = formatColorToHex(color, uppercase, alphaPosition);
		const hexQuoted = `"${hexBare}"`;
		const qtRgba = formatColorToQtRgba(color);

		const existingText = context.document.getText(context.range).trim();

		let orderedLabels;
		if (existingText.startsWith("Qt.rgba")) {
			orderedLabels = [qtRgba, hexQuoted, hexBare];
		} else if (existingText.startsWith("#")) {
			orderedLabels = [hexBare, hexQuoted, qtRgba];
		} else {
			orderedLabels = [hexQuoted, qtRgba, hexBare];
		}

		return orderedLabels.map((label) => {
			const p = new vscode.ColorPresentation(label);
			p.textEdit = vscode.TextEdit.replace(context.range, label);
			return p;
		});
	}
}

function findColorTokenAtCursor(document, lineIndex, cursorCharacter, alphaPosition) {
	const lineText = document.lineAt(lineIndex).text;
	COLOR_TOKEN_REGEX.lastIndex = 0;
	let match;
	while ((match = COLOR_TOKEN_REGEX.exec(lineText)) !== null) {
		const fullStart = match.index;
		const fullEnd = match.index + match[0].length;
		if (cursorCharacter >= fullStart && cursorCharacter <= fullEnd) {
			const parsed = parseColorTokenMatch(match, alphaPosition);
			if (!parsed) continue;
			return {
				range: new vscode.Range(
					new vscode.Position(lineIndex, fullStart),
					new vscode.Position(lineIndex, fullEnd)
				),
				fullStart,
				fullEnd,
				text: match[0],
				color: parsed.color,
				format: parsed.format
			};
		}
	}
	return null;
}

function collectDocumentColors(document, uppercase, alphaPosition) {
	if (!document) return [];
	const text = document.getText();
	const seen = new Set();
	const colors = [];

	COLOR_TOKEN_REGEX.lastIndex = 0;
	let match;
	while ((match = COLOR_TOKEN_REGEX.exec(text)) !== null) {
		const parsed = parseColorTokenMatch(match, alphaPosition);
		if (!parsed) continue;
		const hex = formatColorToHex(parsed.color, uppercase, alphaPosition);
		if (!seen.has(hex)) {
			seen.add(hex);
			colors.push({
				hex,
				r: Math.round(parsed.color.red * 255),
				g: Math.round(parsed.color.green * 255),
				b: Math.round(parsed.color.blue * 255),
				a: Math.round(parsed.color.alpha * 255)
			});
		}
		if (colors.length >= 32) break;
	}
	return colors;
}

function normalizeCustomColors(rawList, uppercase, alphaPosition) {
	if (!Array.isArray(rawList)) return [];
	const out = [];
	for (const item of rawList) {
		if (typeof item === "string") {
			const c = parseHexToColor(item, alphaPosition);
			if (c) {
				const hex = formatColorToHex(c, uppercase, alphaPosition);
				out.push({ name: hex, color: hex });
			}
		} else if (item && typeof item === "object" && typeof item.color === "string") {
			const c = parseHexToColor(item.color, alphaPosition);
			if (c) {
				const hex = formatColorToHex(c, uppercase, alphaPosition);
				out.push({ name: item.name || hex, color: hex });
			}
		}
	}
	return out;
}

function isPositionInsideQuotes(lineText, col) {
	const charBefore = col > 0 ? lineText[col - 1] : "";
	const charAfter = col < lineText.length ? lineText[col] : "";
	if ((charBefore === '"' && charAfter === '"') || (charBefore === "'" && charAfter === "'")) {
		return { inside: true, quote: charBefore };
	}
	return { inside: false, quote: "" };
}

async function ensureColorTokenAtCursor(editor) {
	const document = editor.document;
	const selection = editor.selection;
	const cfg = getConfig();

	let rawHex = (cfg.defaultColor || "#1B1F2A").trim();
	if (!rawHex.startsWith("#")) {
		rawHex = "#" + rawHex;
	}
	rawHex = cfg.uppercase ? rawHex.toUpperCase() : rawHex.toLowerCase();

	const cursorPos = selection.active;
	const existing = findColorTokenAtCursor(document, cursorPos.line, cursorPos.character, cfg.alphaPosition);

	if (existing && (selection.isEmpty || (
		selection.start.line === cursorPos.line &&
		selection.end.line === cursorPos.line &&
		selection.start.character >= existing.fullStart &&
		selection.end.character <= existing.fullEnd
	))) {
		const formattedHex = formatColorToHex(existing.color, cfg.uppercase, cfg.alphaPosition);
		if (existing.format === "quoted" && existing.text !== `"${formattedHex}"`) {
			const upgraded = `"${formattedHex}"`;
			await editor.edit((eb) => {
				eb.replace(existing.range, upgraded);
			}, { undoStopBefore: true, undoStopAfter: true });
			const newRange = new vscode.Range(
				existing.range.start,
				new vscode.Position(existing.range.start.line, existing.range.start.character + upgraded.length)
			);
			const insidePos = new vscode.Position(newRange.start.line, newRange.start.character + 2);
			editor.selection = new vscode.Selection(insidePos, insidePos);
			return {
				editor,
				range: newRange,
				color: existing.color,
				format: "quoted"
			};
		}

		const offset = existing.format === "quoted" ? 2 : 1;
		const insidePos = new vscode.Position(existing.range.start.line, existing.range.start.character + offset);
		editor.selection = new vscode.Selection(insidePos, insidePos);
		return {
			editor,
			range: existing.range,
			color: existing.color,
			format: existing.format
		};
	}

	const insertPos = selection.start;
	const lineText = document.lineAt(insertPos.line).text;
	const quoteCheck = isPositionInsideQuotes(lineText, insertPos.character);

	let textToInsert;
	let tokenStartCol = insertPos.character;
	let tokenLength;
	let format = "quoted";

	if (quoteCheck.inside) {
		const replaceRange = new vscode.Range(
			new vscode.Position(insertPos.line, insertPos.character - 1),
			new vscode.Position(selection.end.line, selection.end.character + 1)
		);
		textToInsert = `"${rawHex}"`;
		tokenStartCol = insertPos.character - 1;
		tokenLength = textToInsert.length;
		await editor.edit((eb) => {
			eb.replace(replaceRange, textToInsert);
		}, { undoStopBefore: true, undoStopAfter: true });
	} else {
		const shouldWrap = cfg.wrapInQuotes;
		textToInsert = shouldWrap ? `"${rawHex}"` : rawHex;
		format = shouldWrap ? "quoted" : "bare";
		tokenLength = textToInsert.length;
		await editor.edit((eb) => {
			if (selection.isEmpty) {
				eb.insert(insertPos, textToInsert);
			} else {
				eb.replace(selection, textToInsert);
			}
		}, { undoStopBefore: true, undoStopAfter: true });
	}

	const range = new vscode.Range(
		new vscode.Position(insertPos.line, tokenStartCol),
		new vscode.Position(insertPos.line, tokenStartCol + tokenLength)
	);
	const cursorOffset = format === "quoted" ? 2 : 1;
	const newCursorPos = new vscode.Position(insertPos.line, tokenStartCol + cursorOffset);
	editor.selection = new vscode.Selection(newCursorPos, newCursorPos);

	const defaultParsed = parseHexToColor(rawHex, cfg.alphaPosition) || new vscode.Color(0.106, 0.122, 0.165, 1);

	return {
		editor,
		range,
		color: defaultParsed,
		format
	};
}

class HexColorStudioPanel {
	static currentPanel = null;

	static createOrShow(context, targetInfo) {
		if (HexColorStudioPanel.currentPanel) {
			HexColorStudioPanel.currentPanel.bindTarget(targetInfo);
			HexColorStudioPanel.currentPanel.panel.reveal(vscode.ViewColumn.Beside, true);
			return;
		}

		const panel = vscode.window.createWebviewPanel(
			"hexColorStudio",
			"HEX Color Studio",
			{
				viewColumn: vscode.ViewColumn.Beside,
				preserveFocus: true
			},
			{
				enableScripts: true,
				retainContextWhenHidden: true
			}
		);

		HexColorStudioPanel.currentPanel = new HexColorStudioPanel(panel, context, targetInfo);
	}

	constructor(panel, context, targetInfo) {
		this.panel = panel;
		this.context = context;
		this.targetEditor = null;
		this.targetUri = null;
		this.targetRange = null;
		this.targetFormat = "quoted";
		this.isApplyingEdit = false;
		this.editQueue = Promise.resolve();
		this.disposables = [];

		this.panel.webview.html = this.getWebviewHtml();

		this.panel.webview.onDidReceiveMessage(
			(msg) => this.handleMessage(msg),
			null,
			this.disposables
		);

		vscode.window.onDidChangeTextEditorSelection(
			(e) => this.handleSelectionChange(e),
			null,
			this.disposables
		);

		vscode.workspace.onDidChangeConfiguration(
			(e) => {
				if (e.affectsConfiguration("hexColorPicker")) {
					this.refreshPalettesInWebview();
				}
			},
			null,
			this.disposables
		);

		this.panel.onDidDispose(
			() => this.dispose(),
			null,
			this.disposables
		);

		this.bindTarget(targetInfo);
	}

	bindTarget(targetInfo) {
		if (!targetInfo || !targetInfo.editor) return;
		this.targetEditor = targetInfo.editor;
		this.targetUri = targetInfo.editor.document.uri;
		this.targetRange = targetInfo.range;
		this.targetFormat = targetInfo.format || "quoted";
		this.sendStateToWebview(targetInfo.color);
	}

	handleSelectionChange(event) {
		if (this.isApplyingEdit) return;
		const editor = event.textEditor;
		if (!editor || editor.document.uri.scheme === "output") return;

		const sel = editor.selection;
		if (!sel.isEmpty) return;

		const cfg = getConfig();
		const found = findColorTokenAtCursor(
			editor.document,
			sel.active.line,
			sel.active.character,
			cfg.alphaPosition
		);

		if (found) {
			this.targetEditor = editor;
			this.targetUri = editor.document.uri;
			this.targetRange = found.range;
			this.targetFormat = found.format;
			this.sendStateToWebview(found.color);
		}
	}

	getRecentColors() {
		return this.context.globalState.get("hexColorStudio.recentColors", [
			"#1B1F2A",
			"#12141A",
			"#3BB2F6",
			"#22C55E",
			"#E2E8F0",
			"#94A3B8",
			"#60A5FA",
			"#52B788"
		]);
	}

	async saveRecentColor(hex) {
		const list = this.getRecentColors().filter((c) => c.toUpperCase() !== hex.toUpperCase());
		list.unshift(hex.toUpperCase());
		if (list.length > 16) list.length = 16;
		await this.context.globalState.update("hexColorStudio.recentColors", list);
		return list;
	}

	refreshPalettesInWebview() {
		const cfg = getConfig();
		const doc = this.targetEditor ? this.targetEditor.document : null;
		const docColors = collectDocumentColors(doc, cfg.uppercase, cfg.alphaPosition);
		const recentColors = this.getRecentColors();
		const customColors = normalizeCustomColors(cfg.customColors, cfg.uppercase, cfg.alphaPosition);
		this.panel.webview.postMessage({
			type: "updatePalettes",
			recentColors,
			docColors,
			customColors,
			customPalettes: cfg.customPalettes || {}
		});
	}

	sendStateToWebview(color) {
		const cfg = getConfig();
		const doc = this.targetEditor ? this.targetEditor.document : null;
		const docColors = collectDocumentColors(doc, cfg.uppercase, cfg.alphaPosition);
		const recentColors = this.getRecentColors();
		const customColors = normalizeCustomColors(cfg.customColors, cfg.uppercase, cfg.alphaPosition);

		const r = clamp(Math.round(color.red * 255), 0, 255);
		const g = clamp(Math.round(color.green * 255), 0, 255);
		const b = clamp(Math.round(color.blue * 255), 0, 255);
		const a = clamp(Math.round(color.alpha * 255), 0, 255);
		const hex = formatRgba255ToHex(r, g, b, a, cfg.uppercase, cfg.alphaPosition);

		const targetLabel = doc
			? `${vscode.workspace.asRelativePath(doc.uri)} : стр. ${(this.targetRange ? this.targetRange.start.line + 1 : 1)}`
			: "Нет активного редактора";

		this.panel.webview.postMessage({
			type: "syncState",
			r,
			g,
			b,
			a,
			hex,
			format: this.targetFormat,
			alphaPosition: cfg.alphaPosition,
			uppercase: cfg.uppercase,
			docColors,
			recentColors,
			customColors,
			customPalettes: cfg.customPalettes || {},
			targetLabel
		});
	}

	formatOutputText(r, g, b, a, format) {
		const cfg = getConfig();
		const hexBare = formatRgba255ToHex(r, g, b, a, cfg.uppercase, cfg.alphaPosition);
		if (format === "qtrgba") {
			const c = new vscode.Color(r / 255, g / 255, b / 255, a / 255);
			return formatColorToQtRgba(c);
		}
		if (format === "bare") {
			return hexBare;
		}
		return `"${hexBare}"`;
	}

	async handleMessage(msg) {
		if (msg.type === "ready") {
			if (this.targetEditor && this.targetRange) {
				const cfg = getConfig();
				const found = findColorTokenAtCursor(
					this.targetEditor.document,
					this.targetRange.start.line,
					this.targetRange.start.character + 1,
					cfg.alphaPosition
				);
				const color = found ? found.color : (parseHexToColor(cfg.defaultColor, cfg.alphaPosition) || new vscode.Color(0.11, 0.12, 0.16, 1));
				this.sendStateToWebview(color);
			}
			return;
		}

		if (msg.type === "liveUpdateColor") {
			const { r, g, b, a, format, commitHistory, isDragStart, isDragEnd } = msg;
			if (format) {
				this.targetFormat = format;
			}
			this.editQueue = this.editQueue.then(() =>
				this.applyLiveColorToEditor(r, g, b, a, this.targetFormat, Boolean(isDragStart), Boolean(isDragEnd), Boolean(commitHistory))
			);
			return;
		}

		if (msg.type === "copyText") {
			vscode.env.clipboard.writeText(msg.text || "");
			vscode.window.setStatusBarMessage(`Скопировано в буфер: ${msg.text}`, 2500);
			return;
		}

		if (msg.type === "addCustomColor") {
			const cfg = vscode.workspace.getConfiguration("hexColorPicker");
			const settings = getConfig();
			const hex = (msg.hex || "#1B1F2A").toUpperCase();
			let name = (msg.name || "").trim();
			if (!name) {
				const input = await vscode.window.showInputBox({
					title: `Сохранить цвет ${hex} в settings.json`,
					prompt: "Введите название цвета (или оставьте пустым для сохранения HEX-кода)",
					placeHolder: "Например: Card Surface, Primary Accent...",
					value: hex
				});
				if (input === undefined) return;
				name = input.trim() || hex;
			}
			const list = normalizeCustomColors(settings.customColors, settings.uppercase, settings.alphaPosition);
			const existingIdx = list.findIndex((item) => item.color.toUpperCase() === hex);
			if (existingIdx >= 0) {
				list[existingIdx].name = name;
			} else {
				list.unshift({ name, color: hex });
			}
			await cfg.update("customColors", list, vscode.ConfigurationTarget.Global);
			vscode.window.setStatusBarMessage(`Цвет ${name} (${hex}) сохранен в settings.json`, 3000);
			this.refreshPalettesInWebview();
			return;
		}

		if (msg.type === "removeCustomColor") {
			const cfg = vscode.workspace.getConfiguration("hexColorPicker");
			const settings = getConfig();
			const hexToRemove = (msg.hex || "").toUpperCase();
			const list = normalizeCustomColors(settings.customColors, settings.uppercase, settings.alphaPosition)
				.filter((item) => item.color.toUpperCase() !== hexToRemove);
			await cfg.update("customColors", list, vscode.ConfigurationTarget.Global);
			vscode.window.setStatusBarMessage(`Цвет ${hexToRemove} удален из конфига`, 2500);
			this.refreshPalettesInWebview();
			return;
		}

		if (msg.type === "openColorSettings") {
			await vscode.commands.executeCommand("workbench.action.openSettingsJson", {
				revealSetting: { key: "hexColorPicker.customColors" }
			});
			return;
		}
	}

	async applyLiveColorToEditor(r, g, b, a, format, isDragStart, isDragEnd, commitHistory) {
		let editor = this.targetEditor;
		if (!editor || editor.document.isClosed) {
			editor = vscode.window.visibleTextEditors.find(
				(ed) => this.targetUri && ed.document.uri.toString() === this.targetUri.toString()
			) || vscode.window.activeTextEditor;
			if (!editor) return;
			this.targetEditor = editor;
		}

		if (!this.targetRange) return;

		const newText = this.formatOutputText(r, g, b, a, format);
		const currentText = editor.document.getText(this.targetRange);
		if (currentText === newText) {
			if (commitHistory) {
				const cfg = getConfig();
				const hex = formatRgba255ToHex(r, g, b, a, cfg.uppercase, cfg.alphaPosition);
				await this.saveRecentColor(hex);
				this.refreshPalettesInWebview();
			}
			return;
		}

		const startPos = this.targetRange.start;
		const oldRange = this.targetRange;
		const newEndPos = new vscode.Position(startPos.line, startPos.character + newText.length);
		const updatedRange = new vscode.Range(startPos, newEndPos);

		this.isApplyingEdit = true;
		try {
			const ok = await editor.edit(
				(eb) => {
					eb.replace(oldRange, newText);
				},
				{
					undoStopBefore: isDragStart,
					undoStopAfter: isDragEnd
				}
			);
			if (ok) {
				this.targetRange = updatedRange;
				const cursorOffset = format === "quoted" ? 2 : 1;
				const cursorCol = Math.min(startPos.character + cursorOffset, newEndPos.character);
				const pos = new vscode.Position(startPos.line, cursorCol);
				editor.selection = new vscode.Selection(pos, pos);
			}
		} finally {
			this.isApplyingEdit = false;
		}

		if (commitHistory) {
			const cfg = getConfig();
			const hex = formatRgba255ToHex(r, g, b, a, cfg.uppercase, cfg.alphaPosition);
			await this.saveRecentColor(hex);
			this.refreshPalettesInWebview();
		}
	}

	getWebviewHtml() {
		return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>HEX Color Studio</title>
<style>
	:root {
		--bg: var(--vscode-sideBar-background, var(--vscode-editor-background, #0D1017));
		--card: var(--vscode-editorWidget-background, #141923);
		--card-elevated: #1A212F;
		--border: var(--vscode-widget-border, rgba(255, 255, 255, 0.08));
		--border-strong: rgba(255, 255, 255, 0.16);
		--text: var(--vscode-editor-foreground, #E2E8F0);
		--muted: var(--vscode-descriptionForeground, #8A94A6);
		--accent: var(--vscode-focusBorder, #38BDF8);
		--input-bg: var(--vscode-input-background, #0B0E14);
		--checker-a: #1C222E;
		--danger: #F87171;
		--success: #34D399;
		--warn: #FBBF24;
	}
	* {
		box-sizing: border-box;
		user-select: none;
		-webkit-user-select: none;
	}
	::-webkit-scrollbar {
		width: 5px;
		height: 5px;
	}
	::-webkit-scrollbar-track {
		background: transparent;
	}
	::-webkit-scrollbar-thumb {
		background: rgba(255, 255, 255, 0.16);
		border-radius: 999px;
	}
	::-webkit-scrollbar-thumb:hover {
		background: rgba(255, 255, 255, 0.3);
	}
	body {
		margin: 0;
		padding: 10px;
		background: var(--bg);
		color: var(--text);
		font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
		font-size: 12px;
		line-height: 1.35;
	}
	.studio {
		max-width: 356px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	/* Status Bar */
	.status-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 5px 10px;
		background: var(--card);
		border: 1px solid var(--border);
		border-radius: 8px;
	}
	.target-info {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	.target-icon {
		color: var(--muted);
		flex-shrink: 0;
		display: flex;
	}
	.target-badge {
		font-size: 11px;
		color: var(--muted);
		font-family: var(--vscode-editor-font-family, "JetBrains Mono", Consolas, monospace);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 225px;
	}
	.live-pill {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 9.5px;
		font-weight: 700;
		letter-spacing: 0.04em;
		color: var(--success);
		background: rgba(52, 211, 153, 0.11);
		border: 1px solid rgba(52, 211, 153, 0.28);
		padding: 1.5px 7px;
		border-radius: 999px;
		flex-shrink: 0;
	}
	.live-dot {
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--success);
		box-shadow: 0 0 5px var(--success);
	}

	/* Card */
	.card {
		background: var(--card);
		border: 1px solid var(--border);
		border-radius: 10px;
		padding: 10px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	/* Top Bar: Split Swatch (Before / After) + Input + SVG Icon Actions */
	.top-bar {
		display: flex;
		align-items: center;
		gap: 7px;
	}
	.split-swatch-wrap {
		width: 44px;
		height: 30px;
		border-radius: 7px;
		border: 1px solid var(--border-strong);
		background-image:
			linear-gradient(45deg, var(--checker-a) 25%, transparent 25%),
			linear-gradient(-45deg, var(--checker-a) 25%, transparent 25%),
			linear-gradient(45deg, transparent 75%, var(--checker-a) 75%),
			linear-gradient(-45deg, transparent 75%, var(--checker-a) 75%);
		background-size: 8px 8px;
		background-position: 0 0, 0 4px, 4px -4px, -4px 0;
		overflow: hidden;
		flex-shrink: 0;
		display: flex;
	}
	.swatch-old {
		width: 38%;
		height: 100%;
		cursor: pointer;
		border-right: 1px solid rgba(0, 0, 0, 0.25);
		position: relative;
	}
	.swatch-old:hover::after {
		content: "↺";
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 11px;
		font-weight: bold;
		color: #FFF;
		background: rgba(0,0,0,0.45);
	}
	.swatch-new {
		width: 62%;
		height: 100%;
	}
	.code-input-wrap {
		flex: 1;
		display: flex;
		align-items: center;
		background: var(--input-bg);
		border: 1px solid var(--border);
		border-radius: 7px;
		height: 30px;
		padding: 0 6px 0 9px;
		transition: border-color 0.12s;
		min-width: 0;
	}
	.code-input-wrap:focus-within {
		border-color: var(--accent);
	}
	.code-output {
		flex: 1;
		background: transparent;
		border: none;
		color: #F8FAFC;
		font-family: var(--vscode-editor-font-family, "JetBrains Mono", "Cascadia Code", Consolas, monospace);
		font-size: 12px;
		font-weight: 600;
		user-select: text;
		-webkit-user-select: text;
		outline: none;
		min-width: 0;
	}
	.actions-group {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.icon-btn {
		background: var(--input-bg);
		border: 1px solid var(--border);
		color: var(--muted);
		border-radius: 7px;
		width: 30px;
		height: 30px;
		padding: 0;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		transition: all 0.12s ease;
		flex-shrink: 0;
	}
	.icon-btn svg {
		width: 14px;
		height: 14px;
		stroke: currentColor;
		fill: none;
		stroke-width: 1.75;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.icon-btn:hover {
		border-color: var(--accent);
		color: var(--text);
		background: var(--card-elevated);
	}
	.icon-btn.copied {
		border-color: var(--success);
		color: var(--success);
	}

	/* Format Segmented Switcher */
	.segmented {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 3px;
		background: var(--input-bg);
		padding: 2.5px;
		border-radius: 7px;
		border: 1px solid var(--border);
	}
	.seg-btn {
		background: transparent;
		border: none;
		color: var(--muted);
		font-size: 10.5px;
		font-family: var(--vscode-editor-font-family, "JetBrains Mono", Consolas, monospace);
		padding: 3.5px 4px;
		border-radius: 5px;
		cursor: pointer;
		transition: all 0.12s;
	}
	.seg-btn:hover {
		color: var(--text);
	}
	.seg-btn.active {
		background: var(--card-elevated);
		color: var(--accent);
		font-weight: 600;
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
	}

	/* 2D HiDPI SV Canvas */
	.sv-wrap {
		position: relative;
		width: 100%;
		height: 140px;
		border-radius: 8px;
		overflow: hidden;
		border: 1px solid var(--border-strong);
		cursor: crosshair;
	}
	canvas#svCanvas {
		width: 100%;
		height: 100%;
		display: block;
	}
	.sv-Handle {
		position: absolute;
		width: 13px;
		height: 13px;
		border-radius: 50%;
		border: 2px solid #FFFFFF;
		box-shadow: 0 0 0 1px rgba(0,0,0,0.8), 0 2px 5px rgba(0,0,0,0.5);
		transform: translate(-50%, -50%);
		pointer-events: none;
	}

	/* Sliders */
	.sliders {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.slider-row {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.slider-label {
		width: 12px;
		font-size: 10px;
		font-weight: 700;
		color: var(--muted);
	}
	.track-wrap {
		flex: 1;
		height: 11px;
		border-radius: 999px;
		position: relative;
		cursor: pointer;
		border: 1px solid rgba(255,255,255,0.14);
	}
	.hue-track {
		background: linear-gradient(to right,
			#ff0000 0%, #ffff00 17%, #00ff00 33%,
			#00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%);
	}
	.alpha-track-bg {
		background-image:
			linear-gradient(45deg, var(--checker-a) 25%, transparent 25%),
			linear-gradient(-45deg, var(--checker-a) 25%, transparent 25%),
			linear-gradient(45deg, transparent 75%, var(--checker-a) 75%),
			linear-gradient(-45deg, transparent 75%, var(--checker-a) 75%);
		background-size: 6px 6px;
		background-position: 0 0, 0 3px, 3px -3px, -3px 0;
		overflow: hidden;
	}
	.alpha-track-fill {
		width: 100%;
		height: 100%;
		border-radius: 999px;
	}
	.slider-thumb {
		position: absolute;
		top: 50%;
		width: 13px;
		height: 13px;
		border-radius: 50%;
		background: #FFFFFF;
		border: 2px solid #0F172A;
		box-shadow: 0 1px 3px rgba(0,0,0,0.7);
		transform: translate(-50%, -50%);
		pointer-events: none;
	}

	/* Full Numeric Inputs (Both RGB and HSL visible simultaneously, compact) */
	.inputs-grid {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 5px;
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.field input {
		width: 100%;
		height: 23px;
		background: var(--input-bg);
		border: 1px solid var(--border);
		border-radius: 5px;
		color: var(--text);
		text-align: center;
		font-family: var(--vscode-editor-font-family, "JetBrains Mono", Consolas, monospace);
		font-size: 11px;
		padding: 0 2px;
		outline: none;
		user-select: text;
		-webkit-user-select: text;
		-moz-appearance: textfield;
	}
	.field input::-webkit-outer-spin-button,
	.field input::-webkit-inner-spin-button {
		-webkit-appearance: none;
		margin: 0;
	}
	.field input:focus {
		border-color: var(--accent);
	}
	.field span {
		font-size: 9px;
		color: var(--muted);
		text-align: center;
		font-weight: 600;
	}

	/* Section Headers */
	.section-title {
		font-size: 10.5px;
		font-weight: 600;
		color: var(--muted);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 6px;
	}
	.section-title-left {
		display: inline-flex;
		align-items: center;
		gap: 5px;
	}
	.section-title-left svg {
		width: 12px;
		height: 12px;
		stroke: var(--accent);
		fill: none;
		stroke-width: 1.9;
	}
	.sub-label {
		font-size: 10px;
		font-weight: 600;
		color: var(--muted);
	}

	/* Tonal Scale, Harmonies & Live Aa WCAG Contrast */
	.scale-strip {
		display: grid;
		grid-template-columns: repeat(9, 1fr);
		height: 22px;
		border-radius: 6px;
		overflow: hidden;
		border: 1px solid var(--border-strong);
	}
	.scale-cell {
		height: 100%;
		border: none;
		cursor: pointer;
		padding: 0;
		transition: transform 0.1s;
	}
	.scale-cell:hover {
		transform: scaleY(1.18);
		z-index: 2;
		outline: 1px solid #FFF;
	}
	.harmony-chips {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: 4px;
	}
	.harmony-chip {
		height: 24px;
		border-radius: 5px;
		border: 1px solid rgba(255,255,255,0.16);
		cursor: pointer;
		font-size: 9px;
		font-family: var(--vscode-editor-font-family, "JetBrains Mono", Consolas, monospace);
		display: flex;
		align-items: center;
		justify-content: center;
		font-weight: 600;
		transition: transform 0.1s;
	}
	.harmony-chip:hover {
		transform: translateY(-1px);
		border-color: #FFF;
	}
	.contrast-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px;
	}
	.contrast-card {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 5px 8px;
		border-radius: 7px;
		background: var(--input-bg);
		border: 1px solid var(--border);
	}
	.contrast-sample {
		width: 26px;
		height: 26px;
		border-radius: 5px;
		display: flex;
		align-items: center;
		justify-content: center;
		font-weight: 700;
		font-size: 12px;
		border: 1px solid rgba(255,255,255,0.15);
		flex-shrink: 0;
	}
	.contrast-meta {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.contrast-title {
		font-size: 9px;
		color: var(--muted);
	}
	.badge-pass { color: var(--success); font-weight: 700; font-size: 10.5px; }
	.badge-warn { color: var(--warn); font-weight: 700; font-size: 10.5px; }
	.badge-fail { color: var(--danger); font-weight: 700; font-size: 10.5px; }

	/* Mini Toolbar Buttons */
	.btn-mini {
		background: var(--input-bg);
		border: 1px solid var(--border);
		color: var(--text);
		border-radius: 5px;
		padding: 2.5px 7px;
		font-size: 10px;
		font-weight: 500;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		transition: all 0.12s;
	}
	.btn-mini:hover {
		border-color: var(--accent);
		background: var(--card-elevated);
	}
	.btn-mini svg {
		width: 11px;
		height: 11px;
		stroke: currentColor;
		fill: none;
		stroke-width: 1.9;
	}

	/* Custom Color Tokens Grid */
	.custom-tokens-grid {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 5px;
	}
	.token-item {
		display: flex;
		align-items: center;
		gap: 7px;
		background: var(--input-bg);
		border: 1px solid var(--border);
		border-radius: 7px;
		padding: 4.5px 7px;
		cursor: pointer;
		transition: all 0.12s;
		min-width: 0;
	}
	.token-item:hover {
		border-color: var(--accent);
		background: var(--card-elevated);
	}
	.token-dot {
		width: 16px;
		height: 16px;
		border-radius: 4px;
		border: 1px solid rgba(255,255,255,0.22);
		flex-shrink: 0;
	}
	.token-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.token-name {
		font-size: 10px;
		font-weight: 600;
		color: var(--text);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.token-hex {
		font-size: 9px;
		color: var(--muted);
		font-family: var(--vscode-editor-font-family, "JetBrains Mono", Consolas, monospace);
	}
	.token-del {
		background: transparent;
		border: none;
		color: var(--muted);
		font-size: 11px;
		cursor: pointer;
		padding: 2px;
		opacity: 0;
		transition: opacity 0.12s, color 0.12s;
	}
	.token-item:hover .token-del {
		opacity: 0.65;
	}
	.token-del:hover {
		color: var(--danger);
		opacity: 1 !important;
	}

	/* Curated Design System Palettes */
	.palette-select {
		width: 100%;
		background: var(--input-bg);
		border: 1px solid var(--border);
		border-radius: 7px;
		color: var(--text);
		padding: 5px 8px;
		font-size: 11px;
		font-weight: 600;
		outline: none;
		cursor: pointer;
	}
	.palette-select:focus {
		border-color: var(--accent);
	}
	.palette-group-row {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.palette-group-name {
		width: 56px;
		font-size: 10px;
		color: var(--muted);
		font-weight: 600;
		flex-shrink: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.palette-group-swatches {
		flex: 1;
		display: grid;
		grid-template-columns: repeat(8, 1fr);
		gap: 4px;
	}
	.swatches {
		display: grid;
		grid-template-columns: repeat(8, 1fr);
		gap: 5px;
	}
	.swatch-btn {
		aspect-ratio: 1;
		border-radius: 5px;
		border: 1px solid rgba(255,255,255,0.16);
		cursor: pointer;
		padding: 0;
		transition: transform 0.1s ease, border-color 0.1s ease;
		position: relative;
	}
	.swatch-btn:hover {
		transform: scale(1.14);
		border-color: #FFFFFF;
		z-index: 2;
	}
</style>
</head>
<body>
	<div class="studio">
		<!-- Slim Status Bar -->
		<div class="status-bar">
			<div class="target-info">
				<span class="target-icon">
					<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
				</span>
				<div class="target-badge" id="targetLabel">Активный цвет</div>
			</div>
			<div class="live-pill"><span class="live-dot"></span>LIVE EDIT</div>
		</div>

		<!-- 1. Core Picker Card (All RGB & HSL inputs visible simultaneously) -->
		<div class="card">
			<div class="top-bar">
				<div class="split-swatch-wrap">
					<div class="swatch-old" id="colorPreviewOld" title="Исходный цвет (кликните, чтобы вернуть)"></div>
					<div class="swatch-new" id="colorPreviewNew" title="Текущий цвет"></div>
				</div>

				<div class="code-input-wrap">
					<input type="text" class="code-output" id="hexInput" spellcheck="false" value="#1B1F2A" title="HEX-код цвета" />
				</div>

				<div class="actions-group">
					<button class="icon-btn" id="eyedropperBtn" title="Пипетка (захватить цвет с экрана)">
						<svg viewBox="0 0 24 24"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/></svg>
					</button>
					<button class="icon-btn" id="saveCustomBtn" title="Сохранить в Мои цвета (settings.json)">
						<svg viewBox="0 0 24 24"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/><line x1="12" x2="12" y1="7" y2="13"/><line x1="9" x2="15" y1="10" y2="10"/></svg>
					</button>
					<button class="icon-btn" id="copyBtn" title="Скопировать код цвета">
						<svg viewBox="0 0 24 24"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>
					</button>
				</div>
			</div>

			<div class="segmented">
				<button class="seg-btn active" data-format="quoted">"#HEX"</button>
				<button class="seg-btn" data-format="qtrgba">Qt.rgba()</button>
				<button class="seg-btn" data-format="bare">#HEX</button>
			</div>

			<div class="sv-wrap" id="svWrap">
				<canvas id="svCanvas"></canvas>
				<div class="sv-Handle" id="svHandle"></div>
			</div>

			<div class="sliders">
				<div class="slider-row">
					<span class="slider-label">H</span>
					<div class="track-wrap hue-track" id="hueTrack">
						<div class="slider-thumb" id="hueThumb"></div>
					</div>
				</div>
				<div class="slider-row">
					<span class="slider-label">A</span>
					<div class="track-wrap alpha-track-bg" id="alphaTrack">
						<div class="alpha-track-fill" id="alphaTrackFill"></div>
						<div class="slider-thumb" id="alphaThumb"></div>
					</div>
				</div>
			</div>

			<div class="inputs-grid">
				<div class="field"><input type="number" id="inR" min="0" max="255" /><span>R</span></div>
				<div class="field"><input type="number" id="inG" min="0" max="255" /><span>G</span></div>
				<div class="field"><input type="number" id="inB" min="0" max="255" /><span>B</span></div>
				<div class="field"><input type="number" id="inA" min="0" max="100" /><span>A %</span></div>
			</div>

			<div class="inputs-grid">
				<div class="field"><input type="number" id="inH" min="0" max="360" /><span>H°</span></div>
				<div class="field"><input type="number" id="inS" min="0" max="100" /><span>S %</span></div>
				<div class="field"><input type="number" id="inL" min="0" max="100" /><span>L %</span></div>
				<div class="field"><input type="text" id="inQtA" readonly /><span>Alpha</span></div>
			</div>
		</div>

		<!-- 2. Design Inspector Card (Always visible: Tints & Shades, Harmonies, Live WCAG Contrast) -->
		<div class="card">
			<div class="sub-label">Тональная шкала (Tints & Shades 10%–90%)</div>
			<div class="scale-strip" id="shadesStrip"></div>

			<div class="sub-label">Гармонии (Complementary / Analogous / Triadic)</div>
			<div class="harmony-chips" id="harmonyChips"></div>

			<div class="sub-label">Контраст текста (WCAG AA / AAA)</div>
			<div class="contrast-grid">
				<div class="contrast-card">
					<div class="contrast-sample" id="sampleOnDark" style="background:#12141A;">Aa</div>
					<div class="contrast-meta">
						<span class="contrast-title">На тёмном (#12141A)</span>
						<span id="contrastDark">4.5:1 AA</span>
					</div>
				</div>
				<div class="contrast-card">
					<div class="contrast-sample" id="sampleOnLight" style="background:#FFFFFF;">Aa</div>
					<div class="contrast-meta">
						<span class="contrast-title">На белом (#FFFFFF)</span>
						<span id="contrastLight">4.5:1 AA</span>
					</div>
				</div>
			</div>
		</div>

		<!-- 3. User Saved Config Colors (Always visible: settings.json) -->
		<div class="card">
			<div class="section-title">
				<span class="section-title-left">
					<svg viewBox="0 0 24 24"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>
					Мои цвета (settings.json)
				</span>
				<div style="display:flex; gap:4px;">
					<button class="btn-mini" id="addCustomColorBtn" title="Сохранить текущий цвет с именем">
						<svg viewBox="0 0 24 24"><line x1="12" x2="12" y1="5" y2="19"/><line x1="5" x2="19" y1="12" y2="12"/></svg>
						Добавить
					</button>
					<button class="btn-mini" id="openConfigBtn" title="Открыть settings.json">
						<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
						Конфиг
					</button>
				</div>
			</div>
			<div class="custom-tokens-grid" id="customTokensGrid"></div>
		</div>

		<!-- 4. Curated Design System Palettes (Always visible) -->
		<div class="card">
			<div class="section-title">
				<span class="section-title-left">
					<svg viewBox="0 0 24 24"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>
					Готовые палитры дизайн-систем
				</span>
			</div>
			<select class="palette-select" id="paletteSelect"></select>
			<div id="curatedPaletteContainer" style="display:flex; flex-direction:column; gap:5px;"></div>
		</div>

		<!-- 5. Active File Colors & Recent History (Always visible) -->
		<div class="card">
			<div class="section-title">
				<span class="section-title-left">
					<svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
					Цвета текущего файла
				</span>
				<span id="docColorsCount">0</span>
			</div>
			<div class="swatches" id="docSwatches"></div>

			<div class="section-title" style="margin-top:4px;">
				<span class="section-title-left">
					<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
					Недавние цвета
				</span>
			</div>
			<div class="swatches" id="recentSwatches"></div>
		</div>
	</div>

<script>
	const vscode = acquireVsCodeApi();

	const BUILTIN_PALETTES = {
		"Qt / QML Dark UI & Glass": [
			{ group: "Surfaces", colors: ["#090B10", "#0E1117", "#12141A", "#161B24", "#1B1F2A", "#222836", "#2B3346", "#364156"] },
			{ group: "Text/Brd", colors: ["#F8FAFC", "#E2E8F0", "#CBD5E1", "#94A3B8", "#64748B", "#475569", "#334155", "#1E293B"] },
			{ group: "Accents",  colors: ["#3BB2F6", "#60A5FA", "#38BDF8", "#22D3EE", "#2DD4BF", "#34D399", "#52B788", "#818CF8"] },
			{ group: "Semantic", colors: ["#22C55E", "#10B981", "#EAB308", "#F59E0B", "#F97316", "#EF4444", "#F43F5E", "#A855F7"] }
		],
		"Tailwind CSS (Modern UI)": [
			{ group: "Slate",   colors: ["#0F172A", "#1E293B", "#334155", "#475569", "#64748B", "#94A3B8", "#CBD5E1", "#F1F5F9"] },
			{ group: "Blue",    colors: ["#1E3A8A", "#1D4ED8", "#2563EB", "#3B82F6", "#60A5FA", "#93C5FD", "#BFDBFE", "#DBEAFE"] },
			{ group: "Emerald", colors: ["#064E3B", "#047857", "#059669", "#10B981", "#34D399", "#6EE7B7", "#A7F3D0", "#D1FAE5"] },
			{ group: "Violet",  colors: ["#4C1D95", "#6D28D9", "#7C3AED", "#8B5CF6", "#A78BFA", "#C4B5FD", "#DDD6FE", "#EDE9FE"] },
			{ group: "Amber",   colors: ["#78350F", "#B45309", "#D97706", "#F59E0B", "#FBBF24", "#FCD34D", "#FDE68A", "#FEF3C7"] },
			{ group: "Rose",    colors: ["#881337", "#BE123C", "#E11D48", "#F43F5E", "#FB7185", "#FDA4AF", "#FECDD3", "#FFE4E6"] }
		],
		"Catppuccin Mocha & Nord": [
			{ group: "Mocha Bg", colors: ["#11111B", "#181825", "#1E1E2E", "#313244", "#45475A", "#585B70", "#6C7086", "#CDD6F4"] },
			{ group: "Mocha Ac", colors: ["#89B4FA", "#74C7EC", "#89DCEB", "#94E2D5", "#A6E3A1", "#F9E2AF", "#FAB387", "#F38BA8"] },
			{ group: "Nord",     colors: ["#2E3440", "#3B4252", "#434C5E", "#4C566A", "#D8DEE9", "#E5E9F0", "#88C0D0", "#81A1C1"] },
			{ group: "Aurora",   colors: ["#5E81AC", "#BF616A", "#D08770", "#EBCB8B", "#A3BE8C", "#B48EAD", "#CBA6F7", "#F5C2E7"] }
		],
		"Material Design 3 & Apple iOS": [
			{ group: "iOS Dark", colors: ["#000000", "#1C1C1E", "#2C2C2E", "#3A3A3C", "#48484A", "#636366", "#8E8E93", "#F2F2F7"] },
			{ group: "iOS Tint", colors: ["#0A84FF", "#30D158", "#5E5CE6", "#FF9F0A", "#FF375F", "#FF453A", "#64D2FF", "#BF5AF2"] },
			{ group: "M3 Tonal", colors: ["#141218", "#1D1B20", "#211F26", "#2B2930", "#D0BCFF", "#CCC2DC", "#EFB8C8", "#E6E0E9"] }
		]
	};

	let state = {
		h: 224,
		s: 0.36,
		v: 0.16,
		r: 27,
		g: 31,
		b: 42,
		a: 255,
		initialR: 27,
		initialG: 31,
		initialB: 42,
		initialA: 255,
		format: "quoted",
		alphaPosition: "prefix",
		uppercase: true,
		customPalettes: {}
	};

	const svWrap = document.getElementById("svWrap");
	const svCanvas = document.getElementById("svCanvas");
	const svCtx = svCanvas.getContext("2d");
	const svHandle = document.getElementById("svHandle");
	const hueTrack = document.getElementById("hueTrack");
	const hueThumb = document.getElementById("hueThumb");
	const alphaTrack = document.getElementById("alphaTrack");
	const alphaTrackFill = document.getElementById("alphaTrackFill");
	const alphaThumb = document.getElementById("alphaThumb");
	const colorPreviewOld = document.getElementById("colorPreviewOld");
	const colorPreviewNew = document.getElementById("colorPreviewNew");
	const hexInput = document.getElementById("hexInput");
	const targetLabel = document.getElementById("targetLabel");
	const paletteSelect = document.getElementById("paletteSelect");

	const inR = document.getElementById("inR");
	const inG = document.getElementById("inG");
	const inB = document.getElementById("inB");
	const inA = document.getElementById("inA");
	const inH = document.getElementById("inH");
	const inS = document.getElementById("inS");
	const inL = document.getElementById("inL");
	const inQtA = document.getElementById("inQtA");

	function clamp(v, min, max) {
		return Math.max(min, Math.min(max, v));
	}

	function hsvToRgb(h, s, v) {
		h = ((h % 360) + 360) % 360;
		const c = v * s;
		const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
		const m = v - c;
		let r1 = 0, g1 = 0, b1 = 0;
		if (h < 60) { r1 = c; g1 = x; }
		else if (h < 120) { r1 = x; g1 = c; }
		else if (h < 180) { g1 = c; b1 = x; }
		else if (h < 240) { g1 = x; b1 = c; }
		else if (h < 300) { r1 = x; b1 = c; }
		else { r1 = c; b1 = x; }
		return {
			r: Math.round((r1 + m) * 255),
			g: Math.round((g1 + m) * 255),
			b: Math.round((b1 + m) * 255)
		};
	}

	function rgbToHsv(r, g, b) {
		r /= 255; g /= 255; b /= 255;
		const max = Math.max(r, g, b), min = Math.min(r, g, b);
		const d = max - min;
		let h = 0;
		const s = max === 0 ? 0 : d / max;
		const v = max;
		if (d !== 0) {
			switch (max) {
				case r: h = ((g - b) / d + (g < b ? 6 : 0)) * 60; break;
				case g: h = ((b - r) / d + 2) * 60; break;
				case b: h = ((r - g) / d + 4) * 60; break;
			}
		}
		return { h, s, v };
	}

	function rgbToHsl(r, g, b) {
		r /= 255; g /= 255; b /= 255;
		const max = Math.max(r, g, b), min = Math.min(r, g, b);
		let h = 0, s = 0;
		const l = (max + min) / 2;
		if (max !== min) {
			const d = max - min;
			s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
			switch (max) {
				case r: h = ((g - b) / d + (g < b ? 6 : 0)) * 60; break;
				case g: h = ((b - r) / d + 2) * 60; break;
				case b: h = ((r - g) / d + 4) * 60; break;
			}
		}
		return {
			h: Math.round(h),
			s: Math.round(s * 100),
			l: Math.round(l * 100)
		};
	}

	function hslToRgb(h, s, l) {
		h = ((h % 360) + 360) % 360;
		s = clamp(s, 0, 100) / 100;
		l = clamp(l, 0, 100) / 100;
		const c = (1 - Math.abs(2 * l - 1)) * s;
		const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
		const m = l - c / 2;
		let r1 = 0, g1 = 0, b1 = 0;
		if (h < 60) { r1 = c; g1 = x; }
		else if (h < 120) { r1 = x; g1 = c; }
		else if (h < 180) { g1 = c; b1 = x; }
		else if (h < 240) { g1 = x; b1 = c; }
		else if (h < 300) { r1 = x; b1 = c; }
		else { r1 = c; b1 = x; }
		return {
			r: Math.round((r1 + m) * 255),
			g: Math.round((g1 + m) * 255),
			b: Math.round((b1 + m) * 255)
		};
	}

	function toHex2(n) {
		return clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
	}

	function formatHex(r, g, b, a) {
		const rh = toHex2(r), gh = toHex2(g), bh = toHex2(b);
		const ab = clamp(Math.round(a), 0, 255);
		let out = "#" + rh + gh + bh;
		if (ab < 255) {
			const ah = toHex2(ab);
			out = state.alphaPosition === "suffix" ? ("#" + rh + gh + bh + ah) : ("#" + ah + rh + gh + bh);
		}
		return state.uppercase ? out.toUpperCase() : out.toLowerCase();
	}

	function formatDisplayCode() {
		const hex = formatHex(state.r, state.g, state.b, state.a);
		if (state.format === "qtrgba") {
			const rf = Number((state.r / 255).toFixed(2));
			const gf = Number((state.g / 255).toFixed(2));
			const bf = Number((state.b / 255).toFixed(2));
			const af = Number((state.a / 255).toFixed(2));
			return \`Qt.rgba(\${rf}, \${gf}, \${bf}, \${af})\`;
		}
		if (state.format === "bare") {
			return hex;
		}
		return \`"\${hex}"\`;
	}

	function getLuminance(r, g, b) {
		const a = [r, g, b].map((v) => {
			v /= 255;
			return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
		});
		return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;
	}

	function getContrastRatio(r1, g1, b1, r2, g2, b2) {
		const lum1 = getLuminance(r1, g1, b1);
		const lum2 = getLuminance(r2, g2, b2);
		const brightest = Math.max(lum1, lum2);
		const darkest = Math.min(lum1, lum2);
		return (brightest + 0.05) / (darkest + 0.05);
	}

	function formatContrastBadge(ratio) {
		const val = ratio.toFixed(1) + ":1";
		if (ratio >= 7) return { text: val + " AAA", cls: "badge-pass" };
		if (ratio >= 4.5) return { text: val + " AA", cls: "badge-pass" };
		if (ratio >= 3) return { text: val + " AA+", cls: "badge-warn" };
		return { text: val + " Low", cls: "badge-fail" };
	}

	function renderInspectorTools() {
		const hsl = rgbToHsl(state.r, state.g, state.b);
		const strip = document.getElementById("shadesStrip");
		strip.innerHTML = "";
		const steps = [12, 22, 32, 42, 52, 62, 72, 82, 92];
		steps.forEach((lVal) => {
			const rgb = hslToRgb(state.h, Math.max(hsl.s, 15), lVal);
			const hex = formatHex(rgb.r, rgb.g, rgb.b, 255);
			const btn = document.createElement("button");
			btn.className = "scale-cell";
			btn.style.background = hex;
			btn.title = \`Тон L=\${lVal}%: \${hex}\`;
			btn.addEventListener("click", () => {
				setFromRgba(rgb.r, rgb.g, rgb.b, state.a, { isDragStart: true, isDragEnd: true, commitHistory: true });
			});
			strip.appendChild(btn);
		});

		const harmonyChips = document.getElementById("harmonyChips");
		harmonyChips.innerHTML = "";
		const offsets = [
			{ label: "-30°", dh: -30 },
			{ label: "+30°", dh: 30 },
			{ label: "180°", dh: 180 },
			{ label: "120°", dh: 120 },
			{ label: "240°", dh: 240 }
		];
		offsets.forEach((item) => {
			const rgb = hslToRgb(state.h + item.dh, Math.max(hsl.s, 35), clamp(hsl.l, 25, 75));
			const hex = formatHex(rgb.r, rgb.g, rgb.b, 255);
			const chip = document.createElement("button");
			chip.className = "harmony-chip";
			chip.style.background = hex;
			const lum = getLuminance(rgb.r, rgb.g, rgb.b);
			chip.style.color = lum > 0.35 ? "#0F172A" : "#F8FAFC";
			chip.textContent = hex;
			chip.title = \`Гармония (\${item.label}): \${hex}\`;
			chip.addEventListener("click", () => {
				setFromRgba(rgb.r, rgb.g, rgb.b, state.a, { isDragStart: true, isDragEnd: true, commitHistory: true });
			});
			harmonyChips.appendChild(chip);
		});

		const currentHex = formatHex(state.r, state.g, state.b, 255);
		document.getElementById("sampleOnDark").style.color = currentHex;
		document.getElementById("sampleOnLight").style.color = currentHex;

		const ratioDark = getContrastRatio(state.r, state.g, state.b, 18, 20, 26);
		const ratioLight = getContrastRatio(state.r, state.g, state.b, 255, 255, 255);
		const bDark = formatContrastBadge(ratioDark);
		const bLight = formatContrastBadge(ratioLight);

		const elDark = document.getElementById("contrastDark");
		elDark.textContent = bDark.text;
		elDark.className = bDark.cls;

		const elLight = document.getElementById("contrastLight");
		elLight.textContent = bLight.text;
		elLight.className = bLight.cls;
	}

	function drawSvCanvas() {
		const rect = svWrap.getBoundingClientRect();
		const dpr = window.devicePixelRatio || 1;
		const targetW = Math.max(1, Math.round((rect.width || 320) * dpr));
		const targetH = Math.max(1, Math.round((rect.height || 140) * dpr));
		if (svCanvas.width !== targetW || svCanvas.height !== targetH) {
			svCanvas.width = targetW;
			svCanvas.height = targetH;
		}
		const w = svCanvas.width;
		const h = svCanvas.height;
		svCtx.clearRect(0, 0, w, h);

		svCtx.fillStyle = \`hsl(\${state.h}, 100%, 50%)\`;
		svCtx.fillRect(0, 0, w, h);

		const gradWhite = svCtx.createLinearGradient(0, 0, w, 0);
		gradWhite.addColorStop(0, "rgba(255,255,255,1)");
		gradWhite.addColorStop(1, "rgba(255,255,255,0)");
		svCtx.fillStyle = gradWhite;
		svCtx.fillRect(0, 0, w, h);

		const gradBlack = svCtx.createLinearGradient(0, 0, 0, h);
		gradBlack.addColorStop(0, "rgba(0,0,0,0)");
		gradBlack.addColorStop(1, "rgba(0,0,0,1)");
		svCtx.fillStyle = gradBlack;
		svCtx.fillRect(0, 0, w, h);
	}

	function renderUI(skipHexInputFocusCheck) {
		drawSvCanvas();

		svHandle.style.left = (state.s * 100) + "%";
		svHandle.style.top = ((1 - state.v) * 100) + "%";
		svHandle.style.background = \`rgb(\${state.r}, \${state.g}, \${state.b})\`;

		hueThumb.style.left = ((state.h / 360) * 100) + "%";
		alphaThumb.style.left = ((state.a / 255) * 100) + "%";
		alphaTrackFill.style.background = \`linear-gradient(to right, rgba(\${state.r},\${state.g},\${state.b},0), rgba(\${state.r},\${state.g},\${state.b},1))\`;

		const oldAlpha = (state.initialA / 255).toFixed(2);
		const newAlpha = (state.a / 255).toFixed(2);
		colorPreviewOld.style.background = \`rgba(\${state.initialR}, \${state.initialG}, \${state.initialB}, \${oldAlpha})\`;
		colorPreviewNew.style.background = \`rgba(\${state.r}, \${state.g}, \${state.b}, \${newAlpha})\`;

		if (document.activeElement !== hexInput || skipHexInputFocusCheck) {
			hexInput.value = formatHex(state.r, state.g, state.b, state.a);
		}

		const aPct = Math.round((state.a / 255) * 100);
		if (document.activeElement !== inR) inR.value = state.r;
		if (document.activeElement !== inG) inG.value = state.g;
		if (document.activeElement !== inB) inB.value = state.b;
		if (document.activeElement !== inA) inA.value = aPct;

		const hsl = rgbToHsl(state.r, state.g, state.b);
		if (document.activeElement !== inH) inH.value = Math.round(state.h);
		if (document.activeElement !== inS) inS.value = hsl.s;
		if (document.activeElement !== inL) inL.value = hsl.l;
		inQtA.value = Number((state.a / 255).toFixed(2)).toString();

		document.querySelectorAll(".seg-btn").forEach((btn) => {
			btn.classList.toggle("active", btn.dataset.format === state.format);
		});

		renderInspectorTools();
	}

	function emitLiveUpdate(opts = {}) {
		vscode.postMessage({
			type: "liveUpdateColor",
			r: state.r,
			g: state.g,
			b: state.b,
			a: state.a,
			format: state.format,
			isDragStart: Boolean(opts.isDragStart),
			isDragEnd: Boolean(opts.isDragEnd),
			commitHistory: Boolean(opts.commitHistory)
		});
	}

	function setFromHsv(h, s, v, opts = {}) {
		state.h = clamp(h, 0, 360);
		state.s = clamp(s, 0, 1);
		state.v = clamp(v, 0, 1);
		const rgb = hsvToRgb(state.h, state.s, state.v);
		state.r = rgb.r;
		state.g = rgb.g;
		state.b = rgb.b;
		renderUI();
		emitLiveUpdate(opts);
	}

	function setFromRgba(r, g, b, a, opts = {}) {
		state.r = clamp(Math.round(r), 0, 255);
		state.g = clamp(Math.round(g), 0, 255);
		state.b = clamp(Math.round(b), 0, 255);
		state.a = clamp(Math.round(a), 0, 255);
		const hsv = rgbToHsv(state.r, state.g, state.b);
		if (hsv.s > 0) state.h = hsv.h;
		state.s = hsv.s;
		state.v = hsv.v;
		renderUI(true);
		emitLiveUpdate(opts);
	}

	function parseUserHex(str) {
		let raw = str.trim().replace(/^["']|["']$/g, "");
		if (raw.startsWith("#")) raw = raw.slice(1);
		if (!/^(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(raw)) return null;
		let r = 0, g = 0, b = 0, a = 255;
		if (raw.length === 3) {
			r = parseInt(raw[0] + raw[0], 16);
			g = parseInt(raw[1] + raw[1], 16);
			b = parseInt(raw[2] + raw[2], 16);
		} else if (raw.length === 6) {
			r = parseInt(raw.slice(0, 2), 16);
			g = parseInt(raw.slice(2, 4), 16);
			b = parseInt(raw.slice(4, 6), 16);
		} else if (raw.length === 8) {
			if (state.alphaPosition === "suffix") {
				r = parseInt(raw.slice(0, 2), 16);
				g = parseInt(raw.slice(2, 4), 16);
				b = parseInt(raw.slice(4, 6), 16);
				a = parseInt(raw.slice(6, 8), 16);
			} else {
				a = parseInt(raw.slice(0, 2), 16);
				r = parseInt(raw.slice(2, 4), 16);
				g = parseInt(raw.slice(4, 6), 16);
				b = parseInt(raw.slice(6, 8), 16);
			}
		}
		return { r, g, b, a };
	}

	function bindDrag(element, onMove) {
		let dragging = false;
		element.addEventListener("pointerdown", (e) => {
			dragging = true;
			element.setPointerCapture(e.pointerId);
			onMove(e, { isDragStart: true, isDragEnd: false, commitHistory: false });
		});
		element.addEventListener("pointermove", (e) => {
			if (!dragging) return;
			onMove(e, { isDragStart: false, isDragEnd: false, commitHistory: false });
		});
		const endDrag = (e) => {
			if (!dragging) return;
			dragging = false;
			onMove(e, { isDragStart: false, isDragEnd: true, commitHistory: true });
		};
		element.addEventListener("pointerup", endDrag);
		element.addEventListener("pointercancel", endDrag);
	}

	bindDrag(svWrap, (e, opts) => {
		const rect = svWrap.getBoundingClientRect();
		const s = clamp((e.clientX - rect.left) / rect.width, 0, 1);
		const v = clamp(1 - (e.clientY - rect.top) / rect.height, 0, 1);
		setFromHsv(state.h, s, v, opts);
	});

	bindDrag(hueTrack, (e, opts) => {
		const rect = hueTrack.getBoundingClientRect();
		const ratio = clamp((e.clientX - rect.left) / rect.width, 0, 1);
		setFromHsv(ratio * 360, state.s, state.v, opts);
	});

	bindDrag(alphaTrack, (e, opts) => {
		const rect = alphaTrack.getBoundingClientRect();
		const ratio = clamp((e.clientX - rect.left) / rect.width, 0, 1);
		state.a = Math.round(ratio * 255);
		renderUI();
		emitLiveUpdate(opts);
	});

	colorPreviewOld.addEventListener("click", () => {
		setFromRgba(state.initialR, state.initialG, state.initialB, state.initialA, {
			isDragStart: true,
			isDragEnd: true,
			commitHistory: false
		});
	});

	document.querySelectorAll(".seg-btn").forEach((btn) => {
		btn.addEventListener("click", () => {
			state.format = btn.dataset.format;
			renderUI();
			emitLiveUpdate({ isDragStart: true, isDragEnd: true, commitHistory: false });
		});
	});

	hexInput.addEventListener("input", () => {
		const parsed = parseUserHex(hexInput.value);
		if (parsed) {
			setFromRgba(parsed.r, parsed.g, parsed.b, parsed.a, { isDragStart: true, isDragEnd: true, commitHistory: true });
		}
	});

	function applyRgbInputs() {
		const r = clamp(parseInt(inR.value || "0", 10), 0, 255);
		const g = clamp(parseInt(inG.value || "0", 10), 0, 255);
		const b = clamp(parseInt(inB.value || "0", 10), 0, 255);
		const aPct = clamp(parseInt(inA.value || "100", 10), 0, 100);
		const a = Math.round((aPct / 100) * 255);
		setFromRgba(r, g, b, a, { isDragStart: true, isDragEnd: true, commitHistory: true });
	}

	function applyHslInputs() {
		const h = clamp(parseInt(inH.value || "0", 10), 0, 360);
		const s = clamp(parseInt(inS.value || "0", 10), 0, 100);
		const l = clamp(parseInt(inL.value || "0", 10), 0, 100);
		const rgb = hslToRgb(h, s, l);
		setFromRgba(rgb.r, rgb.g, rgb.b, state.a, { isDragStart: true, isDragEnd: true, commitHistory: true });
	}

	[inR, inG, inB, inA].forEach((inp) => inp.addEventListener("input", applyRgbInputs));
	[inH, inS, inL].forEach((inp) => inp.addEventListener("input", applyHslInputs));

	[inR, inG, inB, inA, inH, inS, inL].forEach((inp) => {
		inp.addEventListener("wheel", (e) => {
			e.preventDefault();
			const step = e.shiftKey ? 10 : 1;
			const dir = e.deltaY < 0 ? 1 : -1;
			const min = parseInt(inp.min || "0", 10);
			const max = parseInt(inp.max || "255", 10);
			const cur = parseInt(inp.value || "0", 10);
			inp.value = clamp(cur + dir * step, min, max);
			inp.dispatchEvent(new Event("input"));
		}, { passive: false });
	});

	document.getElementById("eyedropperBtn").addEventListener("click", async () => {
		if (!window.EyeDropper) return;
		try {
			const dropper = new window.EyeDropper();
			const result = await dropper.open();
			if (result && result.sRGBHex) {
				const parsed = parseUserHex(result.sRGBHex);
				if (parsed) {
					setFromRgba(parsed.r, parsed.g, parsed.b, 255, { isDragStart: true, isDragEnd: true, commitHistory: true });
				}
			}
		} catch (_) {}
	});

	const copyBtn = document.getElementById("copyBtn");
	copyBtn.addEventListener("click", () => {
		vscode.postMessage({
			type: "copyText",
			text: formatDisplayCode()
		});
		copyBtn.classList.add("copied");
		setTimeout(() => copyBtn.classList.remove("copied"), 1200);
	});

	const triggerSaveCustom = () => {
		const hex = formatHex(state.r, state.g, state.b, state.a);
		vscode.postMessage({
			type: "addCustomColor",
			hex
		});
	};
	document.getElementById("saveCustomBtn").addEventListener("click", triggerSaveCustom);
	document.getElementById("addCustomColorBtn").addEventListener("click", triggerSaveCustom);

	document.getElementById("openConfigBtn").addEventListener("click", () => {
		vscode.postMessage({ type: "openColorSettings" });
	});

	function renderSwatches(containerId, list) {
		const container = document.getElementById(containerId);
		container.innerHTML = "";
		list.forEach((item) => {
			const hex = typeof item === "string" ? item : item.hex;
			const btn = document.createElement("button");
			btn.className = "swatch-btn";
			btn.style.background = hex;
			btn.title = hex;
			btn.addEventListener("click", () => {
				const parsed = parseUserHex(hex);
				if (parsed) {
					setFromRgba(parsed.r, parsed.g, parsed.b, parsed.a, {
						isDragStart: true,
						isDragEnd: true,
						commitHistory: true
					});
				}
			});
			container.appendChild(btn);
		});
	}

	function renderCustomTokens(list) {
		const grid = document.getElementById("customTokensGrid");
		grid.innerHTML = "";
		if (!list || list.length === 0) {
			grid.innerHTML = '<div style="grid-column:span 2; color:var(--muted); font-size:11px; text-align:center; padding:8px;">Нажмите «+ Добавить», чтобы сохранить цвет в settings.json</div>';
			return;
		}
		list.forEach((item) => {
			const card = document.createElement("div");
			card.className = "token-item";
			card.title = \`Применить \${item.name} (\${item.color})\`;

			const dot = document.createElement("div");
			dot.className = "token-dot";
			dot.style.background = item.color;

			const info = document.createElement("div");
			info.className = "token-info";

			const nameEl = document.createElement("div");
			nameEl.className = "token-name";
			nameEl.textContent = item.name;

			const hexEl = document.createElement("div");
			hexEl.className = "token-hex";
			hexEl.textContent = item.color;

			info.appendChild(nameEl);
			info.appendChild(hexEl);

			const delBtn = document.createElement("button");
			delBtn.className = "token-del";
			delBtn.textContent = "✕";
			delBtn.title = "Удалить из конфига";
			delBtn.addEventListener("click", (e) => {
				e.stopPropagation();
				vscode.postMessage({ type: "removeCustomColor", hex: item.color });
			});

			card.appendChild(dot);
			card.appendChild(info);
			card.appendChild(delBtn);

			card.addEventListener("click", () => {
				const parsed = parseUserHex(item.color);
				if (parsed) {
					setFromRgba(parsed.r, parsed.g, parsed.b, parsed.a, {
						isDragStart: true,
						isDragEnd: true,
						commitHistory: true
					});
				}
			});

			grid.appendChild(card);
		});
	}

	function rebuildPaletteSelector() {
		const prev = paletteSelect.value;
		paletteSelect.innerHTML = "";
		const allNames = [...Object.keys(BUILTIN_PALETTES), ...Object.keys(state.customPalettes || {})];
		allNames.forEach((name) => {
			const opt = document.createElement("option");
			opt.value = name;
			opt.textContent = name;
			paletteSelect.appendChild(opt);
		});
		if (prev && allNames.includes(prev)) {
			paletteSelect.value = prev;
		}
		renderSelectedCuratedPalette();
	}

	function renderSelectedCuratedPalette() {
		const name = paletteSelect.value;
		const container = document.getElementById("curatedPaletteContainer");
		container.innerHTML = "";

		let groups = BUILTIN_PALETTES[name];
		if (!groups && state.customPalettes && Array.isArray(state.customPalettes[name])) {
			groups = [{ group: "Custom", colors: state.customPalettes[name] }];
		}
		if (!groups) return;

		groups.forEach((g) => {
			const row = document.createElement("div");
			row.className = "palette-group-row";

			const label = document.createElement("div");
			label.className = "palette-group-name";
			label.textContent = g.group;
			label.title = g.group;

			const swatchesWrap = document.createElement("div");
			swatchesWrap.className = "palette-group-swatches";

			g.colors.forEach((hex) => {
				const btn = document.createElement("button");
				btn.className = "swatch-btn";
				btn.style.background = hex;
				btn.title = \`\${g.group}: \${hex}\`;
				btn.addEventListener("click", () => {
					const parsed = parseUserHex(hex);
					if (parsed) {
						setFromRgba(parsed.r, parsed.g, parsed.b, parsed.a, {
							isDragStart: true,
							isDragEnd: true,
							commitHistory: true
						});
					}
				});
				swatchesWrap.appendChild(btn);
			});

			row.appendChild(label);
			row.appendChild(swatchesWrap);
			container.appendChild(row);
		});
	}

	paletteSelect.addEventListener("change", renderSelectedCuratedPalette);
	window.addEventListener("resize", () => drawSvCanvas());
	rebuildPaletteSelector();

	window.addEventListener("message", (event) => {
		const msg = event.data;
		if (msg.type === "syncState") {
			state.r = msg.r;
			state.g = msg.g;
			state.b = msg.b;
			state.a = msg.a;
			state.initialR = msg.r;
			state.initialG = msg.g;
			state.initialB = msg.b;
			state.initialA = msg.a;
			state.format = msg.format || "quoted";
			state.alphaPosition = msg.alphaPosition || "prefix";
			state.uppercase = msg.uppercase !== false;
			state.customPalettes = msg.customPalettes || {};

			const hsv = rgbToHsv(state.r, state.g, state.b);
			state.h = hsv.h;
			state.s = hsv.s;
			state.v = hsv.v;
			targetLabel.textContent = msg.targetLabel || "Активный цвет";

			if (msg.docColors) {
				document.getElementById("docColorsCount").textContent = msg.docColors.length;
				renderSwatches("docSwatches", msg.docColors);
			}
			if (msg.recentColors) {
				renderSwatches("recentSwatches", msg.recentColors);
			}
			if (msg.customColors) {
				renderCustomTokens(msg.customColors);
			}
			rebuildPaletteSelector();
			renderUI(true);
		} else if (msg.type === "updatePalettes") {
			if (msg.docColors) {
				document.getElementById("docColorsCount").textContent = msg.docColors.length;
				renderSwatches("docSwatches", msg.docColors);
			}
			if (msg.recentColors) {
				renderSwatches("recentSwatches", msg.recentColors);
			}
			if (msg.customColors) {
				renderCustomTokens(msg.customColors);
			}
			if (msg.customPalettes) {
				state.customPalettes = msg.customPalettes;
				rebuildPaletteSelector();
			}
		}
	});

	renderUI(true);
	vscode.postMessage({ type: "ready" });
</script>
</body>
</html>`;
	}

	dispose() {
		HexColorStudioPanel.currentPanel = null;
		this.panel.dispose();
		while (this.disposables.length) {
			const d = this.disposables.pop();
			if (d) d.dispose();
		}
	}
}

async function insertOrPickColorCommand(context) {
	const editor = vscode.window.activeTextEditor;
	if (!editor) {
		return;
	}

	const targetInfo = await ensureColorTokenAtCursor(editor);
	HexColorStudioPanel.createOrShow(context, targetInfo);
}

async function openNativePickerCommand() {
	const editor = vscode.window.activeTextEditor;
	if (!editor) {
		return;
	}

	await ensureColorTokenAtCursor(editor);
	await new Promise((resolve) => setTimeout(resolve, 40));
	await vscode.commands.executeCommand("editor.action.showOrFocusStandaloneColorPicker");
}

function activate(context) {
	const colorProvider = new HexDocumentColorProvider();

	const providerRegistration = vscode.languages.registerColorProvider(
		[
			{ scheme: "file" },
			{ scheme: "untitled" }
		],
		colorProvider
	);

	const studioCommand = vscode.commands.registerCommand(
		"hexColorPicker.insertOrPickColor",
		() => insertOrPickColorCommand(context)
	);

	const nativeCommand = vscode.commands.registerCommand(
		"hexColorPicker.openNativePicker",
		() => openNativePickerCommand()
	);

	context.subscriptions.push(providerRegistration, studioCommand, nativeCommand);
}

function deactivate() {}

module.exports = {
	activate,
	deactivate
};
