# My VS Code / Antigravity Extensions

Личный репозиторий самописных расширений для C/C++, CMake, Doxygen, цветовых тем и просмотра документов.

## Список расширений

| Расширение | Версия | Описание | VSIX |
|---|---|---|---|
| **Doxygen Comment Tools** (`danila.doxygen-comment-tools`) | `1.2.1` | Горячие клавиши `Alt+B`, `Alt+D` (`@details`), `Alt+P`, `Alt+R`, `Alt+Shift+D`, автопродолжение `/// ` по `Enter`, поддержка `= {}` | `releases/doxygen-comment-tools-1.2.1.vsix` |
| **C++ File Creator** (`local.cpp-file-creator`) | `1.2.0` | Быстрое создание пар `.h` / `.cpp` и классов C++ | `releases/cpp-file-creator-1.2.0.vsix` |
| **VS Code Clangd Config** (`danila.vscode-clangd-config`) | `0.2.0` | Генерация `.clangd` и настройка `compile_commands.json` (Qt / MinGW / MSVC) | `releases/vscode-clangd-config-0.2.0.vsix` |
| **CMake Generator** (`marus.vscode-cmake-generator`) | `0.1.6` | Автогенерация `CMakeLists.txt` для C/C++ и Qt проектов | `releases/vscode-cmake-generator-0.1.6.vsix` |
| **Hex Color Picker** (`marus.vscode-hex-color-picker`) | `0.1.0` | Подсветка и выбор HEX-цветов в редакторе | `releases/vscode-hex-color-picker-0.1.0.vsix` |
| **Emerald Syntax** (`local-developer.emerald-syntax`) | `0.1.0` | Изумрудная цветовая тема синтаксиса | `releases/emerald-syntax-0.1.0.vsix` |
| **Word Viewer** (`marus.vscode-word-viewer`) | `0.1.0` | Просмотр `.doc` / `.docx` прямо внутри редактора (с исходниками в `src/`) | `releases/vscode-word-viewer-0.1.0.vsix` |

## Установка на новом ПК

1. Клонируйте репозиторий:
   ```powershell
   git clone <URL_репозитория>
   cd my-vscode-extensions
   ```
2. Установите все расширения одной командой:
   ```powershell
   .\install_all.ps1
   ```
   Или установите нужные `.vsix` вручную через **Расширения → `...` → «Установить из VSIX...»** из папки `releases/`.

## Пересборка всех `.vsix` после правок

```powershell
python pack_all.py
```
