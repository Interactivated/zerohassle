# Widget Deployment Guide / Руководство по развертыванию виджета

This document explains the staged canary deployment flow for the ZeroHassle Chat Widget.

---

## English

### Overview

The widget uses a **staged deployment** approach with two versions:
- **Canary** (`canary/`) - Testing/staging version
- **Stable** (`live/`) - Production version

### How It Works

```
Code Changes → Build Canary → Test on your-domain.example → Promote to Stable → All customers get update
```

1. **Automatic Canary Build**: When you push code to `main` or `develop`, GitHub Actions automatically builds the widget to the `public/canary/` folder.

2. **Testing**: The ZeroHassle widget is configured to use the `canary` version, so it automatically gets the latest canary build for testing.

3. **Promotion**: Once tested, promote canary to stable so all other customers receive the update.

### Widget Version Selection

Each widget configuration in the database has a `widget_version` field:
- `canary` - Uses `canary/zerohassle-chat-widget.js`
- `stable` (default) - Uses `live/zerohassle-chat-widget.js`

The widget loader (`chat-widget-loader.js`) reads this config and loads the appropriate version.

### Deployment Steps

#### Step 1: Make Code Changes
Edit widget-related files in `src/` (e.g., `src/widget-entry.tsx`, `src/components/widget/`).

#### Step 2: Push to GitHub
```bash
git add .
git commit -m "feat: your widget changes"
git push
```

GitHub Actions will automatically:
- Build the canary widget
- Commit the built files to `public/canary/`

#### Step 3: Test on Canary Widget
Visit the site using the canary widget (your-domain.example) and verify your changes work correctly.

#### Step 4: Promote to Stable

**Option A: Manual Script (Local)**
```bash
./promote-widget.sh
git add .
git commit -m "chore: promote widget to stable"
git push
```

**Option B: GitHub Actions (Remote)**
1. Go to GitHub → Actions → "Promote Widget to Stable"
2. Click "Run workflow"
3. Type `promote` in the confirmation field
4. Click "Run workflow"

### File Structure

```
public/
├── live/                          # STABLE (production)
│   ├── zerohassle-chat-widget.js    # Main widget bundle
│   ├── zerohassle-chat-widget.css   # Widget styles
│   └── chat-widget-loader.js        # Loader script
│
├── canary/                   # CANARY (testing)
│   ├── zerohassle-chat-widget.js    # Canary widget bundle
│   ├── zerohassle-chat-widget.css   # Canary styles
│   └── chat-widget-loader.js        # Canary loader
│
└── chat-widget-loader.js            # Root loader (legacy)
```

### Manual Build Commands

```bash
# Build canary (default) — uses WIDGET_VERSION_CANARY for the asset filename
./build-widget.sh

# Build directly to stable (use with caution!) — uses WIDGET_VERSION_LIVE
WIDGET_VERSION=stable ./build-widget.sh
```

### Bumping the Canary Asset Version Independently

Canary and live each have their own asset version file so you can ship a new
canary build without invalidating any production caches.

1. Edit `WIDGET_VERSION_CANARY` (e.g. `1.3.6-canary`).
2. Update `WIDGET_ASSET_VERSION_CANARY` in `public/chat-widget-loader.js` (and
   the copy in `public/live/chat-widget-loader.js`) to match.
3. Run `./build-widget.sh` — emits `public/canary/zerohassle-chat-widget.<canary>.js`.
4. Test on your-domain.example (pinned to `widget_version = 'canary'`). Live customers
   keep loading the previous `WIDGET_ASSET_VERSION_LIVE` file unchanged.
5. When happy, `./promote-widget.sh` copies the asset into `public/live/` and
   writes the canary version into `WIDGET_VERSION_LIVE`. Then bump
   `WIDGET_ASSET_VERSION_LIVE` in both loaders to the new value and commit.

### Setting a Widget to Use Canary

In the database, update the widget configuration:
```sql
UPDATE widget_configurations 
SET widget_version = 'canary' 
WHERE domain = 'your-domain.example';
```

### Important Notes

⚠️ **Never build directly to stable in production** - Always go through canary first.

✅ **Canary is auto-built** - No need to manually build after pushing code.

✅ **Stable requires explicit promotion** - Protects production from untested changes.

---

## Русский

### Обзор

Виджет использует **поэтапное развертывание** с двумя версиями:
- **Canary** (`canary/`) - Тестовая/промежуточная версия
- **Stable** (`live/`) - Продакшн версия

### Как это работает

```
Изменения кода → Сборка Canary → Тест на your-domain.example → Продвижение в Stable → Все клиенты получают обновление
```

1. **Автоматическая сборка Canary**: При пуше кода в ветки `main` или `develop`, GitHub Actions автоматически собирает виджет в папку `public/canary/`.

2. **Тестирование**: Виджет ZeroHassle настроен на использование версии `canary`, поэтому он автоматически получает последнюю canary-сборку для тестирования.

3. **Продвижение**: После тестирования canary продвигается в stable, и все остальные клиенты получают обновление.

### Выбор версии виджета

Каждая конфигурация виджета в базе данных имеет поле `widget_version`:
- `canary` - Использует `canary/zerohassle-chat-widget.js`
- `stable` (по умолчанию) - Использует `live/zerohassle-chat-widget.js`

Загрузчик виджета (`chat-widget-loader.js`) читает эту конфигурацию и загружает соответствующую версию.

### Шаги развертывания

#### Шаг 1: Внесите изменения в код
Отредактируйте файлы, связанные с виджетом, в `src/` (например, `src/widget-entry.tsx`, `src/components/widget/`).

#### Шаг 2: Отправьте в GitHub
```bash
git add .
git commit -m "feat: ваши изменения виджета"
git push
```

GitHub Actions автоматически:
- Соберет canary-виджет
- Закоммитит собранные файлы в `public/canary/`

#### Шаг 3: Протестируйте на Canary-виджете
Посетите сайт, использующий canary-виджет (your-domain.example), и убедитесь, что ваши изменения работают правильно.

#### Шаг 4: Продвиньте в Stable

**Вариант А: Ручной скрипт (локально)**
```bash
./promote-widget.sh
git add .
git commit -m "chore: promote widget to stable"
git push
```

**Вариант Б: GitHub Actions (удаленно)**
1. Перейдите в GitHub → Actions → "Promote Widget to Stable"
2. Нажмите "Run workflow"
3. Введите `promote` в поле подтверждения
4. Нажмите "Run workflow"

### Структура файлов

```
public/
├── live/                          # STABLE (продакшн)
│   ├── zerohassle-chat-widget.js    # Основной бандл виджета
│   ├── zerohassle-chat-widget.css   # Стили виджета
│   └── chat-widget-loader.js        # Скрипт загрузчика
│
├── canary/                   # CANARY (тестирование)
│   ├── zerohassle-chat-widget.js    # Canary-бандл виджета
│   ├── zerohassle-chat-widget.css   # Canary-стили
│   └── chat-widget-loader.js        # Canary-загрузчик
│
└── chat-widget-loader.js            # Корневой загрузчик (устаревший)
```

### Команды ручной сборки

```bash
# Сборка canary (по умолчанию)
./build-widget.sh

# Сборка напрямую в stable (используйте с осторожностью!)
WIDGET_VERSION=stable ./build-widget.sh
```

### Настройка виджета на использование Canary

В базе данных обновите конфигурацию виджета:
```sql
UPDATE widget_configurations 
SET widget_version = 'canary' 
WHERE domain = 'your-domain.example';
```

### Важные замечания

⚠️ **Никогда не собирайте напрямую в stable в продакшне** - Всегда проходите через canary.

✅ **Canary собирается автоматически** - Не нужно вручную собирать после пуша кода.

✅ **Stable требует явного продвижения** - Защищает продакшн от непротестированных изменений.

---

## Quick Reference / Краткий справочник

| Action / Действие | Command / Команда |
|-------------------|-------------------|
| Build canary / Сборка canary | `./build-widget.sh` |
| Build stable / Сборка stable | `WIDGET_VERSION=stable ./build-widget.sh` |
| Promote to stable / Продвижение в stable | `./promote-widget.sh` |
| Check canary exists / Проверка canary | `ls public/canary/` |

## Flow Diagram / Диаграмма процесса

```
┌─────────────────┐
│   Code Push     │
│   Пуш кода      │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  GitHub Action  │
│  builds canary  │
│  Сборка canary  │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  Test on        │
│  your-domain.example  │
│  Тест на сайте  │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  Run promote    │
│  workflow       │
│  Запуск promote │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│  All widgets    │
│  updated!       │
│  Все обновлены! │
└─────────────────┘
```
