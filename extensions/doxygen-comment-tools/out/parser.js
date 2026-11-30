"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.findNextCodeLine = findNextCodeLine;
exports.parseSignature = parseSignature;
/**
 * Removes string literals, comments and trims unnecessary tokens
 */
function cleanCode(code) {
    return code
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '')
        .replace(/"(?:[^"\\]|\\.)*"/g, '""')
        .replace(/'(?:[^'\\]|\\.)*'/g, "''");
}
/**
 * Finds the next line that contains actual code (skips empty lines and comments /// or // or /*)
 */
function findNextCodeLine(lines, startLine) {
    let inBlockComment = false;
    for (let i = startLine; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (trimmed.length === 0) {
            continue;
        }
        if (inBlockComment) {
            if (trimmed.includes('*/')) {
                inBlockComment = false;
            }
            continue;
        }
        if (trimmed.startsWith('/*')) {
            if (!trimmed.includes('*/')) {
                inBlockComment = true;
            }
            continue;
        }
        if (trimmed.startsWith('//')) {
            continue;
        }
        return i;
    }
    return startLine;
}
/**
 * Cleans modifiers like virtual, static, inline, explicit, friend, constexpr, consteval, Q_SLOT from return type
 */
function cleanReturnType(rawType) {
    const cleaned = rawType
        .replace(/\b(virtual|static|inline|explicit|friend|constexpr|consteval|Q_SLOT|Q_SIGNAL)\b/g, '')
        .trim();
    return cleaned;
}
/**
 * Parses lines starting from the given line to find a C/C++ function/method/constructor signature.
 */
function parseSignature(lines, startLine) {
    // First, find the actual code line (skip existing comments and blanks)
    const actualCodeLine = findNextCodeLine(lines, startLine);
    if (actualCodeLine >= lines.length) {
        return null;
    }
    let accumulated = '';
    let foundEnd = false;
    let templateParams = [];
    // Check if previous lines contain a template <...>
    for (let i = Math.max(0, actualCodeLine - 5); i < actualCodeLine; i++) {
        const line = lines[i]?.trim() || '';
        const tmplMatch = line.match(/template\s*<([^>]+)>/);
        if (tmplMatch) {
            templateParams = parseTemplateArgs(tmplMatch[1]);
        }
    }
    // Accumulate lines until the parameter list is closed AND a body '{' or ';' appears at paren depth 0.
    // Braces/semicolons inside the parameter list (e.g. default values "= {}", "= QString{}") are ignored.
    let parenDepth = 0;
    let parenOpened = false;
    for (let i = actualCodeLine; i < Math.min(lines.length, actualCodeLine + 30); i++) {
        const line = lines[i];
        accumulated += ' ' + line;
        const scan = cleanCode(line);
        for (let k = 0; k < scan.length; k++) {
            const c = scan[k];
            if (c === '(') {
                parenDepth++;
                parenOpened = true;
            }
            else if (c === ')') {
                parenDepth = Math.max(0, parenDepth - 1);
            }
            else if ((c === '{' || c === ';') && parenDepth === 0) {
                foundEnd = true;
                break;
            }
        }
        if (foundEnd) {
            break;
        }
        // Parameter list closed without body yet: allow trailing qualifiers on following lines
        // (const, override, noexcept, -> type) but stop if next code line starts a new declaration.
        if (parenOpened && parenDepth === 0) {
            const next = (lines[i + 1] || '').trim();
            if (!/^(const|override|final|noexcept|volatile|&|->|=|\{|;|:|requires|Q_DECL)/.test(next)) {
                foundEnd = true;
                break;
            }
        }
    }
    if (!foundEnd && !accumulated.includes(')')) {
        return null;
    }
    const cleaned = cleanCode(accumulated).trim();
    // Also check if template is part of the accumulated lines
    const inlineTmpl = cleaned.match(/template\s*<([^>]+)>/);
    if (inlineTmpl && templateParams.length === 0) {
        templateParams = parseTemplateArgs(inlineTmpl[1]);
    }
    // Match signature: [return_type] name(params) [qualifiers...] [{/;]
    // Find the opening parenthesis of the function parameters (respecting angle brackets <...>)
    let depthAngle = 0;
    let firstParen = -1;
    for (let i = 0; i < cleaned.length; i++) {
        const c = cleaned[i];
        if (c === '<')
            depthAngle++;
        else if (c === '>')
            depthAngle = Math.max(0, depthAngle - 1);
        else if (c === '(' && depthAngle === 0) {
            firstParen = i;
            break;
        }
    }
    if (firstParen === -1) {
        return null;
    }
    // Find the matching closing parenthesis for function arguments (respecting nested parentheses & angles)
    let depthParen = 0;
    let closingParen = -1;
    for (let i = firstParen; i < cleaned.length; i++) {
        const c = cleaned[i];
        if (c === '(')
            depthParen++;
        else if (c === ')') {
            depthParen--;
            if (depthParen === 0) {
                closingParen = i;
                break;
            }
        }
    }
    if (closingParen === -1 || closingParen <= firstParen) {
        return null;
    }
    const beforeParen = cleaned.substring(0, firstParen).trim();
    const insideParen = cleaned.substring(firstParen + 1, closingParen).trim();
    const afterParen = cleaned.substring(closingParen + 1).replace(/[{;].*$/, '').trim();
    // Extract function name
    const tokens = beforeParen.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) {
        return null;
    }
    let rawName = tokens[tokens.length - 1];
    // Clean up pointer/reference markers attached to name
    const nameOnly = rawName.replace(/^[*&~]+/, '');
    // Check for trailing return type: auto foo() -> int
    let returnType = '';
    const trailingMatch = afterParen.match(/->\s*([^;{]+)/);
    if (trailingMatch) {
        returnType = trailingMatch[1].trim();
    }
    else {
        const returnTypeTokens = tokens.slice(0, tokens.length - 1);
        const prefixMarkers = rawName.match(/^[*&]+/);
        let baseReturnType = returnTypeTokens.join(' ');
        if (prefixMarkers) {
            baseReturnType += (baseReturnType ? ' ' : '') + prefixMarkers[0];
        }
        returnType = cleanReturnType(baseReturnType);
    }
    // Determine return type
    let hasReturn = true;
    if (!returnType ||
        returnType === 'void' ||
        returnType.endsWith(' void') ||
        nameOnly.startsWith('~') || // Destructor
        tokens.length === 1 // Constructor or macro
    ) {
        hasReturn = false;
        if (returnType === 'void' || returnType.endsWith(' void')) {
            returnType = 'void';
        }
    }
    // Parse parameters
    const params = parseParameters(insideParen);
    return {
        name: nameOnly,
        templateParams,
        params,
        returnType: hasReturn ? returnType : undefined,
        hasReturn,
        indentation: getIndentation(lines[actualCodeLine] || ''),
        functionLineIndex: actualCodeLine
    };
}
/**
 * Splits template arguments like "typename T, int N = 0, class Allocator" into names ["T", "N", "Allocator"]
 */
function parseTemplateArgs(tmplContent) {
    const parts = splitByComma(tmplContent);
    const results = [];
    for (const part of parts) {
        const trimmed = part.split('=')[0].trim(); // Remove default values
        const tokens = trimmed.split(/\s+/);
        const name = tokens[tokens.length - 1];
        if (name && /^[a-zA-Z_]\w*$/.test(name)) {
            results.push(name);
        }
    }
    return results;
}
/**
 * Splits parameter list respecting nested templates/brackets and extracts parameter names.
 */
function parseParameters(paramString) {
    if (!paramString.trim() || paramString.trim() === 'void') {
        return [];
    }
    const parts = splitByComma(paramString);
    const names = [];
    for (const part of parts) {
        const withoutDefault = part.split('=')[0].trim();
        // Remove trailing attributes / alignments
        const cleaned = withoutDefault.replace(/\[.*\]/g, '').trim();
        // If parameter ends with * or &, e.g. "const STrendPen &" (unnamed param in C++)
        if (/[*&]\s*$/.test(cleaned)) {
            const typeWithoutPtr = cleaned.replace(/[*&]+$/, '').trim();
            const typeTokens = typeWithoutPtr.split(/\s+/).filter(Boolean);
            let typeName = typeTokens[typeTokens.length - 1] || 'param';
            typeName = typeName.replace(/^.*::/, '');
            // lowercase first letter
            const generatedName = typeName.charAt(0).toLowerCase() + typeName.slice(1);
            names.push(generatedName);
            continue;
        }
        // Standard named parameter: identifier at the end
        const match = cleaned.match(/([a-zA-Z_]\w*)\s*$/);
        if (match) {
            names.push(match[1]);
        }
    }
    return names;
}
/**
 * Helper to split strings by comma while ignoring commas inside <...> or (...)
 */
function splitByComma(input) {
    const parts = [];
    let current = '';
    let depthAngle = 0;
    let depthParen = 0;
    let depthBrace = 0;
    for (let i = 0; i < input.length; i++) {
        const char = input[i];
        if (char === '<')
            depthAngle++;
        else if (char === '>')
            depthAngle = Math.max(0, depthAngle - 1);
        else if (char === '(')
            depthParen++;
        else if (char === ')')
            depthParen = Math.max(0, depthParen - 1);
        else if (char === '{')
            depthBrace++;
        else if (char === '}')
            depthBrace = Math.max(0, depthBrace - 1);
        if (char === ',' && depthAngle === 0 && depthParen === 0 && depthBrace === 0) {
            parts.push(current.trim());
            current = '';
        }
        else {
            current += char;
        }
    }
    if (current.trim()) {
        parts.push(current.trim());
    }
    return parts;
}
function getIndentation(line) {
    const match = line.match(/^(\s*)/);
    return match ? match[1] : '';
}
//# sourceMappingURL=parser.js.map