"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const parser_1 = require("./parser");
function activate(context) {
    // 1. Insert /// @brief
    context.subscriptions.push(vscode.commands.registerCommand('doxygen.insertBrief', () => {
        insertBriefTag();
    }));
    // 1b. Insert /// @details
    context.subscriptions.push(vscode.commands.registerCommand('doxygen.insertDetails', () => {
        insertTag('details');
    }));
    // 2. Insert /// @param (with auto-detection of parameter from function signature below)
    context.subscriptions.push(vscode.commands.registerCommand('doxygen.insertParam', () => {
        insertParamTag();
    }));
    // 2b. Insert all missing @param lines at once
    context.subscriptions.push(vscode.commands.registerCommand('doxygen.insertAllParams', () => {
        insertAllParams();
    }));
    // 3. Insert /// @return (with auto-detection of return type / void check)
    context.subscriptions.push(vscode.commands.registerCommand('doxygen.insertReturn', () => {
        insertReturnTag();
    }));
    // 4. Insert /// @note
    context.subscriptions.push(vscode.commands.registerCommand('doxygen.insertNote', () => {
        insertTag('note');
    }));
    // 5. Insert /// @tparam
    context.subscriptions.push(vscode.commands.registerCommand('doxygen.insertTParam', () => {
        insertTParamTag();
    }));
    // 6. Insert inline comment ///< at the end of the current line
    context.subscriptions.push(vscode.commands.registerCommand('doxygen.insertInlineComment', () => {
        insertInlineComment();
    }));
    // 7. Generate complete Doxygen block above current function / signature
    context.subscriptions.push(vscode.commands.registerCommand('doxygen.generateDoxygenBlock', () => {
        generateDoxygenBlock();
    }));
    // 8. Auto-continue "/// " on Enter inside Doxygen comment lines (exits cleanly on empty "/// ")
    const doxygenLanguages = ['c', 'cpp', 'cuda-cpp', 'objective-c', 'objective-cpp'];
    for (const lang of doxygenLanguages) {
        context.subscriptions.push(vscode.languages.setLanguageConfiguration(lang, {
            onEnterRules: [
                {
                    // Non-empty /// line (excluding inline ///<): continue with "/// "
                    beforeText: /^\s*\/\/\/(?!<)\s*\S.*$/,
                    action: {
                        indentAction: vscode.IndentAction.None,
                        appendText: '/// '
                    }
                }
            ]
        }));
    }
}
/**
 * Reads all lines of the active editor document
 */
function getAllLines(document) {
    const lines = [];
    for (let i = 0; i < document.lineCount; i++) {
        lines.push(document.lineAt(i).text);
    }
    return lines;
}
/**
 * Checks if line is empty or just a bare comment marker like '///' or '//'
 */
function isBareOrEmptyLine(lineText) {
    const trimmed = lineText.trim();
    return trimmed.length === 0 || trimmed === '///' || trimmed === '//' || trimmed === '/*';
}
/**
 * Helper to insert snippet in a way that respects current comment context
 */
function insertSmartSnippet(editor, line, selection, indent, snippetContent) {
    const trimmed = line.text.trim();
    // Treat selection as empty if it spans within the current line and contains placeholder text
    const selectedText = editor.document.getText(selection).trim();
    const isPlaceholderSelection = !selection.isEmpty && (selectedText === 'description' ||
        selectedText === 'param' ||
        selectedText === 'описание' ||
        selectedText.length === 0);
    if (selection.isEmpty || isPlaceholderSelection) {
        if (isBareOrEmptyLine(line.text)) {
            // Line is blank or just "///" - replace this entire line
            const range = line.range;
            const snippet = new vscode.SnippetString(`${indent}${snippetContent}`);
            editor.insertSnippet(snippet, range);
        }
        else if (trimmed.startsWith('///') || trimmed.startsWith('//')) {
            // Cursor is on an existing comment line (e.g. @brief or previous @param)
            // Insert AFTER current line!
            const nextLinePos = new vscode.Position(selection.start.line + 1, 0);
            const snippet = new vscode.SnippetString(`${indent}${snippetContent}\n`);
            editor.insertSnippet(snippet, nextLinePos);
        }
        else {
            // Cursor is on a code line (e.g. function declaration)
            // Insert BEFORE current line!
            const pos = new vscode.Position(selection.start.line, 0);
            const snippet = new vscode.SnippetString(`${indent}${snippetContent}\n`);
            editor.insertSnippet(snippet, pos);
        }
    }
    else {
        // Explicit selection of user code or text exists
        const snippet = new vscode.SnippetString(snippetContent);
        editor.insertSnippet(snippet, selection);
    }
}
/**
 * Inserts inline Doxygen comment ///< at the end of current line
 */
function insertInlineComment() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        return;
    }
    const selection = editor.selection;
    const document = editor.document;
    const line = document.lineAt(selection.start.line);
    const selectedText = document.getText(selection).trim();
    const lineText = line.text;
    // Check if line already has a ///< comment
    const inlineCommentMatch = lineText.match(/(\/\/\/<\s*)(.*)$/);
    if (inlineCommentMatch && inlineCommentMatch.index !== undefined) {
        const commentStartIndex = inlineCommentMatch.index + inlineCommentMatch[1].length;
        const pos = new vscode.Position(selection.start.line, commentStartIndex);
        const endPos = new vscode.Position(selection.start.line, lineText.length);
        editor.selection = new vscode.Selection(pos, endPos);
        return;
    }
    // Insert at the end of the line
    const descriptionPlaceholder = selectedText || 'описание';
    const hasTrailingSpace = lineText.endsWith(' ') || lineText.endsWith('\t');
    const spacePrefix = hasTrailingSpace || lineText.trim().length === 0 ? '' : ' ';
    const endOfLinePos = new vscode.Position(selection.start.line, lineText.length);
    const snippet = new vscode.SnippetString(`${spacePrefix}///< \${1:${descriptionPlaceholder}}`);
    editor.insertSnippet(snippet, endOfLinePos);
}
/**
 * Standard tag insertion (note, etc.)
 */
function insertTag(tagName) {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        return;
    }
    const selection = editor.selection;
    const document = editor.document;
    const line = document.lineAt(selection.start.line);
    const indentation = line.text.substring(0, line.firstNonWhitespaceCharacterIndex);
    const selectedText = document.getText(selection).trim();
    const snippetText = `/// @${tagName} \${1:${selectedText}}`;
    insertSmartSnippet(editor, line, selection, indentation, snippetText);
}
/**
 * Inserts /// @brief. If function is below, can suggest description hint
 */
function insertBriefTag() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        return;
    }
    const selection = editor.selection;
    const document = editor.document;
    const line = document.lineAt(selection.start.line);
    const selectedText = document.getText(selection).trim();
    // Check if there is a function signature below
    const allLines = getAllLines(document);
    const parsed = (0, parser_1.parseSignature)(allLines, selection.start.line);
    const indent = parsed ? parsed.indentation : line.text.substring(0, line.firstNonWhitespaceCharacterIndex);
    const hint = selectedText || (parsed?.name ? `Description of ${parsed.name}` : '');
    const snippetText = `/// @brief \${1:${hint}}`;
    insertSmartSnippet(editor, line, selection, indent, snippetText);
}
/**
 * Generates a helpful description placeholder based on return type
 */
function getReturnDescriptionPlaceholder(returnType) {
    if (!returnType) {
        return 'description';
    }
    const lower = returnType.toLowerCase();
    if (lower === 'bool') {
        return 'true on success, false otherwise';
    }
    if (lower.startsWith('std::vector') || lower.startsWith('qvector') || lower.startsWith('qlist')) {
        return 'list of items';
    }
    if (lower.startsWith('std::optional') || lower.startsWith('std::shared_ptr') || lower.startsWith('std::unique_ptr') || lower.endsWith('*')) {
        return `${returnType} or nullptr/nullopt`;
    }
    return `${returnType}`;
}
/**
 * Inserts /// @return with automatic return type detection
 */
function insertReturnTag() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        return;
    }
    const selection = editor.selection;
    const document = editor.document;
    const line = document.lineAt(selection.start.line);
    const selectedText = document.getText(selection).trim();
    const allLines = getAllLines(document);
    const parsed = (0, parser_1.parseSignature)(allLines, selection.start.line);
    const indent = parsed ? parsed.indentation : line.text.substring(0, line.firstNonWhitespaceCharacterIndex);
    if (parsed && !parsed.hasReturn) {
        vscode.window.showInformationMessage(`Функция ${parsed.name || ''} не возвращает значение (void или конструктор/деструктор).`);
    }
    const defaultPlaceholder = parsed?.returnType ? getReturnDescriptionPlaceholder(parsed.returnType) : 'description';
    const placeholder = selectedText || defaultPlaceholder;
    const snippetText = `/// @return \${1:${placeholder}}`;
    insertSmartSnippet(editor, line, selection, indent, snippetText);
}
/**
 * Tag @param with automatic detection of parameter from function signature below!
 */
function insertParamTag() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        return;
    }
    const selection = editor.selection;
    const document = editor.document;
    const line = document.lineAt(selection.start.line);
    const selectedText = document.getText(selection).trim();
    const allLines = getAllLines(document);
    const parsed = (0, parser_1.parseSignature)(allLines, selection.start.line);
    const indent = parsed ? parsed.indentation : line.text.substring(0, line.firstNonWhitespaceCharacterIndex);
    // If user has explicitly selected text that is NOT just a placeholder ('description', 'param', 'описание'), use it as param name
    const isPlaceholder = selectedText === 'description' || selectedText === 'param' || selectedText === 'описание';
    if (selectedText.length > 0 && !isPlaceholder) {
        const snippet = new vscode.SnippetString(`/// @param ${selectedText} \${1:description}`);
        editor.insertSnippet(snippet, selection);
        return;
    }
    if (!parsed || parsed.params.length === 0) {
        insertSmartSnippet(editor, line, selection, indent, `/// @param \${1:param} \${2:description}`);
        return;
    }
    const documented = collectDocumentedParams(allLines, parsed.functionLineIndex);
    const missing = parsed.params.filter(p => !documented.has(p));
    if (missing.length === 0) {
        vscode.window.setStatusBarMessage(`Doxygen: все параметры (${parsed.params.join(', ')}) уже задокументированы`, 3000);
        return;
    }
    // Prefer the param that follows the one on the cursor line (keeps signature order)
    let detectedParam = missing[0];
    const cursorMatch = line.text.match(/@param\s+([a-zA-Z_]\w*)/);
    if (cursorMatch) {
        const idx = parsed.params.indexOf(cursorMatch[1]);
        const nextMissing = parsed.params.slice(idx + 1).find(p => !documented.has(p));
        if (nextMissing) {
            detectedParam = nextMissing;
        }
    }
    const snippetText = `/// @param ${detectedParam} \${1:description}`;
    insertSmartSnippet(editor, line, selection, indent, snippetText);
}
/**
 * Collects param names already documented in the contiguous comment block directly above the function
 * (blank lines inside the block are tolerated).
 */
function collectDocumentedParams(allLines, functionLineIndex) {
    const documented = new Set();
    for (let i = functionLineIndex - 1; i >= 0; i--) {
        const trimmed = allLines[i].trim();
        if (trimmed.length === 0) {
            continue;
        }
        if (!trimmed.startsWith('//')) {
            break;
        }
        const match = trimmed.match(/@param(?:\[[^\]]*\])?\s+([a-zA-Z_]\w*)/);
        if (match) {
            documented.add(match[1]);
        }
    }
    return documented;
}
/**
 * Inserts ALL missing @param lines at once (each description is a tabstop)
 */
function insertAllParams() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        return;
    }
    const selection = editor.selection;
    const document = editor.document;
    const line = document.lineAt(selection.start.line);
    const allLines = getAllLines(document);
    const parsed = (0, parser_1.parseSignature)(allLines, selection.start.line);
    if (!parsed || parsed.params.length === 0) {
        vscode.window.setStatusBarMessage('Doxygen: параметры функции не найдены', 3000);
        return;
    }
    const documented = collectDocumentedParams(allLines, parsed.functionLineIndex);
    const missing = parsed.params.filter(p => !documented.has(p));
    if (missing.length === 0) {
        vscode.window.setStatusBarMessage('Doxygen: все параметры уже задокументированы', 3000);
        return;
    }
    const indent = parsed.indentation;
    const body = missing
        .map((p, i) => `/// @param ${p} \${${i + 1}:description}`)
        .join(`\n${indent}`);
    insertSmartSnippet(editor, line, selection, indent, body);
}
/**
 * Tag @tparam for template types
 */
function insertTParamTag() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        return;
    }
    const selection = editor.selection;
    const document = editor.document;
    const line = document.lineAt(selection.start.line);
    const selectedText = document.getText(selection).trim();
    const allLines = getAllLines(document);
    const parsed = (0, parser_1.parseSignature)(allLines, selection.start.line);
    const indent = parsed ? parsed.indentation : line.text.substring(0, line.firstNonWhitespaceCharacterIndex);
    if (selectedText.length > 0 && selectedText !== 'description') {
        const snippet = new vscode.SnippetString(`/// @tparam ${selectedText} \${1:description}`);
        editor.insertSnippet(snippet, selection);
        return;
    }
    let detectedTParam = 'T';
    if (parsed && parsed.templateParams.length > 0) {
        const documentedTParams = new Set();
        for (let i = Math.max(0, parsed.functionLineIndex - 25); i < parsed.functionLineIndex; i++) {
            const match = allLines[i].match(/@tparam\s+([a-zA-Z_]\w*)/);
            if (match) {
                documentedTParams.add(match[1]);
            }
        }
        const firstUndocumented = parsed.templateParams.find(p => !documentedTParams.has(p));
        detectedTParam = firstUndocumented || parsed.templateParams[0];
    }
    const snippetText = `/// @tparam ${detectedTParam} \${1:description}`;
    insertSmartSnippet(editor, line, selection, indent, snippetText);
}
/**
 * Smart block generation parsing function signature below cursor
 */
function generateDoxygenBlock() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        return;
    }
    const document = editor.document;
    const currentLineNumber = editor.selection.start.line;
    const allLines = getAllLines(document);
    const parsed = (0, parser_1.parseSignature)(allLines, currentLineNumber);
    let tabIndex = 1;
    let snippetLines = [];
    const indent = parsed ? parsed.indentation : (document.lineAt(currentLineNumber).text.match(/^\s*/)?.[0] || '');
    // 1. Brief
    const funcNameHint = parsed?.name ? ` ${parsed.name}` : '';
    snippetLines.push(`${indent}/// @brief \${${tabIndex++}:Description of${funcNameHint}}`);
    if (parsed) {
        // 2. Template params
        for (const tparam of parsed.templateParams) {
            snippetLines.push(`${indent}/// @tparam ${tparam} \${${tabIndex++}:description}`);
        }
        // 3. Parameters
        for (const param of parsed.params) {
            snippetLines.push(`${indent}/// @param ${param} \${${tabIndex++}:description}`);
        }
        // 4. Return type
        if (parsed.hasReturn) {
            const returnPlaceholder = getReturnDescriptionPlaceholder(parsed.returnType);
            snippetLines.push(`${indent}/// @return \${${tabIndex++}:${returnPlaceholder}}`);
        }
    }
    else {
        // Fallback default template if no function found below
        snippetLines.push(`${indent}/// @param \${${tabIndex++}:param} \${${tabIndex++}:description}`);
        snippetLines.push(`${indent}/// @return \${${tabIndex++}:description}`);
    }
    const snippetText = snippetLines.join('\n') + '\n';
    const targetLine = parsed ? parsed.functionLineIndex : currentLineNumber;
    const insertPosition = new vscode.Position(targetLine, 0);
    editor.insertSnippet(new vscode.SnippetString(snippetText), insertPosition);
}
function deactivate() { }
//# sourceMappingURL=extension.js.map