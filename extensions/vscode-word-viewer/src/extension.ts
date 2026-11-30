import * as vscode from 'vscode';
import { WordCustomEditorProvider, openInSystemApp } from './providers/wordEditorProvider';

/**
 * URI of the document in the active tab. A custom editor is not a TextEditor,
 * so vscode.window.activeTextEditor is undefined while the Word viewer is focused.
 */
function getActiveDocumentUri(): vscode.Uri | undefined {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    if (input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputText) {
        return input.uri;
    }
    return vscode.window.activeTextEditor?.document.uri;
}

/**
 * Extension activation entry point
 */
export function activate(context: vscode.ExtensionContext) {
    // Register Custom Editor Provider for .docx, .doc, .dotx
    context.subscriptions.push(WordCustomEditorProvider.register(context));

    // Open the file (explorer context menu, editor title button or command palette) with the OS default application
    context.subscriptions.push(
        vscode.commands.registerCommand('wordViewer.openInWord', async (uri?: vscode.Uri) => {
            const targetUri = uri ?? getActiveDocumentUri();
            if (targetUri) {
                await openInSystemApp(targetUri);
            } else {
                vscode.window.showInformationMessage('Пожалуйста, выберите файл документа для открытия.');
            }
        })
    );
}

export function deactivate() {}
