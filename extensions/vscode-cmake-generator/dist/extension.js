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
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const scanner_1 = require("./scanner");
const generator_1 = require("./generator");
const DIAGNOSTIC_CODE_MISSING_UI = 'cmake-generator.missingUi';
const DIAGNOSTIC_CODE_MULTI_MAIN = 'cmake-generator.multipleMain';
function activate(context) {
    const generator = new generator_1.CMakeGenerator();
    const diagnostics = vscode.languages.createDiagnosticCollection('cmake-generator');
    // 1. Register "CMake: Create CMakeLists.txt"
    const createCmd = vscode.commands.registerCommand('cmake-generator.create', async (uri) => {
        try {
            const targetDir = await resolveTargetDirectory(uri);
            if (!targetDir) {
                return;
            }
            const cmakePath = path.join(targetDir, 'CMakeLists.txt');
            const cmakeExists = fs.existsSync(cmakePath);
            if (cmakeExists) {
                const choice = await vscode.window.showWarningMessage(`CMakeLists.txt already exists in "${path.basename(targetDir)}".`, 'Update Existing', 'Overwrite / Regenerate', 'Cancel');
                if (choice === 'Update Existing') {
                    await handleUpdate(targetDir, generator, diagnostics);
                    return;
                }
                else if (choice !== 'Overwrite / Regenerate') {
                    return;
                }
            }
            await handleCreate(targetDir, generator, diagnostics, cmakeExists);
        }
        catch (err) {
            vscode.window.showErrorMessage(`CMake Generator error: ${err.message || err}`);
        }
    });
    // 2. Register "CMake: Update CMakeLists.txt"
    const updateCmd = vscode.commands.registerCommand('cmake-generator.update', async (uri) => {
        try {
            const targetDir = await resolveTargetDirectory(uri);
            if (!targetDir) {
                return;
            }
            const cmakePath = path.join(targetDir, 'CMakeLists.txt');
            if (!fs.existsSync(cmakePath)) {
                const choice = await vscode.window.showInformationMessage(`No CMakeLists.txt found in "${path.basename(targetDir)}". Would you like to create one?`, 'Create CMakeLists.txt', 'Cancel');
                if (choice === 'Create CMakeLists.txt') {
                    await handleCreate(targetDir, generator, diagnostics, false);
                }
                return;
            }
            await handleUpdate(targetDir, generator, diagnostics);
        }
        catch (err) {
            vscode.window.showErrorMessage(`CMake Update error: ${err.message || err}`);
        }
    });
    // 3. Register "CMake Generator: Generate CMakePresets.json"
    const presetsCmd = vscode.commands.registerCommand('cmake-generator.generatePresets', async (uri) => {
        try {
            const targetDir = await resolveTargetDirectory(uri);
            if (!targetDir) {
                return;
            }
            await handleGeneratePresets(targetDir, generator);
        }
        catch (err) {
            vscode.window.showErrorMessage(`CMake Presets error: ${err.message || err}`);
        }
    });
    // 4. Register Quick Fix command to ignore a file with broken #include "ui_*.h"
    const ignoreFileCmd = vscode.commands.registerCommand('cmake-generator.ignoreFile', async (targetDir, relFilePath) => {
        try {
            const config = vscode.workspace.getConfiguration('cmakeGenerator');
            const existingIgnore = config.get('ignorePatterns') || [];
            const updatedIgnore = Array.from(new Set([...existingIgnore, relFilePath]));
            await config.update('ignorePatterns', updatedIgnore, vscode.ConfigurationTarget.Workspace);
            await handleUpdate(targetDir, generator, diagnostics);
        }
        catch (err) {
            vscode.window.showErrorMessage(`CMake Quick Fix error: ${err.message || err}`);
        }
    });
    // 5. Register CodeActionProvider for Quick Fixes in the Problems panel
    const codeActionProvider = vscode.languages.registerCodeActionsProvider(['cpp', 'c'], new CMakeDiagnosticCodeActionProvider(), {
        providedCodeActionKinds: [vscode.CodeActionKind.QuickFix]
    });
    // 6. Background FileSystemWatcher to auto-update CMakeLists.txt when project files are added/removed
    const watcher = setupFileSystemWatcher(generator, diagnostics);
    context.subscriptions.push(diagnostics, createCmd, updateCmd, presetsCmd, ignoreFileCmd, codeActionProvider, watcher);
}
function deactivate() { }
class CMakeDiagnosticCodeActionProvider {
    provideCodeActions(document, _range, context) {
        const actions = [];
        for (const diagnostic of context.diagnostics) {
            if (diagnostic.code === DIAGNOSTIC_CODE_MISSING_UI) {
                const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
                if (!workspaceFolder) {
                    continue;
                }
                const rootPath = workspaceFolder.uri.fsPath;
                const relPath = path.relative(rootPath, document.uri.fsPath).replace(/\\/g, '/');
                const fix = new vscode.CodeAction(`Exclude "${relPath}" in CMake Generator & Update CMakeLists.txt`, vscode.CodeActionKind.QuickFix);
                fix.diagnostics = [diagnostic];
                fix.isPreferred = true;
                fix.command = {
                    command: 'cmake-generator.ignoreFile',
                    title: 'Exclude file and update CMakeLists.txt',
                    arguments: [rootPath, relPath]
                };
                actions.push(fix);
            }
        }
        return actions;
    }
}
function setupFileSystemWatcher(generator, diagnostics) {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.{c,cpp,cc,cxx,mm,h,hpp,hh,hxx,ui,qrc,proto,rc,pro}');
    const debounceTimers = new Map();
    const triggerSilentUpdate = (uri) => {
        const config = vscode.workspace.getConfiguration('cmakeGenerator', uri);
        if (!config.get('autoUpdateOnFileChange', true)) {
            return;
        }
        const folder = vscode.workspace.getWorkspaceFolder(uri);
        if (!folder) {
            return;
        }
        const rootPath = folder.uri.fsPath;
        const relPath = path.relative(rootPath, uri.fsPath).replace(/\\/g, '/');
        // Ignore events inside build/ or hidden directories
        if (relPath.startsWith('build/') ||
            relPath.startsWith('cmake-build-') ||
            relPath.startsWith('out/') ||
            relPath.startsWith('.')) {
            return;
        }
        const cmakePath = path.join(rootPath, 'CMakeLists.txt');
        if (!fs.existsSync(cmakePath)) {
            return;
        }
        const existingTimer = debounceTimers.get(rootPath);
        if (existingTimer) {
            clearTimeout(existingTimer);
        }
        const timer = setTimeout(async () => {
            debounceTimers.delete(rootPath);
            try {
                const existingContent = await fs.promises.readFile(cmakePath, 'utf8');
                if (!generator.hasMarkers(existingContent)) {
                    return;
                }
                const ignorePatterns = config.get('ignorePatterns');
                const additionalDirs = config.get('additionalSourceDirectories') || [];
                const qtPref = config.get('qtVersion') || 'Auto';
                const scanner = new scanner_1.WorkspaceScanner(ignorePatterns);
                const scanResult = await scanner.scan(rootPath, qtPref, additionalDirs);
                updateWorkspaceDiagnostics(scanResult, diagnostics);
                const updatedContent = generator.updateContent(existingContent, scanResult);
                if (updatedContent !== existingContent) {
                    await fs.promises.writeFile(cmakePath, updatedContent, 'utf8');
                }
            }
            catch {
                // Ignore background watcher errors
            }
        }, 800);
        debounceTimers.set(rootPath, timer);
    };
    const createSub = watcher.onDidCreate(triggerSilentUpdate);
    const deleteSub = watcher.onDidDelete(triggerSilentUpdate);
    return vscode.Disposable.from(watcher, createSub, deleteSub, {
        dispose: () => {
            for (const timer of debounceTimers.values()) {
                clearTimeout(timer);
            }
            debounceTimers.clear();
        }
    });
}
function updateWorkspaceDiagnostics(scanResult, diagnostics) {
    diagnostics.clear();
    const diagMap = new Map();
    const addDiag = (fullPath, diag) => {
        const list = diagMap.get(fullPath) || [];
        list.push(diag);
        diagMap.set(fullPath, list);
    };
    for (const item of scanResult.missingUiIncludes) {
        const fullPath = path.resolve(scanResult.rootPath, item.sourceFile);
        const range = new vscode.Range(item.line, 0, item.line, 120);
        const diag = new vscode.Diagnostic(range, `Missing Qt UI form "${item.expectedUiFile}" for #include "${item.uiHeader}". CMake AUTOUIC will fail unless this file is excluded or "${item.expectedUiFile}" is added.`, vscode.DiagnosticSeverity.Warning);
        diag.code = DIAGNOSTIC_CODE_MISSING_UI;
        diag.source = 'CMake Generator';
        addDiag(fullPath, diag);
    }
    if (scanResult.mainFiles.length > 1) {
        for (const mainRel of scanResult.mainFiles) {
            const fullPath = path.resolve(scanResult.rootPath, mainRel);
            const range = new vscode.Range(0, 0, 0, 80);
            const diag = new vscode.Diagnostic(range, `Multiple main() entry points detected across project (${scanResult.mainFiles.join(', ')}). Use Multi-Target mode or select a single primary main() to avoid linker conflicts.`, vscode.DiagnosticSeverity.Information);
            diag.code = DIAGNOSTIC_CODE_MULTI_MAIN;
            diag.source = 'CMake Generator';
            addDiag(fullPath, diag);
        }
    }
    for (const [filePath, fileDiags] of diagMap.entries()) {
        diagnostics.set(vscode.Uri.file(filePath), fileDiags);
    }
}
async function resolveTargetDirectory(uri) {
    if (uri && uri.fsPath) {
        const stat = await fs.promises.stat(uri.fsPath);
        if (stat.isDirectory()) {
            return uri.fsPath;
        }
        else {
            return path.dirname(uri.fsPath);
        }
    }
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders || workspaceFolders.length === 0) {
        vscode.window.showErrorMessage('No workspace folder open.');
        return undefined;
    }
    if (workspaceFolders.length === 1) {
        return workspaceFolders[0].uri.fsPath;
    }
    const picked = await vscode.window.showWorkspaceFolderPick({
        placeHolder: 'Select workspace folder to generate CMake files for'
    });
    return picked?.uri.fsPath;
}
async function handleCreate(targetDir, generator, diagnostics, isOverwrite) {
    const config = vscode.workspace.getConfiguration('cmakeGenerator');
    const ignorePatterns = config.get('ignorePatterns');
    const additionalDirs = config.get('additionalSourceDirectories') || [];
    const defaultCppStandard = config.get('defaultCppStandard') || '17';
    const defaultCmakeVersion = config.get('cmakeMinimumVersion') || '3.16';
    const qtPref = config.get('qtVersion') || 'Auto';
    const generateWindowsDeploy = config.get('generateWindowsDeploy', true);
    const autoOpen = config.get('autoOpenAfterGenerate', true);
    const scanResult = await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: 'CMake Generator: Scanning project files...',
        cancellable: true
    }, async (_progress, token) => {
        const scanner = new scanner_1.WorkspaceScanner(ignorePatterns);
        const result = await scanner.scan(targetDir, qtPref, additionalDirs, () => token.isCancellationRequested);
        return token.isCancellationRequested ? undefined : result;
    });
    if (!scanResult) {
        return;
    }
    updateWorkspaceDiagnostics(scanResult, diagnostics);
    const shouldProceed = await checkMissingUiIncludes(scanResult, config, diagnostics);
    if (!shouldProceed) {
        return;
    }
    // 1. Project Name prompt
    const projectName = await vscode.window.showInputBox({
        title: 'Project Name',
        prompt: 'Enter name for the CMake project',
        value: scanResult.suggestedProjectName,
        validateInput: (val) => {
            if (!val || !val.trim()) {
                return 'Project name cannot be empty';
            }
            if (/[^a-zA-Z0-9_-]/.test(val)) {
                return 'Project name can only contain letters, numbers, underscores and hyphens';
            }
            return null;
        }
    });
    if (!projectName) {
        return;
    }
    const targetItems = [
        {
            label: '$(run) Executable (add_executable)',
            description: scanResult.hasMain
                ? `Detected main() in ${scanResult.mainFiles.join(', ')}`
                : 'No main() detected',
            value: 'executable',
            picked: scanResult.suggestedTargetType === 'executable'
        },
        {
            label: '$(library) Static Library (add_library STATIC)',
            description: 'Compiles sources into a .a or .lib archive',
            value: 'static_library',
            picked: scanResult.suggestedTargetType === 'static_library'
        },
        {
            label: '$(library) Shared Library (add_library SHARED)',
            description: 'Compiles sources into a .so, .dll or .dylib dynamic library',
            value: 'shared_library'
        }
    ];
    const pickedTarget = await vscode.window.showQuickPick(targetItems, {
        title: 'Select Target Type',
        placeHolder: 'Choose target type for CMake'
    });
    if (!pickedTarget) {
        return;
    }
    // 2b. If Executable and multiple main() files exist, ask how to resolve them
    let multiMainMode = 'include_all';
    let primaryMainFile = scanResult.mainFiles[0];
    if (pickedTarget.value === 'executable' && scanResult.mainFiles.length > 1) {
        const modePick = await vscode.window.showQuickPick([
            {
                label: '$(repo-forked) Multi-Target (Core STATIC Library + Multiple Executables)',
                description: `Creates \${PROJECT_NAME}_core and separate executables for all ${scanResult.mainFiles.length} main() files`,
                value: 'multi_target'
            },
            {
                label: '$(file-code) Single Executable (Pick primary main() file)',
                description: 'Excludes other main() files from the executable target',
                value: 'single_primary'
            }
        ], {
            title: `Multiple main() Files Detected (${scanResult.mainFiles.length})`,
            placeHolder: 'Choose how to handle multiple entry points to prevent linker errors'
        });
        if (!modePick) {
            return;
        }
        multiMainMode = modePick.value;
        const mainPick = await vscode.window.showQuickPick(scanResult.mainFiles.map((file) => ({
            label: file,
            description: 'Primary entry point for ${PROJECT_NAME}'
        })), {
            title: 'Select Primary main() File',
            placeHolder: 'Choose the main entry point for ${PROJECT_NAME}'
        });
        if (!mainPick) {
            return;
        }
        primaryMainFile = mainPick.label;
    }
    // 3. C++ standard QuickPick
    const stdItems = [
        { label: 'C++17', value: '17', description: 'Recommended modern baseline' },
        { label: 'C++20', value: '20', description: 'Concepts, ranges, coroutines' },
        { label: 'C++23', value: '23', description: 'Latest standard' },
        { label: 'C++14', value: '14', description: 'Legacy C++14' },
        { label: 'C++11', value: '11', description: 'Legacy C++11' }
    ].map((item) => ({
        ...item,
        picked: item.value === defaultCppStandard
    }));
    const stdPick = await vscode.window.showQuickPick(stdItems, {
        title: 'Select C++ Standard',
        placeHolder: `Default: C++${defaultCppStandard}`
    });
    if (!stdPick) {
        return;
    }
    const options = {
        projectName: projectName.trim(),
        cppStandard: stdPick.value,
        cmakeVersion: defaultCmakeVersion,
        targetType: pickedTarget.value,
        qtVersionPreference: qtPref,
        generateWindowsDeploy,
        multiMainMode,
        primaryMainFile
    };
    const content = generator.generateFull(scanResult, options);
    const cmakePath = path.join(targetDir, 'CMakeLists.txt');
    await fs.promises.writeFile(cmakePath, content, 'utf8');
    const totalFiles = scanResult.sources.length +
        scanResult.headers.length +
        scanResult.uiFiles.length +
        scanResult.qrcFiles.length +
        scanResult.protoFiles.length +
        scanResult.rcFiles.length;
    const packagesStr = scanResult.detectedPackages.length > 0
        ? ` Packages detected: ${scanResult.detectedPackages.map((p) => p.name).join(', ')}.`
        : '';
    const message = `CMakeLists.txt ${isOverwrite ? 'regenerated' : 'created'} successfully! Discovered ${totalFiles} project files.${packagesStr}`;
    await openAndNotify(cmakePath, message, autoOpen);
}
async function handleUpdate(targetDir, generator, diagnostics) {
    const config = vscode.workspace.getConfiguration('cmakeGenerator');
    const ignorePatterns = config.get('ignorePatterns');
    const additionalDirs = config.get('additionalSourceDirectories') || [];
    const qtPref = config.get('qtVersion') || 'Auto';
    const generateWindowsDeploy = config.get('generateWindowsDeploy', true);
    const autoOpen = config.get('autoOpenAfterGenerate', true);
    const cmakePath = path.join(targetDir, 'CMakeLists.txt');
    const scanResult = await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: 'CMake Generator: Rescanning project files...',
        cancellable: true
    }, async (_progress, token) => {
        const scanner = new scanner_1.WorkspaceScanner(ignorePatterns);
        const result = await scanner.scan(targetDir, qtPref, additionalDirs, () => token.isCancellationRequested);
        return token.isCancellationRequested ? undefined : result;
    });
    if (!scanResult) {
        return;
    }
    updateWorkspaceDiagnostics(scanResult, diagnostics);
    const shouldProceed = await checkMissingUiIncludes(scanResult, config, diagnostics);
    if (!shouldProceed) {
        return;
    }
    const existingContent = await fs.promises.readFile(cmakePath, 'utf8');
    let updatedContent;
    if (generator.hasMarkers(existingContent)) {
        updatedContent = generator.updateContent(existingContent, scanResult);
    }
    else {
        const choice = await vscode.window.showWarningMessage('No auto-generated markers found in this CMakeLists.txt. How would you like to update?', 'Append Auto-Generated Blocks', 'Backup & Full Regenerate', 'Cancel');
        if (choice === 'Append Auto-Generated Blocks') {
            updatedContent = generator.appendAutoBlocks(existingContent, scanResult, generateWindowsDeploy);
        }
        else if (choice === 'Backup & Full Regenerate') {
            const backupPath = path.join(targetDir, `CMakeLists.txt.bak.${Date.now()}`);
            await fs.promises.writeFile(backupPath, existingContent, 'utf8');
            void vscode.window.showInformationMessage(`Original file backed up to: ${path.basename(backupPath)}`);
            await handleCreate(targetDir, generator, diagnostics, true);
            return;
        }
        else {
            return;
        }
    }
    await fs.promises.writeFile(cmakePath, updatedContent, 'utf8');
    const totalFiles = scanResult.sources.length +
        scanResult.headers.length +
        scanResult.uiFiles.length +
        scanResult.qrcFiles.length +
        scanResult.protoFiles.length +
        scanResult.rcFiles.length;
    await openAndNotify(cmakePath, `CMakeLists.txt updated successfully! Refreshed ${totalFiles} files.`, autoOpen);
}
async function checkMissingUiIncludes(scanResult, config, diagnostics) {
    if (scanResult.missingUiIncludes.length === 0) {
        return true;
    }
    const details = scanResult.missingUiIncludes
        .slice(0, 3)
        .map((m) => `${m.sourceFile}:${m.line + 1} (missing "${m.expectedUiFile}")`)
        .join('; ');
    const moreCount = scanResult.missingUiIncludes.length > 3
        ? ` (+${scanResult.missingUiIncludes.length - 3} more)`
        : '';
    const choice = await vscode.window.showWarningMessage(`AUTOUIC Warning: Missing Qt .ui forms referenced in: ${details}${moreCount}.`, 'Exclude Affected Files & Save to Ignore', 'Include Anyway', 'Cancel');
    if (choice === 'Cancel' || !choice) {
        return false;
    }
    if (choice === 'Exclude Affected Files & Save to Ignore') {
        const affectedFiles = new Set();
        for (const item of scanResult.missingUiIncludes) {
            affectedFiles.add(item.sourceFile);
            const ext = path.extname(item.sourceFile);
            const baseWithoutExt = item.sourceFile.slice(0, -ext.length);
            for (const candidateExt of ['.cpp', '.c', '.cc', '.cxx', '.h', '.hpp', '.hh', '.hxx']) {
                affectedFiles.add(`${baseWithoutExt}${candidateExt}`);
            }
        }
        scanResult.sources = scanResult.sources.filter((f) => !affectedFiles.has(f));
        scanResult.headers = scanResult.headers.filter((f) => !affectedFiles.has(f));
        scanResult.missingUiIncludes = [];
        updateWorkspaceDiagnostics(scanResult, diagnostics);
        const existingIgnore = config.get('ignorePatterns') || [];
        const updatedIgnore = Array.from(new Set([...existingIgnore, ...affectedFiles]));
        await config.update('ignorePatterns', updatedIgnore, vscode.ConfigurationTarget.Workspace);
    }
    return true;
}
async function handleGeneratePresets(targetDir, generator) {
    const presetsPath = path.join(targetDir, 'CMakePresets.json');
    if (fs.existsSync(presetsPath)) {
        const overwrite = await vscode.window.showWarningMessage(`CMakePresets.json already exists in "${path.basename(targetDir)}". Overwrite?`, 'Overwrite', 'Cancel');
        if (overwrite !== 'Overwrite') {
            return;
        }
    }
    const envInfo = detectLocalToolchainEnvironment();
    const content = generator.generateCMakePresets(envInfo);
    await fs.promises.writeFile(presetsPath, content, 'utf8');
    const config = vscode.workspace.getConfiguration('cmakeGenerator');
    const autoOpen = config.get('autoOpenAfterGenerate', true);
    const detectedSummary = [];
    if (envInfo.hasNinja)
        detectedSummary.push('Ninja');
    if (envInfo.mingwBinPath)
        detectedSummary.push('MinGW (gcc/g++ via PATH)');
    if (envInfo.vcpkgToolchainPath)
        detectedSummary.push('vcpkg ($env{VCPKG_ROOT})');
    if (envInfo.qtDirPath)
        detectedSummary.push('Qt ($env{QTDIR})');
    const infoSuffix = detectedSummary.length > 0
        ? ` Configured with: ${detectedSummary.join(', ')}.`
        : '';
    await openAndNotify(presetsPath, `CMakePresets.json generated successfully!${infoSuffix}`, autoOpen);
}
function detectLocalToolchainEnvironment() {
    const pathEnv = process.env.PATH || '';
    const pathDirs = pathEnv.split(path.delimiter).filter(Boolean);
    const isWin = process.platform === 'win32';
    const ninjaExe = isWin ? 'ninja.exe' : 'ninja';
    let hasNinja = pathDirs.some((dir) => fs.existsSync(path.join(dir, ninjaExe)));
    const mingwCandidates = [
        'C:/msys64/ucrt64/bin',
        'C:/msys64/mingw64/bin',
        'C:/msys64/clang64/bin',
        'C:/MinGW/bin'
    ];
    let mingwBinPath;
    if (isWin) {
        // 1. Check directories in PATH first
        for (const dir of pathDirs) {
            if (fs.existsSync(path.join(dir, 'g++.exe'))) {
                mingwBinPath = dir.replace(/\\/g, '/');
                if (!hasNinja && fs.existsSync(path.join(dir, 'ninja.exe'))) {
                    hasNinja = true;
                }
                break;
            }
        }
        // 2. Fall back to standard MSYS2 / MinGW installation folders
        if (!mingwBinPath) {
            for (const candidate of mingwCandidates) {
                if (fs.existsSync(path.join(candidate, 'g++.exe'))) {
                    mingwBinPath = candidate;
                    if (!hasNinja && fs.existsSync(path.join(candidate, 'ninja.exe'))) {
                        hasNinja = true;
                    }
                    break;
                }
            }
        }
    }
    const vcpkgRootCandidates = [
        process.env.VCPKG_ROOT,
        'C:/vcpkg',
        'C:/src/vcpkg',
        'C:/dev/vcpkg',
        process.env.HOME ? path.join(process.env.HOME, 'vcpkg') : undefined
    ].filter((p) => Boolean(p));
    let vcpkgToolchainPath;
    for (const root of vcpkgRootCandidates) {
        const toolchain = path.join(root, 'scripts', 'buildsystems', 'vcpkg.cmake');
        if (fs.existsSync(toolchain)) {
            vcpkgToolchainPath = toolchain;
            break;
        }
    }
    const hasVcpkgEnv = Boolean(process.env.VCPKG_ROOT &&
        fs.existsSync(path.join(process.env.VCPKG_ROOT, 'scripts', 'buildsystems', 'vcpkg.cmake')));
    const qtDirPath = process.env.QTDIR && fs.existsSync(process.env.QTDIR)
        ? process.env.QTDIR
        : undefined;
    return {
        hasNinja,
        mingwBinPath,
        vcpkgToolchainPath,
        hasVcpkgEnv,
        qtDirPath
    };
}
async function openAndNotify(filePath, message, autoOpen) {
    if (autoOpen) {
        const doc = await vscode.workspace.openTextDocument(filePath);
        await vscode.window.showTextDocument(doc);
        void vscode.window.showInformationMessage(message);
    }
    else {
        const fileName = path.basename(filePath);
        const action = await vscode.window.showInformationMessage(message, `Open ${fileName}`);
        if (action === `Open ${fileName}`) {
            const doc = await vscode.workspace.openTextDocument(filePath);
            await vscode.window.showTextDocument(doc);
        }
    }
}
//# sourceMappingURL=extension.js.map