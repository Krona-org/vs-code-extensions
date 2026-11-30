const vscode = require('vscode');

const SYNTAX_TOKENS = {
  comments: '#4d6b5b',
  strings: '#e5c890',
  numbers: '#7dcfff',
  keywords: '#7aa2f7',
  types: '#52b788',
  functions: '#74c69d',
  variables: '#e2e8f0',
  textMateRules: [
    {
      name: 'Comments in soft italic pine',
      scope: ['comment', 'punctuation.definition.comment'],
      settings: {
        foreground: '#4d6b5b',
        fontStyle: 'italic'
      }
    },
    {
      name: 'Keywords & Flow - cool italic sky',
      scope: [
        'keyword',
        'keyword.control',
        'storage.type',
        'storage.modifier'
      ],
      settings: {
        foreground: '#7aa2f7',
        fontStyle: 'italic'
      }
    },
    {
      name: 'Preprocessor Directives (#include, #define) - frost cyan italic',
      scope: [
        'keyword.control.directive',
        'keyword.control.directive.include',
        'punctuation.definition.directive'
      ],
      settings: {
        foreground: '#4ecdc4',
        fontStyle: 'italic'
      }
    },
    {
      name: 'Include headers (<iostream>, "file.h") - warm soft champagne',
      scope: [
        'string.quoted.other.lt-gt.include',
        'string.quoted.double.include'
      ],
      settings: {
        foreground: '#e5c890',
        fontStyle: 'italic'
      }
    },
    {
      name: 'Classes & Structs - royal emerald velvet',
      scope: [
        'entity.name.type.class',
        'entity.name.type.struct',
        'entity.name.class',
        'entity.name.type',
        'support.type',
        'support.class'
      ],
      settings: {
        foreground: '#52b788',
        fontStyle: ''
      }
    },
    {
      name: 'Functions & Methods - rich malachite green',
      scope: ['entity.name.function', 'support.function'],
      settings: {
        foreground: '#74c69d',
        fontStyle: ''
      }
    },
    {
      name: 'Parameters',
      scope: ['variable.parameter'],
      settings: {
        foreground: '#95d5b2',
        fontStyle: 'italic'
      }
    },
    {
      name: 'Constants & Macros - luminous mint',
      scope: ['constant.other.macro', 'constant.language'],
      settings: {
        foreground: '#80eec0',
        fontStyle: ''
      }
    },
    {
      name: 'Strings - warm champagne',
      scope: ['string.quoted', 'string'],
      settings: {
        foreground: '#e5c890'
      }
    },
    {
      name: 'Numbers - cool ice blue',
      scope: ['constant.numeric'],
      settings: {
        foreground: '#7dcfff'
      }
    },
    {
      name: 'Properties & Object Keys',
      scope: [
        'variable.other.property',
        'variable.other.member',
        'support.type.property-name'
      ],
      settings: {
        foreground: '#7dd3fc'
      }
    },
    {
      name: 'Variables - clean pearl white',
      scope: ['variable', 'variable.other'],
      settings: {
        foreground: '#e2e8f0'
      }
    }
  ]
};

const SEMANTIC_TOKENS = {
  enabled: true,
  rules: {
    class: { foreground: '#52b788' },
    struct: { foreground: '#52b788' },
    enum: { foreground: '#40916c' },
    type: { foreground: '#52b788' },
    function: { foreground: '#74c69d' },
    method: { foreground: '#74c69d' },
    parameter: { foreground: '#95d5b2', italic: true },
    variable: { foreground: '#e2e8f0' },
    property: { foreground: '#7dd3fc' },
    macro: { foreground: '#4ecdc4' },
    namespace: { foreground: '#e5c890', italic: true },
    keyword: { foreground: '#7aa2f7', italic: true }
  }
};

async function enableSyntax(context, showNotification = true) {
  const config = vscode.workspace.getConfiguration('editor');

  const isEnabled = context.globalState.get('emeraldSyntaxEnabled', false);
  if (!isEnabled) {
    const currentToken = config.inspect('tokenColorCustomizations')?.globalValue;
    const currentSemantic = config.inspect('semanticTokenColorCustomizations')?.globalValue;
    await context.globalState.update('backupTokenColors', currentToken !== undefined ? currentToken : null);
    await context.globalState.update('backupSemanticTokens', currentSemantic !== undefined ? currentSemantic : null);
  }

  const currentToken = config.inspect('tokenColorCustomizations')?.globalValue || {};
  const currentSemantic = config.inspect('semanticTokenColorCustomizations')?.globalValue || {};

  // Сохраняем специфичные настройки пользователя (например, секции вида "[Theme Name]")
  const mergedTokens = {
    ...currentToken,
    ...SYNTAX_TOKENS
  };

  const mergedSemantic = {
    ...currentSemantic,
    enabled: true,
    rules: {
      ...(currentSemantic.rules || {}),
      ...SEMANTIC_TOKENS.rules
    }
  };

  // Применяем настройки на глобальном уровне (поверх любой темы)
  await config.update('tokenColorCustomizations', mergedTokens, vscode.ConfigurationTarget.Global);
  await config.update('semanticTokenColorCustomizations', mergedSemantic, vscode.ConfigurationTarget.Global);
  await context.globalState.update('emeraldSyntaxEnabled', true);

  if (showNotification) {
    vscode.window.showInformationMessage('Emerald Syntax: Включено поверх текущей темы!');
  }
}

async function disableSyntax(context, showNotification = true) {
  const config = vscode.workspace.getConfiguration('editor');

  const backupToken = context.globalState.get('backupTokenColors', null);
  const backupSemantic = context.globalState.get('backupSemanticTokens', null);

  await config.update(
    'tokenColorCustomizations',
    backupToken === null ? undefined : backupToken,
    vscode.ConfigurationTarget.Global
  );
  await config.update(
    'semanticTokenColorCustomizations',
    backupSemantic === null ? undefined : backupSemantic,
    vscode.ConfigurationTarget.Global
  );

  await context.globalState.update('emeraldSyntaxEnabled', false);
  if (showNotification) {
    vscode.window.showInformationMessage('Emerald Syntax: Выключено (возвращены стандартные цвета темы).');
  }
}

async function toggleSyntax(context) {
  const isEnabled = context.globalState.get('emeraldSyntaxEnabled', false);
  if (isEnabled) {
    await disableSyntax(context, true);
  } else {
    await enableSyntax(context, true);
  }
}

async function activate(context) {
  const toggleCmd = vscode.commands.registerCommand('emerald-syntax.toggle', () => toggleSyntax(context));
  const enableCmd = vscode.commands.registerCommand('emerald-syntax.enable', () => enableSyntax(context, true));
  const disableCmd = vscode.commands.registerCommand('emerald-syntax.disable', () => disableSyntax(context, true));

  context.subscriptions.push(toggleCmd, enableCmd, disableCmd);

  // При первой установке автоматически включаем подсветку поверх активной темы
  const isInitialized = context.globalState.get('emeraldSyntaxInitialized', false);
  if (!isInitialized) {
    await enableSyntax(context, true);
    await context.globalState.update('emeraldSyntaxInitialized', true);
  } else {
    // При последующих запусках поддерживаем настройки без всплывающего уведомления
    const isEnabled = context.globalState.get('emeraldSyntaxEnabled', false);
    if (isEnabled) {
      await enableSyntax(context, false);
    }
  }
}

function deactivate() {}

module.exports = {
  activate,
  deactivate
};
