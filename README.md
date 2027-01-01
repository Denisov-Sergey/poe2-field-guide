# PoE 2 Field Guide — Полевой дневник Wraeclast

Статический веб-портал для компании друзей по **Path of Exile 2** (актуальный срез: лига **1.0.1 Conquerors of Wraeclast**, `31.12.2026`).
Полностью клиентский (HTML + CSS + vanilla JS + JSON), без бэкенда и сборки, готов к публикации на **GitHub Pages**.

## Разделы портала

- [`index.html`](./index.html) — Главная-хаб: срез рынка лиги (`1 Div = 331.8 Ex = 18.23 Chaos`, `31.12.2026`), навигация по разделам и топ-3 правила выживания в патче 1.0.1.
- [`navigator.html`](./navigator.html) — Досье предметов (v2) и Шпаргалка опознания (3 секунды): 9 разделов досье с 23 путями крафта из `data/dossiers/*.json` (собираются в `data/dossiers.json`), двуязычные моды EN+RU, тултипы, фильтры по слоту, бюджету и статусу, поиск RU/EN и шпаргалка из `data/id-cheatsheet.json`.
- [`crafting.html`](./crafting.html) — 7 направлений крафта (Перчатки 2S `Massive Mitts`, Ботинки `Sandsworn Sandals`, Кольца `Flesh x4 + Sinistral`, Амулеты `Solar ilvl 75 +3 → +4` с 20 катализаторами, 2H Булава `Giant Maul / Massive Greathammer`, «Хай-энд мета» `@xD1RESTx` & `@Unstoppablebtw` и вкладка «Ниши Дня 20+»: Самоцветы + `Refined Catalysts`, Фокусы `ilvl <= 35`, Скипетры миньонов, `Precursor Tablets`, `Sovereign Alloy` / `Fluxes` и план по бюджету), живой клиентский **EV-калькулятор** (`data/crafting.json`, `assets/js/crafting.js`) с динамическим расчётом `P(loss@10)` (точная 10-шаговая свёртка) и рекомендуемого банкролла (`P90 max drawdown`), галерея рисованных постеров с Lightbox и 5 смертельных ловушек патча.
- [`farming.html`](./farming.html) — Сравнение стратегий фарма валюты, 4 реальных дерева Атласа 1.0, этапы табличек `Precursor Tablets`, 36 талантов Мастеров Атласа (`Хильда`, `Дориани`, `Джадо`), раздел [`#boss-keys`](./farming.html#boss-keys) («Ключи на боссов и Civil Contentment»), прикладной раздел **«Стратегия фарма на основе крафтов (тир 30–100+ Div)»** (связка Атлас → конвейер, раскладка капитала в %, матрица «оставить в крафт vs продать сырьём», операционный цикл и стоп-правила) и 3 рабочих метода Hideout-фарма.
- [`flips.html`](./flips.html) — Скринер свапа валюты и Gold Flips (`data/gold-flips.json`, `assets/js/flips.js`): ежечасный снимок официальной биржи GGG (0% риска бана, без `trade2`), 5 маршрутов под избыток голды (Gold Moat), фильтр ликвидности и калькулятор лимиток под живой стакан (`Alt`).
- [`uniques.html`](./uniques.html) — Каталог 152 дорогих уников (`data/uniques.json`, срез тиров и источников дропа `21.12.2026`, курс рынка `31.12.2026`) с игровыми иконками, живым поиском по RU/EN, фильтрами по тирам цены, слотам и боссам.
- [`atlas-helper.html`](./atlas-helper.html) — Интерактивная карта 4 деревьев Атласа PoE 2 1.0 с приоритетами прокачки 1–3 очереди и панелью Мастеров. *Примечание: страница подключает `cdn.tailwindcss.com`, поэтому для корректного оформления требуется доступ в интернет.*

## Как открыть локально

Запустите любой локальный HTTP-сервер из корня проекта (нужен для `fetch('./data/...')`):

```bash
python -m http.server 8080
```

После этого откройте в браузере `http://localhost:8080/index.html`.

## Проверка чистоты данных и тестов

Перед публикацией запустите проверку сборки каталога, автотесты и санитизацию (отсутствие личных путей, тегов и служебных ссылок):

```bash
python scripts/build_gold_flips.py --check
python scripts/build_dossiers.py --check
python -m pytest -v
node --test tests/flips.test.mjs tests/dossier.test.mjs tests/navigator.test.mjs
node --check assets/js/flips.js
python scripts/sanitize_check.py
```

Сборщик `scripts/build_gold_flips.py` поддерживает флаги `--fetch` (скачать свежий час с официального GGG CDN), `--best-effort` (при сетевой ошибке сохранить предыдущий снимок без падения) и `--check` (провалидировать `data/gold-flips.json`). Тесты: `test_build_gold_flips.py` и `tests/flips.test.mjs`.

Скрипт `sanitize_check.py` сканирует все `.html`, `.js`, `.css`, `.json` (кроме base64-иконок `iconDataUri`), `.md` и `.yml` и возвращает `exit code 0` только при `0` совпадений.

## Как добавить новую лигу (1.1+)

1. Обновите цены валюты и вероятности в `data/crafting.json` (или вынесите отдельную папку `data/1.1/`).
2. Выгрузите свежий список уников в `data/uniques.json`.
3. Добавьте новую опцию в `<select id="league-select">` в шапке страниц.

## Деплой на GitHub Pages

В репозитории уже настроен официальный workflow [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml):

1. В настройках репозитория GitHub откройте **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. При каждом push в ветку `main` и по расписанию **каждый час в `:15` UTC** (`cron: '15 * * * *'`) workflow автоматически запускает `python3 scripts/build_gold_flips.py --fetch --best-effort` (официальный GGG CDN, 0% риска бана, без `trade2`), проверяет снимок через `--check` и деплоит сайт на `https://<user>.github.io/<repo>/` (все пути в проекте строго относительные `./assets/...` и `./data/...`).
