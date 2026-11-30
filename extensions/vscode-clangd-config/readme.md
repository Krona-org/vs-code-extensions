# Clangd Config Assistant

Одна кнопка: **ПКМ по папке в проводнике → «Создать .clangd»**.

Расширение само определяет, что нужно положить в `.clangd`:

| Что | Откуда берётся |
|-----|----------------|
| `CompilationDatabase` | ищет `compile_commands.json` в папке, в её `build*`, а также в родительских папках и соседних подпроектах — но только если эта база действительно компилирует или подключает файлы из выбранной папки |
| Дефайны и `-I` пути | из `compile_commands.json` (включая `@response`-файлы CMake/Ninja) |
| Qt (если базы нет) | `CMakeLists.txt` (`find_package(Qt5/6 …)`, `Qt5::Widgets`), `.pro` (`QT += …`), `#include <QWidget>` в исходниках → модули, `-DQT_*_LIB`, `-isystem …/QtXxx`, mkspecs (через `qmake -query`) |
| `Compiler`, `--target` | компилятор из базы или `g++`/`clang++` из PATH (`-dumpmachine`) |
| Стандартная библиотека | `g++ -E -x c++ - -v` (без внутренних `lib/gcc` заголовков, которые конфликтуют с clangd) |
| `-std` | из базы, `CMAKE_CXX_STANDARD`/`cxx_std_NN`, `CONFIG += c++NN`, иначе `c++17` |

Пути пишутся абсолютными: clangd разрешает относительные `-I` относительно рабочей папки
команды компиляции, а не относительно `.clangd`, поэтому `-I..` ломается для вложенных файлов.

## Сборка

```powershell
npm install
npm run compile
npx @vscode/vsce package
code --install-extension vscode-clangd-config-0.2.0.vsix --force
```
