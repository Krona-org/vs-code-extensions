# Doxygen Comment Tools for VS Code

Удобное и быстрое расширение для вставки комментариев в формате Doxygen (`/// @tag`) и автоматической генерации блоков документации для C/C++.

## Горячие клавиши (Keybindings)

| Комбинация | Действие | Описание |
|---|---|---|
| `Alt+B` | `/// @brief <описание>` | Вставляет строку краткого описания |
| `Alt+D` | `/// @details <описание>` | Вставляет подробное описание |
| `Alt+P` | `/// @param <имя> <описание>` | Вставляет параметр (если выделен текст, берет его как имя аргумента) |
| `Alt+R` | `/// @return <описание>` | Вставляет описание возвращаемого значения |
| `Alt+N` | `/// @note <заметка>` | Вставляет заметку/примечание |
| `Alt+T` | `/// @tparam <T> <описание>` | Вставляет шаблонный параметр |
| `Alt+Shift+D` | **Сгенерировать Doxygen блок** | Анализирует сигнатуру функции ниже курсора и создает полный блок с `@brief`, `@tparam`, `@param` и `@return` |

---

## Пример работы автогенератора (Alt+Shift+D)

Если поставить курсор перед функцией:
```cpp
template <typename T>
bool calculateSum(const T& a, int count, double factor);
```
И нажать `Alt+Shift+D`, расширение автоматически сгенерирует:
```cpp
/// @brief Description of calculateSum
/// @tparam T description
/// @param a description
/// @param count description
/// @param factor description
/// @return description
template <typename T>
bool calculateSum(const T& a, int count, double factor);
```
И вы сможете удобно переключаться между полями по клавише **Tab**!

---

## Контекстное меню
Все команды также доступны по правому клику мыши в редакторе: пункт **Doxygen Comments**.
