# CMake Generator for C/C++ & Qt (VS Code Extension)

Умное расширение для Visual Studio Code, которое автоматически сканирует проект на C/C++ (включая Qt) и генерирует современный, структурированный `CMakeLists.txt` или обновляет существующий без потери пользовательских настроек.

---

## ✨ Возможности

1. **Интеграция с контекстным меню Проводника (File Explorer Context Menu)**:
   - Кликните **ПКМ** на любой папке проекта или в пустом месте дерева файлов:
     - `CMake: Create CMakeLists.txt` — создать файл конфигурации сборки.
     - `CMake: Update CMakeLists.txt` — обновить списки файлов и зависимостей.
   - Также доступно через палитру команд (`Ctrl+Shift+P` -> `CMake: ...`).

2. **Умный сканер структуры проекта**:
   - Автоматический рекурсивный поиск:
     - Исходники: `.c`, `.cpp`, `.cxx`, `.cc`
     - Заголовки: `.h`, `.hpp`, `.hxx`, `.hh`
     - Формы Qt: `.ui`
     - Ресурсы Qt: `.qrc`
   - Определение точки входа:
     - Если найден `main()` -> создается исполняемый файл (`add_executable`).
     - Если `main()` не найден -> создается библиотека (`add_library STATIC` / `SHARED`).
   - Автоматический сбор всех `include`-директорий проекта (`target_include_directories`).

3. **Автоопределение зависимостей и библиотек**:
   - **Qt (Qt5 / Qt6)**:
     - Автоматически включает `CMAKE_AUTOMOC`, `CMAKE_AUTOUIC`, `CMAKE_AUTORCC`.
     - Детектирует компоненты по `#include` и файлам (`Core`, `Gui`, `Widgets`, `Network`, `Sql`, `Svg`, `Xml`, `Quick`, `Qml`, `PrintSupport`, `SerialPort` и др.).
     - Добавляет `find_package(Qt5/Qt6 ...)` и `target_link_libraries`.
   - **Threads** (`#include <thread>`, `#include <pthread.h>`, `mutex`, etc.) -> `Threads::Threads`.
   - **Protobuf** (`#include <google/protobuf/...>`) -> `protobuf::libprotobuf`.
   - **OpenMP, OpenCV, Boost**.

4. **Modern CMake Best Practices (по рекомендациям Stack Overflow)**:
   - Явное перечисление файлов (`target_sources`), исключающее проблемы и рассинхронизацию сборки при использовании `file(GLOB)`.
   - Таргет-ориентированный стиль (`target_*` вместо устаревших глобальных директив).

5. **Безопасное обновление через маркеры (Safe Update)**:
   - При обновлении перезаписываются **только** блоки между маркерами:
     ```cmake
     # >>> AUTO-GENERATED SOURCES >>>
     target_sources(${PROJECT_NAME} PRIVATE ...)
     # <<< AUTO-GENERATED SOURCES <<<
     ```
   - Любые добавленные вами флаги компилятора, кастомные команды, подпроекты и цели сборки **полностью сохраняются**!
   - Если маркеры в существующем файле отсутствуют, расширение предложит безопасно добавить их или сделать резервную копию (`.bak`).

---

## 🛠 Сборка и установка

### 1. Установка зависимостей и сборка расширения
В терминале перейдите в папку расширения:
```bash
cd vscode-cmake-generator
npm install
npm run compile
```

### 2. Запуск в режиме отладки (Development)
- Откройте папку `vscode-cmake-generator` в VS Code.
- Нажмите `F5` (Run Extension).
- Откроется новое окно VS Code ("Extension Development Host") с работающим расширением.

### 3. Упаковка в `.vsix` для постоянной установки
Для сборки автономного пакета расширения выполните:
```bash
npm run package
```
Будет создан файл:
```
vscode-cmake-generator-0.1.0.vsix
```

Установить его в VS Code можно:
- Через интерфейс: Вкладка **Extensions** -> меню `...` (в правом верхнем углу) -> **Install from VSIX...** -> выбрать `.vsix` файл.
- Либо через терминал:
  ```bash
  code --install-extension vscode-cmake-generator-0.1.0.vsix
  ```

---

## ⚙️ Настройки (`settings.json`)

В настройках VS Code (`File -> Preferences -> Settings`) доступны следующие опции:

| Параметр | По умолчанию | Описание |
| :--- | :--- | :--- |
| `cmakeGenerator.defaultCppStandard` | `"17"` | Стандарт C++ (`"11"`, `"14"`, `"17"`, `"20"`, `"23"`) |
| `cmakeGenerator.qtVersion` | `"Auto"` | Версия Qt (`"Auto"`, `"Qt5"`, `"Qt6"`) |
| `cmakeGenerator.cmakeMinimumVersion` | `"3.16"` | Минимальная версия CMake в заголовке файла |
| `cmakeGenerator.ignorePatterns` | `["build", ".git", ".vscode", ...]` | Папки, исключаемые из сканирования |
| `cmakeGenerator.autoOpenAfterGenerate` | `true` | Автоматически открывать файл CMakeLists.txt в редакторе после создания/обновления |

---

## 💡 Пример использования

1. В дереве файлов нажмите **ПКМ** на папку проекта -> выберите **`CMake: Create CMakeLists.txt`**.
2. Подтвердите или измените имя проекта, тип цели (`Executable` или `Library`) и стандарт C++ (`C++17`).
3. Расширение просканирует файлы, сформирует `CMakeLists.txt` и откроет его в редакторе.
4. Добавили новые `.cpp` или `.h` файлы? Нажмите **ПКМ** -> **`CMake: Update CMakeLists.txt`** — списки файлов обновятся мгновенно.
