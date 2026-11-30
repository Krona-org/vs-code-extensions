const vscode = require('vscode');
const path = require('path');

/**
 * Определение целевого URI файла (из контекстного меню или активного редактора).
 * @param {vscode.Uri} [uri]
 * @returns {vscode.Uri | undefined}
 */
function resolveFileUri(uri) {
  if (uri && uri.scheme === 'file') {
    return uri;
  }
  return vscode.window.activeTextEditor?.document.uri;
}

/**
 * Создать парный файл реализации (.cpp) для заголовочного файла (.h, .hpp, .hxx, .hh)
 * @param {vscode.Uri} [uri]
 */
async function createCppFile(uri) {
  const sourceUri = resolveFileUri(uri);
  if (!sourceUri) {
    vscode.window.showErrorMessage('C++ Creator: Не выбран файл для создания .cpp.');
    return;
  }

  const sourcePath = sourceUri.fsPath;
  const ext = path.extname(sourcePath).toLowerCase();
  const dir = path.dirname(sourcePath);
  const baseName = path.basename(sourcePath, path.extname(sourcePath));
  const sourceFileName = path.basename(sourcePath);

  let targetExt = '.cpp';
  if (ext === '.hxx') {
    targetExt = '.cxx';
  } else if (ext === '.hh') {
    targetExt = '.cc';
  }

  const targetFileName = `${baseName}${targetExt}`;
  const targetUri = vscode.Uri.file(path.join(dir, targetFileName));

  try {
    await vscode.workspace.fs.stat(targetUri);
    const answer = await vscode.window.showInformationMessage(
      `Файл "${targetFileName}" уже существует. Открыть его?`,
      'Открыть',
      'Отмена'
    );
    if (answer === 'Открыть') {
      const doc = await vscode.workspace.openTextDocument(targetUri);
      await vscode.window.showTextDocument(doc);
    }
    return;
  } catch {
    // Файл не существует
  }

  try {
    const content = `#include "${sourceFileName}"\n\n`;
    const encoder = new TextEncoder();
    await vscode.workspace.fs.writeFile(targetUri, encoder.encode(content));

    const doc = await vscode.workspace.openTextDocument(targetUri);
    await vscode.window.showTextDocument(doc);

    vscode.window.showInformationMessage(`Создан файл: ${targetFileName}`);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    vscode.window.showErrorMessage(`Ошибка при создании файла "${targetFileName}": ${msg}`);
  }
}

/**
 * Создать парный заголовочный файл (.h) для файла реализации (.cpp, .cxx, .cc)
 * @param {vscode.Uri} [uri]
 */
async function createHeaderFile(uri) {
  const sourceUri = resolveFileUri(uri);
  if (!sourceUri) {
    vscode.window.showErrorMessage('C++ Creator: Не выбран файл для создания .h.');
    return;
  }

  const sourcePath = sourceUri.fsPath;
  const ext = path.extname(sourcePath).toLowerCase();
  const dir = path.dirname(sourcePath);
  const baseName = path.basename(sourcePath, path.extname(sourcePath));

  let targetExt = '.h';
  if (ext === '.cxx') {
    targetExt = '.hxx';
  } else if (ext === '.cc') {
    targetExt = '.hh';
  }

  const targetFileName = `${baseName}${targetExt}`;
  const targetUri = vscode.Uri.file(path.join(dir, targetFileName));

  try {
    await vscode.workspace.fs.stat(targetUri);
    const answer = await vscode.window.showInformationMessage(
      `Файл "${targetFileName}" уже существует. Открыть его?`,
      'Открыть',
      'Отмена'
    );
    if (answer === 'Открыть') {
      const doc = await vscode.workspace.openTextDocument(targetUri);
      await vscode.window.showTextDocument(doc);
    }
    return;
  } catch {
    // Файл не существует
  }

  try {
    const content = `#pragma once\n\n`;
    const encoder = new TextEncoder();
    await vscode.workspace.fs.writeFile(targetUri, encoder.encode(content));

    const doc = await vscode.workspace.openTextDocument(targetUri);
    await vscode.window.showTextDocument(doc);

    vscode.window.showInformationMessage(`Создан файл: ${targetFileName}`);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    vscode.window.showErrorMessage(`Ошибка при создании файла "${targetFileName}": ${msg}`);
  }
}

/**
 * Очистить дефолтные значения параметров (в C++ они указываются только в объявлении)
 */
function cleanDefaultArgs(argsStr) {
  if (!argsStr || !argsStr.trim()) return '';

  const params = [];
  let depthAngle = 0;
  let depthParen = 0;
  let current = '';

  for (let i = 0; i < argsStr.length; i++) {
    const char = argsStr[i];
    if (char === '<') depthAngle++;
    else if (char === '>') depthAngle--;
    else if (char === '(') depthParen++;
    else if (char === ')') depthParen--;
    else if (char === ',' && depthAngle === 0 && depthParen === 0) {
      params.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim()) {
    params.push(current.trim());
  }

  const cleaned = params.map(p => {
    let eqIdx = -1;
    let da = 0, dp = 0;
    for (let i = 0; i < p.length; i++) {
      if (p[i] === '<') da++;
      else if (p[i] === '>') da--;
      else if (p[i] === '(') dp++;
      else if (p[i] === ')') dp--;
      else if (p[i] === '=' && da === 0 && dp === 0) {
        eqIdx = i;
        break;
      }
    }
    if (eqIdx !== -1) {
      return p.slice(0, eqIdx).trim();
    }
    return p;
  });

  return cleaned.join(', ');
}

/**
 * Распарсить строку объявления в сигнатуру функции/метода
 */
function parseDeclaration(declStr, className) {
  let text = declStr.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ' ').replace(/\s+/g, ' ').trim();
  text = text.replace(/;\s*$/, '').trim();

  const leadingModifiers = ['virtual', 'explicit', 'static', 'inline', 'constexpr', 'friend', 'Q_INVOKABLE'];
  let changed = true;
  while (changed) {
    changed = false;
    for (const mod of leadingModifiers) {
      const regex = new RegExp(`^${mod}\\b\\s*`, 'i');
      if (regex.test(text)) {
        text = text.replace(regex, '').trim();
        changed = true;
      }
    }
  }

  text = text.replace(/\s+\b(override|final)\b/gi, '');
  text = text.replace(/\s*=\s*0\b/g, '');
  text = text.replace(/\s*=\s*(default|delete)\b/g, '');

  const firstParen = text.indexOf('(');
  const lastParen = text.lastIndexOf(')');
  if (firstParen === -1 || lastParen === -1 || lastParen <= firstParen) {
    return null;
  }

  const beforeArgs = text.slice(0, firstParen).trim();
  const argsStr = text.slice(firstParen + 1, lastParen).trim();
  const afterArgs = text.slice(lastParen + 1).trim();

  const cleanedArgs = cleanDefaultArgs(argsStr);

  let returnType = '';
  let funcName = '';

  const opMatch = beforeArgs.match(/(operator\s*[^a-zA-Z0-9_\s].*|operator\s+[A-Za-z0-9_]+|~?[A-Za-z0-9_]+)$/);
  if (opMatch) {
    funcName = opMatch[0].trim();
    returnType = beforeArgs.slice(0, opMatch.index).trim();
  } else {
    funcName = beforeArgs;
  }

  if (className && (funcName === className || funcName === `~${className}`)) {
    returnType = '';
  }

  let qualifiedName = funcName;
  if (className && !funcName.includes('::')) {
    qualifiedName = `${className}::${funcName}`;
  }

  const signature = `${returnType ? returnType + ' ' : ''}${qualifiedName}(${cleanedArgs})${afterArgs ? ' ' + afterArgs : ''}`;

  return {
    signature,
    funcName,
    qualifiedName,
    returnType,
    args: cleanedArgs,
    afterArgs
  };
}

/**
 * Сканирование контекста: извлечение объявления, имени класса и всех пространств имен (namespaces)
 */
function extractContextAndDeclaration(document, position) {
  const lineIndex = position.line;
  const totalLines = document.lineCount;

  let startLine = lineIndex;
  let endLine = lineIndex;

  while (endLine < totalLines) {
    const text = document.lineAt(endLine).text;
    if (text.includes(';')) break;
    if (text.includes('{') || text.includes('}')) break;
    endLine++;
  }

  while (startLine > 0) {
    const prevText = document.lineAt(startLine - 1).text;
    if (prevText.includes(';') || prevText.includes('{') || prevText.includes('}') ||
        /^\s*(public|protected|private|signals|slots|Q_SIGNALS)\s*:/i.test(prevText)) {
      break;
    }
    startLine--;
  }

  let declText = '';
  for (let l = startLine; l <= endLine; l++) {
    declText += document.lineAt(l).text + ' ';
  }

  // Проверка на Qt signals
  let isSignal = false;
  for (let l = startLine; l >= 0; l--) {
    const line = document.lineAt(l).text;
    if (/^\s*(signals|Q_SIGNALS)\s*:/i.test(line)) {
      isSignal = true;
      break;
    }
    if (/^\s*(public|protected|private)\s*:/i.test(line)) {
      break;
    }
  }

  // Сканируем вверх для поиска классов и пространств имен
  let className = '';
  const namespaces = [];
  let braceDepth = 0;

  for (let l = startLine; l >= 0; l--) {
    const line = document.lineAt(l).text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    for (let i = line.length - 1; i >= 0; i--) {
      if (line[i] === '}') {
        braceDepth++;
      } else if (line[i] === '{') {
        braceDepth--;
        if (braceDepth < 0) {
          for (let cl = l; cl >= Math.max(0, l - 5); cl--) {
            const checkLine = document.lineAt(cl).text;

            if (!className) {
              const classMatch = checkLine.match(/\b(?:class|struct)\s+(?:[A-Za-z0-9_]+\s+)?([A-Za-z0-9_]+)\b/);
              if (classMatch && classMatch[1] && classMatch[1] !== 'final') {
                className = classMatch[1];
                break;
              }
            }

            const nsMatch = checkLine.match(/\bnamespace\s+([A-Za-z0-9_:]+)/);
            if (nsMatch && nsMatch[1]) {
              const parts = nsMatch[1].split('::').filter(Boolean);
              for (let p = parts.length - 1; p >= 0; p--) {
                namespaces.push(parts[p]);
              }
              break;
            }
          }
          braceDepth = 0;
        }
      }
    }
  }

  namespaces.reverse();

  return {
    declText,
    className,
    namespaces,
    isSignal
  };
}

/**
 * Получить упорядоченный список всех объявлений методов в данном классе или пространстве имен в .h файле
 */
function extractMethodsInScope(document, className) {
  const text = document.getText();
  const methods = [];

  let searchRangeText = text;
  if (className) {
    const classRegex = new RegExp(`\\b(?:class|struct)\\s+(?:[A-Za-z0-9_]+\\s+)?${className}\\b[^{]*\\{`, 'm');
    const match = classRegex.exec(text);
    if (match) {
      const openBrace = match.index + match[0].length - 1;
      let depth = 1;
      let closeBrace = -1;
      for (let i = openBrace + 1; i < text.length; i++) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}') {
          depth--;
          if (depth === 0) {
            closeBrace = i;
            break;
          }
        }
      }
      if (closeBrace !== -1) {
        searchRangeText = text.slice(openBrace + 1, closeBrace);
      }
    }
  }

  const declRegex = /([^;{}]+);/g;
  let m;
  while ((m = declRegex.exec(searchRangeText)) !== null) {
    const stmt = m[1].replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '').trim();
    if (stmt.includes('(') && stmt.includes(')') && !/^\s*(typedef|using|enum)\b/.test(stmt)) {
      const parsed = parseDeclaration(stmt, className);
      if (parsed && parsed.funcName) {
        methods.push({
          funcName: parsed.funcName,
          qualifiedName: parsed.qualifiedName
        });
      }
    }
  }

  return methods;
}

/**
 * Найти диапазон [startOffset, endOffset] реализации метода в тексте .cpp файла.
 * Корректно находит закрывающую фигурную скобку '}' метода с учетом вложенных блоков и строк.
 */
function findMethodRangeInCpp(targetText, qualifiedName) {
  const escaped = qualifiedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`\\b${escaped}\\s*\\(`, 'm');
  const match = regex.exec(targetText);
  if (!match) return null;

  const matchStart = match.index;
  let lineStart = targetText.lastIndexOf('\n', matchStart);
  lineStart = (lineStart === -1) ? 0 : lineStart + 1;

  const openBrace = targetText.indexOf('{', matchStart);
  if (openBrace === -1) return null;

  let depth = 0;
  let inString = false;
  let inChar = false;
  let inLineComment = false;
  let inBlockComment = false;
  let endIdx = -1;

  for (let i = openBrace; i < targetText.length; i++) {
    const c = targetText[i];
    const next = targetText[i + 1];

    if (inLineComment) {
      if (c === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (c === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inString) {
      if (c === '\\') { i++; continue; }
      if (c === '"') inString = false;
      continue;
    }
    if (inChar) {
      if (c === '\\') { i++; continue; }
      if (c === "'") inChar = false;
      continue;
    }

    if (c === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (c === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (c === '"') { inString = true; continue; }
    if (c === "'") { inChar = true; continue; }

    if (c === '{') {
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0) {
        endIdx = i;
        break;
      }
    }
  }

  if (endIdx === -1) return null;

  let endLine = endIdx + 1;
  if (targetText[endLine] === '\r') endLine++;
  if (targetText[endLine] === '\n') endLine++;

  return {
    startOffset: lineStart,
    endOffset: endLine
  };
}

/**
 * Основная команда: Перейти к определению или создать его в .cpp,
 * строго соблюдая порядок следования методов из .h файла и пространства имен.
 */
async function revealOrCreateDefinition() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;

  const document = editor.document;
  const position = editor.selection.active;
  const sourcePath = document.uri.fsPath;
  const ext = path.extname(sourcePath).toLowerCase();

  // Если это не заголовочный файл, вызываем встроенный переход к определению
  if (!['.h', '.hpp', '.hxx', '.hh'].includes(ext)) {
    await vscode.commands.executeCommand('editor.action.revealDefinition');
    return;
  }

  // 1. Сначала пробуем встроенный поиск определения через языковой сервер (clangd/cpptools)
  try {
    const locations = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', document.uri, position);
    if (locations && locations.length > 0) {
      const cppLocation = locations.find(loc => {
        const p = (loc.uri || loc.targetUri)?.fsPath || '';
        return /\.(cpp|cxx|cc|c)$/i.test(p);
      });
      if (cppLocation) {
        const targetUri = cppLocation.uri || cppLocation.targetUri;
        const targetRange = cppLocation.range || cppLocation.targetRange;
        const targetDoc = await vscode.workspace.openTextDocument(targetUri);
        const targetEditor = await vscode.window.showTextDocument(targetDoc);
        if (targetRange) {
          targetEditor.selection = new vscode.Selection(targetRange.start, targetRange.start);
          targetEditor.revealRange(targetRange, vscode.TextEditorRevealType.InCenter);
        }
        return;
      }
    }
  } catch {
    // Продолжаем собственной логикой
  }

  // 2. Извлекаем контекст (сигнатура метода, класс, пространства имен)
  const info = extractContextAndDeclaration(document, position);

  if (info.isSignal) {
    vscode.window.showInformationMessage('В Qt сигналы (signals) генерируются MOC и не требуют реализации в .cpp.');
    return;
  }

  if (!info.declText || !info.declText.includes('(')) {
    await vscode.commands.executeCommand('editor.action.revealDefinition');
    return;
  }

  const parsed = parseDeclaration(info.declText, info.className);
  if (!parsed) {
    await vscode.commands.executeCommand('editor.action.revealDefinition');
    return;
  }

  // 3. Определяем парный .cpp файл
  const dir = path.dirname(sourcePath);
  const baseName = path.basename(sourcePath, ext);
  let targetExt = '.cpp';
  if (ext === '.hxx') targetExt = '.cxx';
  else if (ext === '.hh') targetExt = '.cc';

  const targetFileName = `${baseName}${targetExt}`;
  const targetUri = vscode.Uri.file(path.join(dir, targetFileName));

  let cppExists = true;
  try {
    await vscode.workspace.fs.stat(targetUri);
  } catch {
    cppExists = false;
  }

  // 4. Если .cpp файла ещё нет — создаём его с пространствами имен и определением
  if (!cppExists) {
    let content = `#include "${path.basename(sourcePath)}"\n\n`;
    if (info.namespaces.length > 0) {
      for (const ns of info.namespaces) {
        content += `namespace ${ns} {\n`;
      }
      content += `\n${parsed.signature}\n{\n    \n}\n\n`;
      for (let i = info.namespaces.length - 1; i >= 0; i--) {
        content += `} // namespace ${info.namespaces[i]}\n`;
      }
    } else {
      content += `${parsed.signature}\n{\n    \n}\n`;
    }

    const encoder = new TextEncoder();
    await vscode.workspace.fs.writeFile(targetUri, encoder.encode(content));

    const targetDoc = await vscode.workspace.openTextDocument(targetUri);
    const targetEditor = await vscode.window.showTextDocument(targetDoc);

    const targetText = targetDoc.getText();
    const funcIdx = targetText.indexOf(parsed.funcName);
    if (funcIdx !== -1) {
      const openBraceIdx = targetText.indexOf('{', funcIdx);
      if (openBraceIdx !== -1) {
        const bracePos = targetDoc.positionAt(openBraceIdx);
        const pos = new vscode.Position(bracePos.line + 1, 4);
        targetEditor.selection = new vscode.Selection(pos, pos);
        targetEditor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
      }
    }
    vscode.window.showInformationMessage(`Создан ${targetFileName} и добавлено определение: ${parsed.qualifiedName}`);
    return;
  }

  // 5. Если .cpp уже существует — проверяем, есть ли там уже реализация
  const targetDoc = await vscode.workspace.openTextDocument(targetUri);
  const targetText = targetDoc.getText();

  const existingRange = findMethodRangeInCpp(targetText, parsed.qualifiedName);
  if (existingRange) {
    // Определение уже существует в .cpp — просто переходим к нему!
    const targetEditor = await vscode.window.showTextDocument(targetDoc);
    const pos = targetDoc.positionAt(existingRange.startOffset);
    targetEditor.selection = new vscode.Selection(pos, pos);
    targetEditor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
    return;
  }

  // 6. Реализации нет: ВЫЧИСЛЯЕМ ПРАВИЛЬНУЮ ТОЧКУ ВСТАВКИ ПО ПОРЯДКУ ИЗ .H ФАЙЛА
  const allMethodsInH = extractMethodsInScope(document, info.className);
  const currentIdx = allMethodsInH.findIndex(m => m.funcName === parsed.funcName);

  let insertOffset = -1;
  let insertType = 'namespace'; // 'after', 'before', 'namespace'

  if (currentIdx !== -1) {
    // А) Ищем ближайший ПРЕДЫДУЩИЙ метод из .h, который уже реализован в .cpp
    for (let i = currentIdx - 1; i >= 0; i--) {
      const prevMethod = allMethodsInH[i];
      const prevRange = findMethodRangeInCpp(targetText, prevMethod.qualifiedName);
      if (prevRange) {
        insertOffset = prevRange.endOffset;
        insertType = 'after';
        break;
      }
    }

    // Б) Если ни один из предыдущих методов не реализован в .cpp, ищем ближайший СЛЕДУЮЩИЙ
    if (insertOffset === -1) {
      for (let i = currentIdx + 1; i < allMethodsInH.length; i++) {
        const nextMethod = allMethodsInH[i];
        const nextRange = findMethodRangeInCpp(targetText, nextMethod.qualifiedName);
        if (nextRange) {
          insertOffset = nextRange.startOffset;
          insertType = 'before';
          break;
        }
      }
    }
  }

  let codeToInsert = '';

  if (insertType === 'after') {
    // Вставляем сразу после предыдущего метода с отступом в одну пустую строку
    codeToInsert = `\n${parsed.signature}\n{\n    \n}\n`;
  } else if (insertType === 'before') {
    // Вставляем перед следующим методом
    codeToInsert = `${parsed.signature}\n{\n    \n}\n\n`;
  } else {
    // Ни одного соседнего метода не найдено в .cpp — вставляем внутрь пространства имен или в конец
    if (info.namespaces.length > 0) {
      const innermostNs = info.namespaces[info.namespaces.length - 1];
      const closeNsRegex = new RegExp(`\\}\\s*\\/\\/\\s*namespace\\s+${innermostNs}\\b`, 'i');
      const closeMatch = closeNsRegex.exec(targetText);

      if (closeMatch) {
        insertOffset = closeMatch.index;
        codeToInsert = `${parsed.signature}\n{\n    \n}\n\n`;
      } else {
        insertOffset = targetText.length;
        let nsBlock = '\n';
        for (const ns of info.namespaces) {
          nsBlock += `namespace ${ns} {\n`;
        }
        nsBlock += `\n${parsed.signature}\n{\n    \n}\n\n`;
        for (let i = info.namespaces.length - 1; i >= 0; i--) {
          nsBlock += `} // namespace ${info.namespaces[i]}\n`;
        }
        codeToInsert = nsBlock;
      }
    } else {
      insertOffset = targetText.length;
      codeToInsert = `\n${parsed.signature}\n{\n    \n}\n`;
    }
  }

  const edit = new vscode.WorkspaceEdit();
  const insertPos = targetDoc.positionAt(insertOffset);
  edit.insert(targetUri, insertPos, codeToInsert);
  await vscode.workspace.applyEdit(edit);
  await targetDoc.save();

  // 7. Открываем .cpp и ставим курсор внутрь тела созданного метода { ... }
  const targetEditor = await vscode.window.showTextDocument(targetDoc);
  const updatedText = targetDoc.getText();
  const funcIdx = updatedText.indexOf(parsed.funcName, insertOffset);
  if (funcIdx !== -1) {
    const openBraceIdx = updatedText.indexOf('{', funcIdx);
    if (openBraceIdx !== -1) {
      const bracePos = targetDoc.positionAt(openBraceIdx);
      const pos = new vscode.Position(bracePos.line + 1, 4);
      targetEditor.selection = new vscode.Selection(pos, pos);
      targetEditor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
    }
  }

  vscode.window.showInformationMessage(`Добавлено определение: ${parsed.qualifiedName}`);
}

/**
 * Активация расширения
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand('cpp-creator.createCppFile', createCppFile),
    vscode.commands.registerCommand('cpp-creator.createHeaderFile', createHeaderFile),
    vscode.commands.registerCommand('cpp-creator.revealDefinition', revealOrCreateDefinition)
  );
}

function deactivate() {}

module.exports = {
  activate,
  deactivate
};
