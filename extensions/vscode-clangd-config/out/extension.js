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
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
const generator_1 = require("./generator");
function activate(context) {
    context.subscriptions.push(vscode.commands.registerCommand('clangdConfig.create', async (uri) => {
        const folder = resolveFolder(uri);
        if (!folder) {
            vscode.window.showErrorMessage('Откройте папку проекта, чтобы создать .clangd.');
            return;
        }
        const target = path.join(folder, '.clangd');
        if (fs.existsSync(target)) {
            const answer = await vscode.window.showWarningMessage(`В папке «${path.basename(folder)}» уже есть .clangd. Перезаписать?`, { modal: true }, 'Перезаписать');
            if (answer !== 'Перезаписать')
                return;
        }
        const result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Создание .clangd: анализ проекта…' }, async () => {
            await new Promise(r => setTimeout(r, 50)); // let the notification render
            return (0, generator_1.generate)(folder);
        });
        fs.writeFileSync(target, result.yaml, 'utf8');
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(target));
        vscode.window.showInformationMessage(`.clangd создан — ${result.summary.join(' · ')}`);
        for (const w of result.warnings)
            vscode.window.showWarningMessage(w);
    }));
}
function deactivate() { }
/** Folder from Explorer context menu, otherwise folder of the active file's workspace. */
function resolveFolder(uri) {
    if (uri?.scheme === 'file') {
        try {
            return fs.statSync(uri.fsPath).isDirectory() ? uri.fsPath : path.dirname(uri.fsPath);
        }
        catch {
            /* fall through */
        }
    }
    const active = vscode.window.activeTextEditor?.document.uri;
    const ws = (active && vscode.workspace.getWorkspaceFolder(active)) ?? vscode.workspace.workspaceFolders?.[0];
    return ws?.uri.fsPath;
}
//# sourceMappingURL=extension.js.map