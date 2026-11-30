# Emerald Syntax Theme for VS Code / Antigravity

Минималистичная тема оформления, сфокусированная исключительно на изящной подсветке синтаксиса и семантических токенах (Semantic Highlighting).

## Цветовая палитра

| Элемент кода | Цвет | HEX | Стиль |
| :--- | :--- | :--- | :--- |
| **Ключевые слова & Control Flow** | Cool Sky Blue | `#7aa2f7` | *italic* |
| **Классы, структуры и типы** | Royal Emerald | `#52b788` | regular |
| **Функции и методы** | Malachite Green | `#74c69d` | regular |
| **Параметры функций** | Soft Mint | `#95d5b2` | *italic* |
| **Комментарии** | Pine Green | `#4d6b5b` | *italic* |
| **Препроцессор & Макросы** | Frost Cyan | `#4ecdc4` | *italic* |
| **Строки & Пространства имён (`namespace`)** | Warm Champagne | `#e5c890` | *italic* / regular |
| **Числа** | Ice Blue | `#7dcfff` | regular |
| **Свойства и поля (`property`)** | Sky Cyan | `#7dd3fc` | regular |
| **Переменные** | Pearl White | `#e2e8f0` | regular |

## Быстрое переключение через палитру команд (`Ctrl+Shift+P` / `>`)

После установки расширения нажмите `Ctrl+Shift+P` (или введите `>` в строке поиска вверху) и выберите команду:

- **`Emerald Syntax: Переключить подсветку синтаксиса (Toggle)`** — включает или отключает вашу цветовую схему поверх **любой** активной темы (Dracula, Tokyo Night, Monokai, Dark+ и т.д.).
- **`Emerald Syntax: Включить поверх любой темы`** — принудительно активирует подсветку.
- **`Emerald Syntax: Выключить (вернуть цвета темы)`** — возвращает оригинальные цвета темы.

Фон редактора, панели и вкладки остаются от выбранной вами темы оформления, а синтаксис кода становится изумрудным!

## Сборка и установка расширения

### Вариант 1. Сборка в файл `.vsix`
Собрать готовый `.vsix` можно без Node.js с помощью встроенного скрипта Python:
```bash
python build_vsix.py
```
или стандартным способом через `vsce`:
```bash
npx -y @vscode/vsce package --no-yarn
```
В обоих случаях в папке появится файл `emerald-syntax-0.1.0.vsix`.

Для установки в VS Code / Antigravity:
```bash
code --install-extension emerald-syntax-0.1.0.vsix
```
или через графический интерфейс:
1. Откройте панель расширений (`Ctrl+Shift+X`).
2. Нажмите на меню из трёх точек `...` в правом верхнем углу панели.
3. Выберите **Install from VSIX...** и укажите созданный файл.

### Вариант 2. Быстрая установка напрямую (без сборки)
Просто скопируйте папку `syntax-theme` в каталог расширений редактора:
- Windows: `%USERPROFILE%\.vscode\extensions\emerald-syntax`
- Antigravity / Cursor: скопируйте в соответствующую папку `.antigravity/extensions` или `.cursor/extensions`.
