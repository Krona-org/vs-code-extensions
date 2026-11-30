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
exports.WorkspaceScanner = exports.DEFAULT_IGNORE_PATTERNS = void 0;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const detector_1 = require("./detector");
exports.DEFAULT_IGNORE_PATTERNS = [
    'build',
    'cmake-build-*',
    'build-*',
    'out',
    '.git',
    '.svn',
    '.hg',
    '.vscode',
    '.vs',
    '.idea',
    '.clangd',
    '.cache',
    'CMakeFiles',
    '_deps',
    'vcpkg_installed',
    'node_modules',
    'third_party',
    '3rdparty',
    '3rd_party',
    'external',
    'vendor',
    'bin',
    'obj',
    'dist',
    'vscode-cmake-generator'
];
const QMAKE_QT_MAP = {
    core: 'Core',
    gui: 'Gui',
    widgets: 'Widgets',
    network: 'Network',
    printsupport: 'PrintSupport',
    qml: 'Qml',
    quick: 'Quick',
    quickwidgets: 'QuickWidgets',
    svg: 'Svg',
    xml: 'Xml',
    sql: 'Sql',
    serialbus: 'SerialBus',
    serialport: 'SerialPort',
    virtualkeyboard: 'VirtualKeyboard',
    multimedia: 'Multimedia',
    concurrent: 'Concurrent',
    testlib: 'Test',
    opengl: 'OpenGL'
};
class WorkspaceScanner {
    sourceExtensions = new Set(['.c', '.cpp', '.cxx', '.cc', '.mm']);
    headerExtensions = new Set(['.h', '.hpp', '.hxx', '.hh']);
    exactIgnoreNames = new Set();
    exactIgnorePaths = new Set();
    wildcardRegexes = [];
    static MAX_FILE_SIZE_BYTES = 1024 * 1024; // 1 MB
    static FILE_READ_CONCURRENCY = 32;
    constructor(customIgnorePatterns) {
        const mergedPatterns = new Set([
            ...exports.DEFAULT_IGNORE_PATTERNS,
            ...(customIgnorePatterns ?? [])
        ]);
        for (const rawPattern of mergedPatterns) {
            const normalized = rawPattern.trim().replace(/\\/g, '/').replace(/\/+$/, '');
            if (!normalized) {
                continue;
            }
            if (normalized.includes('*') || normalized.includes('?')) {
                this.wildcardRegexes.push(this.globToRegExp(normalized));
            }
            else if (normalized.includes('/')) {
                this.exactIgnorePaths.add(normalized);
            }
            else {
                this.exactIgnoreNames.add(normalized);
            }
        }
    }
    async scan(rootPath, qtVersionPreference = 'Auto', additionalSourceDirectories = [], isCancelled) {
        const detector = new detector_1.DependencyDetector();
        const sources = [];
        const headers = [];
        const uiFiles = [];
        const qrcFiles = [];
        const protoFiles = [];
        const rcFiles = [];
        const proFiles = [];
        const includeDirSet = new Set();
        const filesToAnalyze = [];
        const visitedDirs = new Set();
        // Build list of root directories to scan (rootPath + resolved additionalSourceDirectories)
        const rootsToScan = [path.resolve(rootPath)];
        for (const extraDir of additionalSourceDirectories) {
            if (!extraDir || !extraDir.trim()) {
                continue;
            }
            const resolvedExtra = path.resolve(rootPath, extraDir.trim());
            if (fs.existsSync(resolvedExtra)) {
                rootsToScan.push(resolvedExtra);
            }
        }
        // 1. Traverse all root and additional directories in parallel
        await Promise.all(rootsToScan.map((scanDir) => this.collectFiles(scanDir, rootPath, visitedDirs, sources, headers, uiFiles, qrcFiles, protoFiles, rcFiles, proFiles, includeDirSet, filesToAnalyze, detector, isCancelled)));
        // 1b. Parse legacy qmake (.pro/.pri) files to discover extra include paths, targets, defines, libs, and explicit sources/headers
        const qmakeInfo = await this.parseQmakeProject(proFiles, rootPath, detector);
        for (const inc of qmakeInfo.includePaths) {
            if (!this.shouldIgnore(path.basename(inc), inc)) {
                includeDirSet.add(inc);
            }
        }
        if (qmakeInfo.includePaths.some((p) => p.startsWith('..'))) {
            includeDirSet.add('..');
        }
        const currentSources = new Set(sources);
        for (const src of qmakeInfo.sources) {
            if (!currentSources.has(src)) {
                sources.push(src);
                currentSources.add(src);
                const fullPath = path.resolve(rootPath, src);
                filesToAnalyze.push({ fullPath, relPath: src, isHeader: false });
            }
        }
        const currentHeaders = new Set(headers);
        for (const hdr of qmakeInfo.headers) {
            if (!currentHeaders.has(hdr)) {
                headers.push(hdr);
                currentHeaders.add(hdr);
                const fullPath = path.resolve(rootPath, hdr);
                filesToAnalyze.push({ fullPath, relPath: hdr, isHeader: true });
            }
        }
        if (qmakeInfo.defines.includes('PROTOBUF_USE_DLLS') ||
            qmakeInfo.includePaths.some((p) => /protobuf/i.test(p))) {
            detector.setHasProtobuf(true);
        }
        // Filter out pre-generated .pb.cc / .pb.h matching discovered .proto stems
        if (protoFiles.length > 0) {
            const protoStems = new Set(protoFiles.map((p) => path.basename(p, '.proto').toLowerCase()));
            this.filterOutGeneratedProtoFiles(sources, protoStems, '.pb.cc');
            this.filterOutGeneratedProtoFiles(headers, protoStems, '.pb.h');
        }
        // 2. Analyze collected C/C++ files in parallel
        await this.analyzeFilesConcurrently(filesToAnalyze, detector, isCancelled);
        // 3. Validate #include "ui_*.h" against discovered *.ui files
        const missingUiIncludes = this.validateUiIncludes(uiFiles, detector.getUiIncludeReferences());
        // 4. Format and sort include directories
        const includeDirs = Array.from(includeDirSet).sort((a, b) => {
            if (a === '.' || a === '')
                return -1;
            if (b === '.' || b === '')
                return 1;
            if (a === 'include' || a === 'src')
                return -1;
            if (b === 'include' || b === 'src')
                return 1;
            return a.localeCompare(b);
        });
        const hasMain = detector.getHasMain();
        const detectedPackages = detector.getDetectedPackages(qtVersionPreference);
        const folderName = path.basename(rootPath);
        const sanitizedName = folderName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'MyProject';
        const suggestedProjectName = qmakeInfo.target || sanitizedName;
        return {
            rootPath,
            sources: sources.sort(),
            headers: headers.sort(),
            uiFiles: uiFiles.sort(),
            qrcFiles: qrcFiles.sort(),
            protoFiles: protoFiles.sort(),
            rcFiles: rcFiles.sort(),
            qmakeDefines: qmakeInfo.defines,
            qmakeLibDirs: qmakeInfo.libDirs,
            qmakeLibs: qmakeInfo.libs,
            win32SystemLibs: detector.getWin32SystemLibs(),
            includeDirs,
            hasMain,
            mainFiles: detector.getMainFiles().sort(),
            detectedPackages,
            missingUiIncludes,
            suggestedTargetType: hasMain ? 'executable' : 'static_library',
            suggestedProjectName
        };
    }
    filterOutGeneratedProtoFiles(fileList, protoStems, suffix) {
        for (let i = fileList.length - 1; i >= 0; i--) {
            const base = path.basename(fileList[i]).toLowerCase();
            if (base.endsWith(suffix)) {
                const stem = base.slice(0, -suffix.length);
                if (protoStems.has(stem)) {
                    fileList.splice(i, 1);
                }
            }
        }
    }
    /**
     * Parses legacy qmake (.pro) and included (.pri) files for DEFINES, INCLUDEPATH, TARGET, and LIBS
     */
    async parseQmakeProject(proFiles, rootPath, detector) {
        const result = {
            target: undefined,
            defines: [],
            includePaths: [],
            libs: [],
            libDirs: [],
            sources: [],
            headers: []
        };
        if (proFiles.length === 0) {
            return result;
        }
        const definesSet = new Set();
        const includePathSet = new Set();
        const libsSet = new Set();
        const libDirsSet = new Set();
        const extraSourcesSet = new Set();
        const extraHeadersSet = new Set();
        const visitedFiles = new Set();
        const parseFileRecursive = async (filePath) => {
            const normalizedPath = path.resolve(filePath);
            if (visitedFiles.has(normalizedPath) || !fs.existsSync(normalizedPath)) {
                return;
            }
            visitedFiles.add(normalizedPath);
            const fileDir = path.dirname(normalizedPath);
            try {
                const raw = await fs.promises.readFile(normalizedPath, 'utf8');
                // Strip comments (#...) and join backslash-continued lines
                const noComments = raw.replace(/#.*$/gm, '');
                const joinedLines = noComments.replace(/\\\r?\n/g, ' ');
                // 1. TARGET = ...
                if (!result.target) {
                    const targetMatch = /\bTARGET\s*=\s*([^\s\r\n#]+)/.exec(joinedLines);
                    if (targetMatch && targetMatch[1]) {
                        const candidate = targetMatch[1].replace(/["']/g, '').trim();
                        if (candidate && candidate !== 'app' && candidate !== 'lib') {
                            result.target = candidate;
                        }
                    }
                }
                // 2. DEFINES += ...
                const defineRegex = /\bDEFINES\s*\+?=\s*([^\r\n]+)/g;
                let match;
                while ((match = defineRegex.exec(joinedLines)) !== null) {
                    const tokens = match[1].trim().split(/\s+/);
                    for (const token of tokens) {
                        const cleaned = token.replace(/^["']|["']$/g, '').trim();
                        if (cleaned && /^[A-Za-z_][A-Za-z0-9_=(value)"'-]*$/.test(cleaned)) {
                            definesSet.add(cleaned);
                        }
                    }
                }
                // 2b. QT += ...
                const qtRegex = /\bQT\s*\+?=\s*([^\r\n]+)/g;
                while ((match = qtRegex.exec(joinedLines)) !== null) {
                    const tokens = match[1].trim().split(/\s+/);
                    for (const token of tokens) {
                        const mapped = QMAKE_QT_MAP[token.toLowerCase().trim()];
                        if (mapped && detector) {
                            detector.addQtComponent(mapped);
                        }
                    }
                }
                // 3. INCLUDEPATH += ...
                const incRegex = /\bINCLUDEPATH\s*\+?=\s*([^\r\n]+)/g;
                while ((match = incRegex.exec(joinedLines)) !== null) {
                    const tokens = match[1].trim().split(/\s+/);
                    for (const token of tokens) {
                        let cleaned = token.replace(/^["']|["']$/g, '').trim();
                        if (!cleaned || cleaned.startsWith('-L') || cleaned.startsWith('-l')) {
                            continue;
                        }
                        // Replace $$PWD or $${PWD}
                        cleaned = cleaned.replace(/\$\$\{?PWD\}?/g, fileDir);
                        const resolvedInc = path.isAbsolute(cleaned)
                            ? cleaned
                            : path.resolve(fileDir, cleaned);
                        if (fs.existsSync(resolvedInc)) {
                            const relToRoot = path.relative(rootPath, resolvedInc).replace(/\\/g, '/');
                            includePathSet.add(relToRoot === '' ? '.' : relToRoot);
                        }
                    }
                }
                // 4. include(...) or include (...)
                const priRegex = /\binclude\s*\(\s*([^)]+)\s*\)/g;
                while ((match = priRegex.exec(joinedLines)) !== null) {
                    let priPath = match[1].replace(/["']/g, '').trim();
                    priPath = priPath.replace(/\$\$\{?PWD\}?/g, fileDir);
                    const resolvedPri = path.isAbsolute(priPath)
                        ? priPath
                        : path.resolve(fileDir, priPath);
                    await parseFileRecursive(resolvedPri);
                }
                // 5. LIBS += ...
                const libsRegex = /\bLIBS\s*\+?=\s*([^\r\n]+)/g;
                while ((match = libsRegex.exec(joinedLines)) !== null) {
                    const lineVal = match[1];
                    // Match -L<path>
                    const libDirMatches = lineVal.match(/-L(?:'([^']+)'|"([^"]+)"|([^\s]+))/g);
                    if (libDirMatches) {
                        for (const m of libDirMatches) {
                            let dirPart = m.substring(2).replace(/^['"]|['"]$/g, '').trim();
                            dirPart = dirPart.replace(/\$\$\{?PWD\}?/g, fileDir);
                            const resolvedDir = path.isAbsolute(dirPart)
                                ? dirPart
                                : path.resolve(fileDir, dirPart);
                            if (fs.existsSync(resolvedDir)) {
                                const relToRoot = path.relative(rootPath, resolvedDir).replace(/\\/g, '/');
                                libDirsSet.add(relToRoot === '' ? '.' : relToRoot);
                            }
                        }
                    }
                    // Match -l<lib>
                    const libMatches = lineVal.match(/-l([A-Za-z0-9_-]+)/g);
                    if (libMatches) {
                        for (const m of libMatches) {
                            const libName = m.substring(2).trim();
                            // Exclude Qt, Abseil, Protobuf since find_package handles them cleanly
                            if (libName &&
                                !libName.startsWith('Qt5') &&
                                !libName.startsWith('Qt6') &&
                                !libName.startsWith('absl_') &&
                                !libName.startsWith('utf8_') &&
                                libName !== 'protobuf') {
                                libsSet.add(libName);
                            }
                        }
                    }
                }
                // 6. SOURCES += ...
                const sourcesRegex = /\bSOURCES\s*\+?=\s*([^\r\n]+)/g;
                while ((match = sourcesRegex.exec(joinedLines)) !== null) {
                    const tokens = match[1].trim().split(/\s+/);
                    for (let token of tokens) {
                        token = token.replace(/^["']|["']$/g, '').trim();
                        if (!token || token.includes('$$files(') || token.includes('*')) {
                            continue;
                        }
                        token = token.replace(/\$\$\{?PWD\}?/g, fileDir);
                        const resolved = path.isAbsolute(token) ? token : path.resolve(fileDir, token);
                        if (fs.existsSync(resolved) && !this.shouldIgnore(path.basename(resolved), token)) {
                            const rel = path.relative(rootPath, resolved).replace(/\\/g, '/');
                            extraSourcesSet.add(rel);
                        }
                    }
                }
                // 7. HEADERS += ...
                const headersRegex = /\bHEADERS\s*\+?=\s*([^\r\n]+)/g;
                while ((match = headersRegex.exec(joinedLines)) !== null) {
                    const tokens = match[1].trim().split(/\s+/);
                    for (let token of tokens) {
                        token = token.replace(/^["']|["']$/g, '').trim();
                        if (!token || token.includes('$$files(') || token.includes('*')) {
                            continue;
                        }
                        token = token.replace(/\$\$\{?PWD\}?/g, fileDir);
                        const resolved = path.isAbsolute(token) ? token : path.resolve(fileDir, token);
                        if (fs.existsSync(resolved) && !this.shouldIgnore(path.basename(resolved), token)) {
                            const rel = path.relative(rootPath, resolved).replace(/\\/g, '/');
                            extraHeadersSet.add(rel);
                        }
                    }
                }
            }
            catch {
                // Ignore unreadable files
            }
        };
        for (const pro of proFiles) {
            await parseFileRecursive(pro);
        }
        // Pair debug/release libraries (e.g. tracerd and tracer)
        const pairedNames = new Set();
        for (const lib of libsSet) {
            if (lib.endsWith('d')) {
                const stem = lib.slice(0, -1);
                if (libsSet.has(stem)) {
                    pairedNames.add(stem);
                }
            }
        }
        const finalLibs = [];
        for (const lib of libsSet) {
            if (pairedNames.has(lib)) {
                finalLibs.push(`$<$<CONFIG:Debug>:${lib}d>$<$<NOT:$<CONFIG:Debug>>:${lib}>`);
            }
            else if (lib.endsWith('d') && pairedNames.has(lib.slice(0, -1))) {
                continue;
            }
            else {
                finalLibs.push(lib);
            }
        }
        result.defines = Array.from(definesSet).sort();
        result.includePaths = Array.from(includePathSet).sort();
        result.libs = finalLibs.sort();
        result.libDirs = Array.from(libDirsSet).sort();
        result.sources = Array.from(extraSourcesSet).sort();
        result.headers = Array.from(extraHeadersSet).sort();
        return result;
    }
    validateUiIncludes(uiFiles, uiRefs) {
        if (uiRefs.length === 0) {
            return [];
        }
        const availableUiBasenames = new Set(uiFiles.map((f) => path.basename(f).toLowerCase()));
        const missing = [];
        const seenKeys = new Set();
        for (const ref of uiRefs) {
            if (!availableUiBasenames.has(ref.expectedUiFile.toLowerCase())) {
                const key = `${ref.sourceFile}::${ref.uiHeader}`;
                if (!seenKeys.has(key)) {
                    seenKeys.add(key);
                    missing.push({
                        sourceFile: ref.sourceFile,
                        uiHeader: ref.uiHeader,
                        expectedUiFile: ref.expectedUiFile,
                        line: ref.line
                    });
                }
            }
        }
        return missing;
    }
    async collectFiles(currentDir, rootPath, visitedDirs, sources, headers, uiFiles, qrcFiles, protoFiles, rcFiles, proFiles, includeDirSet, filesToAnalyze, detector, isCancelled) {
        if (isCancelled?.()) {
            return;
        }
        const normalizedDir = path.resolve(currentDir);
        if (visitedDirs.has(normalizedDir)) {
            return;
        }
        visitedDirs.add(normalizedDir);
        let entries;
        try {
            entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
        }
        catch {
            return;
        }
        const subDirPromises = [];
        for (const entry of entries) {
            if (isCancelled?.()) {
                return;
            }
            if (entry.isSymbolicLink()) {
                continue;
            }
            const entryName = entry.name;
            const fullPath = path.join(currentDir, entryName);
            const relPath = path.relative(rootPath, fullPath).replace(/\\/g, '/');
            if (this.shouldIgnore(entryName, relPath)) {
                continue;
            }
            if (entry.isDirectory()) {
                subDirPromises.push(this.collectFiles(fullPath, rootPath, visitedDirs, sources, headers, uiFiles, qrcFiles, protoFiles, rcFiles, proFiles, includeDirSet, filesToAnalyze, detector, isCancelled));
            }
            else if (entry.isFile()) {
                if (entryName.startsWith('CMakeCCompilerId') ||
                    entryName.startsWith('CMakeCXXCompilerId')) {
                    continue;
                }
                const ext = path.extname(entryName).toLowerCase();
                if (this.sourceExtensions.has(ext)) {
                    sources.push(relPath);
                    filesToAnalyze.push({ fullPath, relPath, isHeader: false });
                }
                else if (this.headerExtensions.has(ext)) {
                    headers.push(relPath);
                    const dirRel = path.relative(rootPath, currentDir).replace(/\\/g, '/');
                    includeDirSet.add(dirRel === '' ? '.' : dirRel);
                    filesToAnalyze.push({ fullPath, relPath, isHeader: true });
                }
                else if (ext === '.ui') {
                    uiFiles.push(relPath);
                    detector.setHasUiFiles(true);
                }
                else if (ext === '.qrc') {
                    qrcFiles.push(relPath);
                    detector.setHasQrcFiles(true);
                }
                else if (ext === '.proto') {
                    protoFiles.push(relPath);
                    detector.setHasProtoFiles(true);
                }
                else if (ext === '.rc') {
                    rcFiles.push(relPath);
                }
                else if (ext === '.pro') {
                    proFiles.push(fullPath);
                }
            }
        }
        if (subDirPromises.length > 0) {
            await Promise.all(subDirPromises);
        }
    }
    async analyzeFilesConcurrently(files, detector, isCancelled) {
        if (files.length === 0) {
            return;
        }
        let currentIndex = 0;
        const workerCount = Math.min(WorkspaceScanner.FILE_READ_CONCURRENCY, files.length);
        const workers = Array.from({ length: workerCount }, async () => {
            while (currentIndex < files.length) {
                if (isCancelled?.()) {
                    return;
                }
                const index = currentIndex++;
                const file = files[index];
                await this.analyzeFile(file.fullPath, file.relPath, file.isHeader, detector);
            }
        });
        await Promise.all(workers);
    }
    shouldIgnore(name, relPath) {
        if (this.exactIgnoreNames.has(name) || this.exactIgnorePaths.has(relPath)) {
            return true;
        }
        const segments = relPath.split('/');
        for (const segment of segments) {
            if (segment && this.exactIgnoreNames.has(segment)) {
                return true;
            }
        }
        for (const ignorePath of this.exactIgnorePaths) {
            if (relPath.startsWith(`${ignorePath}/`)) {
                return true;
            }
        }
        for (const regex of this.wildcardRegexes) {
            if (regex.test(name) || regex.test(relPath)) {
                return true;
            }
        }
        return false;
    }
    globToRegExp(glob) {
        const escaped = glob
            .replace(/[.+^${}()|[\]\\]/g, '\\$&')
            .replace(/\*/g, '.*')
            .replace(/\?/g, '.');
        return new RegExp(`^${escaped}(?:/.*)?$`, 'i');
    }
    async analyzeFile(fullPath, relPath, isHeader, detector) {
        try {
            const stats = await fs.promises.stat(fullPath);
            if (stats.size > WorkspaceScanner.MAX_FILE_SIZE_BYTES) {
                return;
            }
            const content = await fs.promises.readFile(fullPath, 'utf8');
            detector.analyzeFileContent(relPath, content, isHeader);
        }
        catch {
            // Ignore unreadable files
        }
    }
}
exports.WorkspaceScanner = WorkspaceScanner;
//# sourceMappingURL=scanner.js.map