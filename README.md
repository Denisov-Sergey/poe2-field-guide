# PoE 2 Field Guide — Полевой дневник Wraeclast

Статический веб-портал для компании друзей по **Path of Exile 2** (актуальный срез: лига **1.0.1 Conquerors of Wraeclast**, `31.12.2026`).
Полностью клиентский (HTML + CSS + vanilla JS + JSON), без бэкенда и сборки, готов к публикации на **GitHub Pages**.

## Разделы портала

- [`index.html`](./index.html) — Главная-хаб: срез рынка лиги (`1 Div = 318.9 Ex = 16.72 Chaos`, `31.12.2026`), навигация по разделам и топ-3 правила выживания в патче 1.0.1.
- [`crafting.html`](./crafting.html) — 7 направлений крафта (Перчатки 2S `Massive Mitts`, Ботинки `Sandsworn Sandals`, Кольца `Flesh x4 + Sinistral`, Амулеты `Solar ilvl 75 +3 → +4`, 2H Булава `Giant Maul / Massive Greathammer`, «Хай-энд мета» `@xD1RESTx` & `@Unstoppablebtw` и новая вкладка «Ниши Дня 20+»: Самоцветы + `Refined Catalysts`, Фокусы `ilvl <= 35`, Скипетры миньонов, `Precursor Tablets`, `Sovereign Alloy` / `Fluxes` и план по бюджету `10d / 30d / 70d`), живой клиентский **EV-калькулятор** (`data/crafting.json`), галерея рисованных постеров с Lightbox и 5 смертельных ловушек патча.
- [`farming.html`](./farming.html) — Сравнение стратегий фарма валюты, 4 реальных дерева Атласа 1.0, этапы табличек `Precursor Tablets`, 36 талантов Мастеров Атласа (`Хильда`, `Дориани`, `Джадо`) и 3 рабочих метода Hideout-фарма.
- [`uniques.html`](./uniques.html) — Каталог 152 дорогих уников (`data/uniques.json`) с игровыми иконками, живым поиском по RU/EN, фильтрами по тирам цены, слотам и боссам.
- [`atlas-helper.html`](./atlas-helper.html) — Интерактивная карта 4 деревьев Атласа PoE 2 1.0 с приоритетами прокачки 1–3 очереди и панелью Мастеров.

## Как открыть локально

Запустите любой локальный HTTP-сервер из корня проекта (нужен для `fetch('./data/...')`):

```bash
python -m http.server 8080
```

После этого откройте в браузере `http://localhost:8080/index.html`.

## Проверка чистоты данных (санитизация)

Перед публикацией запустите проверку на отсутствие личных путей, тегов и служебных ссылок:

```bash
python scripts/sanitize_check.py
```

Скрипт сканирует все `.html`, `.js`, `.css`, `.json` (кроме base64-иконок `iconDataUri`), `.md` и `.yml` и возвращает `exit code 0` только при `0` совпадений.

## Как добавить новую лигу (1.1+)

1. Обновите цены валюты и вероятности в `data/crafting.json` (или вынесите отдельную папку `data/1.1/`).
2. Выгрузите свежий список уников в `data/uniques.json`.
3. Добавьте новую опцию в `<select id="league-select">` в шапке страниц.

## Деплой на GitHub Pages

В репозитории уже настроен официальный workflow [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml):

1. В настройках репозитория GitHub откройте **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. При каждом push в ветку `main` сайт автоматически деплоится на `https://<user>.github.io/<repo>/` (все пути в проекте строго относительные `./assets/...` и `./data/...`).
