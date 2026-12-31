# Библиотека рецептов крафта PoE 2 (Трек 1) — план реализации

> **Для агентских исполнителей:** ОБЯЗАТЕЛЬНЫЙ ПОДНАВЫК: используйте `superpowers:subagent-driven-development` (рекомендуется) или `superpowers:executing-plans` для поэтапной реализации плана. Для отслеживания шагов используется синтаксис чекбоксов (`- [ ]`).

**Цель:** Создать отдельную страницу `navigator.html` («Библиотека рецептов») с фильтрами, поиском RU/EN, пошаговым кликером «Что выпало?» и шпаргалкой для всех 23 рецептов крафта и базовой подготовки PoE 2, не перегружая `crafting.html`.

**Архитектура:** Рецепты хранятся в 3 независимых JSON-шардах (`data/trees/*.json`) по единой JSON-схеме (`data/craft-trees.schema.json`), собираются и валидируются скриптом `scripts/build_craft_trees.py` в единый файл `data/craft-trees.json`. Клиентская логика разделена на чистый тестируемый движок (`assets/js/navigator-engine.js`) и DOM-контроллер (`assets/js/navigator.js`) поверх стилей `assets/css/style.css` + `assets/css/navigator.css`.

**Технологический стек:** Ванильный HTML5 / CSS3 / JavaScript (ESM), `Python 3.12` (сборщик-валидатор и `sanitize_check.py`), `Node.js 24` (`node --test` для unit-тестов без внешних пакетов).

**Спецификация:** `docs/superpowers/specs/2027-01-01-poe2-craft-library-design.md`

## Глобальные ограничения

- Строго ванильный HTML5, CSS3 и JS без сборщиков (`npm install`, React, Vue, Vite запрещены).
- Полная совместимость с акварельно-пергаментной темой `assets/css/style.css` и тёмными слотами инвентаря (`--slot-bg`, `--parchment-card`, `--emerald`, `--gold`, `--crimson`).
- Никаких запросов к `pathofexile.com/trade2`, `POESESSID`, макросов или внешних API (сканер пар Альвы вынесен в Трек 2).
- Все пути в коде, JSON и документации строго относительные от корня репозитория; `python scripts/sanitize_check.py` обязан возвращать `EXIT=0` (0 утечек локальных путей ОС, file-URI, личных ников и персональных бюджетов).
- Запрещено ссылаться в `data/trees/*.json` на 3 иконки под удаление (`auric-gold.png`, `omen-of-sinistral-exaltation.png`, `omen-of-the-liege.png`); использовать только оставшиеся 24 файла из `assets/icons/`.
- Адаптивная вёрстка без горизонтального скролла на `390px` и `1440px`, `0` ошибок `console.error` и `0` ответов `404` на всех 6 страницах.
- Тексты шагов рецептов — простой живой русский язык («порог новичка»), без канцелярита и дублей в скобках, с явным разделением вечной механики и цен лиги.

## Фокус ревью (Review Focus)

1. **Битый или пустой deep-link `?recipe=unknown-id`:** при переходе по несуществующему `id` страница не падает с ошибкой, показывает витрину всех 23 рецептов и понятное уведомление «Рецепт не найден» (проверяется тестом в Задаче 5).
2. **Откат «Назад» и пересчёт счётчика Div при смене ветки:** при нажатии «Назад» на стартовом шаге состояние не ломается, а при откате с ветки и выборе другого исхода счётчик потраченных Div точно равен сумме текущей цепочки без дублей и отрицательных значений (проверяется тестом в Задаче 5).
3. **Поиск RU/EN с разным регистром, пробелами и `ё`/`е` + 0 совпадений:** запросы вида `"  HORROR  "`, `"ёлка"`/`"елка"`, `"sandsworn"` корректно фильтруют карточки вместе с выбранными категорией/бюджетом/статусом; при 0 результатах показывается пустое состояние с кнопкой «Сбросить фильтры» (проверяется тестом в Задаче 5).
4. **Невалидный граф или запрещённая иконка в JSON-шарде:** цикл `A -> B -> A`, битый `nextStepId`, недостижимый шаг, отсутствие терминального шага или ссылка на удаляемую/несуществующую иконку заставляют `scripts/build_craft_trees.py --check` вернуть `EXIT != 0` с указанием `recipe.id` и `step.id`, не перезаписывая `data/craft-trees.json` (проверяется тестом в Задаче 1).
5. **Ошибка загрузки `data/craft-trees.json` и сохранение прогресса при смене режима:** при сетевой ошибке/404 отображается понятный блок ошибки с кнопкой повтора; переключение «Что выпало?» <-> «Вся схема целиком» сохраняет текущий шаг и историю прохождения (проверяется тестом в Задаче 5).

### Матрица волн, шардов и владения путями (Wave & Shard Matrix)

| Волна / Шард | Задача | Роль и уровень | Зависит от (`depends_on`) | Эксклюзивная запись (`paths.write`) | Режим ревью |
| --- | --- | --- | --- | --- | --- |
| Волна 0 | Задача 1: JSON-схема, сборщик-валидатор графа и тесты валидатора | `engineering-senior-developer` (`medium`) | — | `data/craft-trees.schema.json`, `scripts/build_craft_trees.py`, `tests/test_build_craft_trees.py` | На весь шаг |
| Волна 1 / Шард 1A (`⫸`) | Задача 2: Рецепты Тира 1–2 (броня, кольца, амулет — 6 рецептов) | `engineering-technical-writer` (`low`) | Волна 0 | `data/trees/tier1-armor-jewellery.json` | Потоково по готовности шарда |
| Волна 1 / Шард 1B (`⫸`) | Задача 3: Ниши Дня 20+, Base-Prepping, шлем, Vaal-флип (11 рецептов) | `engineering-technical-writer` (`low`) | Волна 0 | `data/trees/tier1-day20-prep.json` | Потоково по готовности шарда |
| Волна 1 / Шард 1C (`⫸`) | Задача 4: Хай-энд рецепты Тира 3 (6 рецептов) | `engineering-technical-writer` (`low`) | Волна 0 | `data/trees/tier3-highend.json` | Потоково по готовности шарда |
| Волна 1 / Шард 1D (`⫸`) | Задача 5: Страница `navigator.html`, движок, стили и Node-тесты | `engineering-frontend-developer` (`medium`) | Волна 0 | `navigator.html`, `assets/js/navigator-engine.js`, `assets/js/navigator.js`, `assets/css/navigator.css`, `tests/navigator.test.mjs` | Потоково по готовности шарда |
| Волна 2 | Задача 6: Сборка `data/craft-trees.json`, навигация 6 страниц, чистка 3 иконок, `README.md`, аудит деплоя | `engineering-minimal-change-engineer` (`low`) | Волна 1 (1A, 1B, 1C, 1D) | `data/craft-trees.json`, `index.html`, `crafting.html`, `farming.html`, `uniques.html`, `atlas-helper.html`, `README.md`, удаление 3 иконок в `assets/icons/` | На весь шаг |
| Волна 3 | Задача 7: Сквозная проверка (`sanitize_check`, `build_craft_trees --check`, `node --test`, браузер `390px`/`1440px`, финальное ревью) | `engineering-code-reviewer` (`medium`) + браузерная проверка | Волна 2 | `[]` (только чтение и верификация) | Финальная приёмка |

---

## Единый контракт данных (задаётся в Волне 0, используется всеми шардами)

Каждый шард `data/trees/<shard>.json` имеет структуру `{ "shard": "<name>", "recipes": [ Recipe, ... ] }`.
Собранный `data/craft-trees.json` имеет структуру:
- `meta`: `{ schemaVersion: "1.0", league: "Conquerors of Wraeclast", patch: "1.0.1.1", snapshotDate: "2026-12-31", recipeCount: 23, sources: string[] }`
- `categories`: фиксированный массив из 8 объектов `{ id, label }`: `gloves` («Перчатки»), `boots` («Ботинки»), `rings` («Кольца»), `amulets` («Амулеты»), `weapons` («Оружие»), `jewels-offhand` («Самоцветы/Фокусы/Скипетры»), `tablets-prep` («Таблички и Base-Prepping»), `uniques` («Уники»).
- `budgetTiers`: `low` («До 15 Div»), `mid` («30–70 Div»), `high` («120+ Div»).
- `statuses`: `active` («Рабочий»), `caution` («Осторожно / дисперсия»), `hypothesis` («Гипотеза»).
- `recipes`: массив объектов `Recipe`:
  - `id` (`^[a-z0-9][a-z0-9-]{2,48}$`, уникален), `title`, `titleEn`, `category`, `budgetTier`, `budgetLabel`, `status`, `icon` (`./assets/icons/<file>.png`), `summary`, `searchTags: string[]`, `sources: string[]`, `evergreenNote`, `leaguePriceNote`, `evLink: string | null`, `startStepId`, `steps: Step[]`.
- Каждый `Step`:
  - `id` (уникален внутри рецепта), `kind` (`"action" | "terminal"`), `title`, `icon`, `instruction`, `costDiv` (`number >= 0`), `costLabel`, `volatility` (`"evergreen" | "market"`), `warning: string | null`, `outcomeTone` (`"profit" | "salvage" | "brick" | "neutral"`), `choices: Choice[]` (`>= 1` для `action`, `0` для `terminal`).
- Каждый `Choice`:
  - `label`, `tone` (`"good" | "mid" | "warn" | "brick"`), `nextStepId`, `extraCostDiv` (`number >= 0`).

**Разрешённые иконки в `assets/icons/` (24 файла):** `chaos.png`, `divine.png`, `essence-of-horror.png`, `essence-of-the-breach.png`, `flesh-catalyst.png`, `fracturing-orb.png`, `greater-exalted-orb.png`, `headhunter.png`, `massive-greathammer.png`, `massive-mitts.png`, `omen-of-catalysing-exaltation.png`, `omen-of-dextral-crystallisation.png`, `omen-of-dextral-necromancy.png`, `omen-of-light.png`, `omen-of-the-sovereign.png`, `omen-of-whittling.png`, `pale-sovereigns-demand.png`, `preserved-collarbone.png`, `preserved-jawbone.png`, `preserved-rib.png`, `prismatic-ring.png`, `reaver-catalyst.png`, `sandsworn-sandals.png`, `solar-amulet.png`.

---

### Задача 1 (Волна 0): JSON-схема и сборщик-валидатор `build_craft_trees.py`

**Файлы:**
- Создать: `data/craft-trees.schema.json`
- Создать: `scripts/build_craft_trees.py`
- Тест: `tests/test_build_craft_trees.py`

**Интерфейсы:**
- Использует (Consumes): `data/crafting.json` (поле `meta` как эталон лиги/патча), каталог `assets/icons/`.
- Предоставляет (Produces):
  - CLI: `python scripts/build_craft_trees.py` (собирает `data/craft-trees.json` из `data/trees/*.json`, при ошибках не перезаписывает выходной файл и выходит с кодом `1`).
  - CLI: `python scripts/build_craft_trees.py --check` (проверяет шарды и соответствие собранного `data/craft-trees.json` без записи).
  - CLI: `python scripts/build_craft_trees.py --shard <path>` (валидирует один шард в изоляции — для самопроверки Шардов 1A–1C).
  - Python-функция `validate_recipe(recipe: dict, icons_dir: Path, forbidden_icons: set[str]) -> list[str]`.

- [ ] **Шаг 1. Написать падающие unit-тесты валидатора (включая кейс 4 из Review Focus)**

Создать `tests/test_build_craft_trees.py` на `unittest`:
```python
def test_valid_recipe_passes(): ...
def test_broken_next_step_id_fails(): ...
def test_cycle_detection_fails(): ...          # A -> B -> A
def test_missing_terminal_step_fails(): ...
def test_unreachable_step_fails(): ...
def test_missing_or_forbidden_icon_fails(): ... # включая auric-gold.png, omen-of-sinistral-exaltation.png, omen-of-the-liege.png
def test_invalid_category_or_budget_fails(): ...
```

- [ ] **Шаг 2. Запустить тесты и убедиться, что они падают**

Команда: `python -m unittest tests/test_build_craft_trees.py -v`  
Ожидается: FAIL (`ModuleNotFoundError` / отсутствие `scripts/build_craft_trees.py`).

- [ ] **Шаг 3. Создать `data/craft-trees.schema.json` и реализовать `scripts/build_craft_trees.py`**

Зафиксировать в `data/craft-trees.schema.json` полный контракт из раздела выше. В `scripts/build_craft_trees.py` реализовать `validate_recipe(...)`, проверку уникальности `recipe.id` между шардами, DFS-проверку отсутствия циклов (строгий DAG), проверку достижимости всех шагов от `startStepId`, наличия `>= 1` терминала, существования иконок в `assets/icons/` и запрета 3 удаляемых иконок, а также флаги `--check` и `--shard`.

- [ ] **Шаг 4. Запустить тесты и убедиться, что все проверки проходят**

Команда: `python -m unittest tests/test_build_craft_trees.py -v`  
Ожидается: PASS (7/7 тестов OK).

- [ ] **Шаг 5. Передать результат координатору**

Вернуть координатору список созданных файлов, `git diff --stat` и вывод `unittest`. Коммит не выполнять.

---

### Задача 2 (Волна 1 / Шард 1A `⫸`): Рецепты Тира 1–2 (броня, кольца, амулет — 6 рецептов)

**Файлы:**
- Создать: `data/trees/tier1-armor-jewellery.json`

**Интерфейсы:**
- Использует (Consumes): `data/craft-trees.schema.json`, `scripts/build_craft_trees.py --shard`, источники `crafting.html`, `farming.html`, `data/crafting.json`.
- Предоставляет (Produces): 6 валидных рецептов с точными `id`:
  1. `gloves-2s-horror` (`gloves`, `low`, `active`, `evLink: "./crafting.html#ev-calculator"`)
  2. `boots-4b-sandsworn` (`boots`, `mid`, `active`, `evLink: "./crafting.html#ev-calculator"`)
  3. `boots-eldra-chill` (`boots`, `low`, `active`, `evLink: null`)
  4. `rings-flesh-prismatic` (`rings`, `low`, `caution`, `evLink: "./crafting.html#ev-calculator"`)
  5. `rings-sovereign-alloy` (`rings`, `low`, `active`, `evLink: null`)
  6. `amulet-proj-transmute` (`amulets`, `low`, `active`, `evLink: null`)

- [ ] **Шаг 1. Заполнить `data/trees/tier1-armor-jewellery.json` всеми 6 рецептами**

Для каждого рецепта оформить дерево шагов с реальными развилками и стоп-правилами (например, для `gloves-2s-horror`: стоп при `S=3`, БЕЗ `Omen of the Liege`; для `boots-4b-sandsworn`: база строго `8–10d`, стоп при `>12d`, БЕЗ `Sovereign`; для `rings-flesh-prismatic`: 50.8% брик — фиксировать убыток, не спасать через `Auric/Eternal Gold`). Все тексты — живой простой русский язык, без канцелярита и дублей в скобках, с заполненными `evergreenNote` и `leaguePriceNote`. Иконки — строго из 24 разрешённых.

- [ ] **Шаг 2. Прогнать валидацию шарда и санитайзер**

Команда: `python scripts/build_craft_trees.py --shard data/trees/tier1-armor-jewellery.json; python scripts/sanitize_check.py`  
Ожидается: `PASS: 6 recipes valid` и `PASS: 0 forbidden matches`, `EXIT=0`.

- [ ] **Шаг 3. Передать результат координатору**

Вернуть координатору путь файла, `git diff --stat` и вывод обеих команд. Коммит не выполнять.

---

### Задача 3 (Волна 1 / Шард 1B `⫸`): Ниши Дня 20+, Base-Prepping, шлем и Vaal-флип (11 рецептов)

**Файлы:**
- Создать: `data/trees/tier1-day20-prep.json`

**Интерфейсы:**
- Использует (Consumes): `data/craft-trees.schema.json`, `scripts/build_craft_trees.py --shard`, источники `crafting.html` (вкладка `day20`) и `farming.html` (Hideout-методы).
- Предоставляет (Produces): 11 валидных рецептов с точными `id`:
  1. `jewel-sapphire-es` (`jewels-offhand`, `low`, `active`)
  2. `jewel-emerald-attack` (`jewels-offhand`, `low`, `active`)
  3. `jewel-ruby-melee` (`jewels-offhand`, `low`, `active`)
  4. `catalysts-3to1-reforge` (`tablets-prep`, `low`, `hypothesis`)
  5. `focus-ilvl35-sanguar` (`jewels-offhand`, `mid`, `active`)
  6. `sceptre-minions-sanguar` (`jewels-offhand`, `mid`, `active`)
  7. `tablets-precursor-roll` (`tablets-prep`, `low`, `active`)
  8. `base-prep-greatswords` (`tablets-prep`, `low`, `active`)
  9. `base-prep-other-bases` (`tablets-prep`, `low`, `active`)
  10. `helmet-es-well-of-souls` (`tablets-prep`, `low`, `caution`)
  11. `uniques-vaal-flip-socket` (`uniques`, `low`, `caution`)

- [ ] **Шаг 1. Заполнить `data/trees/tier1-day20-prep.json` всеми 11 рецептами**

Зафиксировать ключевые ловушки и стоп-правила в шагах: `catalysts-3to1-reforge` явно помечен как `hypothesis` (серверные веса неизвестны, не масштабировать без теста); `focus-ilvl35-sanguar` — конфликт `Transcendent Alloy` с обычным `Cast Speed` и отсутствие `+2/+3`; `sceptre-minions-sanguar` — не путать `Sanguar Resin` с `Sanguine Iron`, потолок `+4 Minions`; `tablets-precursor-roll` — `% Quantity` нет; `base-prep-greatswords` — не кидать `Annul`/`Fracture`; `helmet-es-well-of-souls` — честно обозначить как технику блокировки `Max Life` перед раскрытием. Иконки — строго из 24 разрешённых.

- [ ] **Шаг 2. Прогнать валидацию шарда и санитайзер**

Команда: `python scripts/build_craft_trees.py --shard data/trees/tier1-day20-prep.json; python scripts/sanitize_check.py`  
Ожидается: `PASS: 11 recipes valid` и `PASS: 0 forbidden matches`, `EXIT=0`.

- [ ] **Шаг 3. Передать результат координатору**

Вернуть координатору путь файла, `git diff --stat` и вывод обеих команд. Коммит не выполнять.

---

### Задача 4 (Волна 1 / Шард 1C `⫸`): Хай-энд рецепты Тира 3 (6 рецептов)

**Файлы:**
- Создать: `data/trees/tier3-highend.json`

**Интерфейсы:**
- Использует (Consumes): `data/craft-trees.schema.json`, `scripts/build_craft_trees.py --shard`, источники `crafting.html` (вкладки `amulets`, `mace`, `meta`) и `data/crafting.json`.
- Предоставляет (Produces): 6 валидных рецептов с точными `id`:
  1. `amulet-solar-breach` (`amulets`, `high`, `active`, `evLink: "./crafting.html#ev-calculator"`)
  2. `mace-2h-giant-maul` (`weapons`, `high`, `active`, `evLink: null`)
  3. `sword-2h-1250-pdps` (`weapons`, `high`, `caution`, `evLink: null`)
  4. `ring-gold-50-rarity` (`rings`, `high`, `caution`, `evLink: null`)
  5. `ring-mnemonic-manastack` (`rings`, `mid`, `caution`, `evLink: null`)
  6. `ring-mom-mana-before-life` (`rings`, `mid`, `active`, `evLink: null`)

- [ ] **Шаг 1. Заполнить `data/trees/tier3-highend.json` всеми 6 рецептами**

Зафиксировать критичные стоп-правила и кэшбэк-ветки: для `amulet-solar-breach` — 20 катализаторов до 40% Q, `+3 Projectile/Trap` НЕ апаются; для `mace-2h-giant-maul` — лимит `<=382 Str` под Giant's Blood, кэшбэк при промахе в `AS`, `Greater Exalt` (не Perfect) на Life Leech; для `sword-2h-1250-pdps` — шаг `30% Q` пропускать; для `ring-mom-mana-before-life` — `Altered Collarbone` БЕЗ `Abyssal Echoes`. Иконки — строго из 24 разрешённых.

- [ ] **Шаг 2. Прогнать валидацию шарда и санитайзер**

Команда: `python scripts/build_craft_trees.py --shard data/trees/tier3-highend.json; python scripts/sanitize_check.py`  
Ожидается: `PASS: 6 recipes valid` и `PASS: 0 forbidden matches`, `EXIT=0`.

- [ ] **Шаг 3. Передать результат координатору**

Вернуть координатору путь файла, `git diff --stat` и вывод обеих команд. Коммит не выполнять.

---

### Задача 5 (Волна 1 / Шард 1D `⫸`): UI `navigator.html`, движок и TDD-тесты на Node

**Файлы:**
- Создать: `assets/js/navigator-engine.js`
- Создать: `assets/js/navigator.js`
- Создать: `assets/css/navigator.css`
- Создать: `navigator.html`
- Тест: `tests/navigator.test.mjs`

**Интерфейсы:**
- Использует (Consumes): `assets/css/style.css`, `assets/js/common.js`, контракт `data/craft-trees.json` из Волны 0.
- Предоставляет (Produces):
  - ESM-функции в `assets/js/navigator-engine.js`:
    - `normalizeSearch(text: string): string` (trim, lowercase, `ё -> е`)
    - `filterRecipes(recipes: Recipe[], filters: { category: string, budgetTier: string, status: string, query: string }): Recipe[]`
    - `createWalkState(recipe: Recipe): WalkState` (`{ recipeId, currentStepId, history: Array<{ stepId, choiceLabel, addedDiv }>, totalDiv }`)
    - `applyChoice(recipe: Recipe, state: WalkState, choiceIndex: number): WalkState`
    - `stepBack(recipe: Recipe, state: WalkState): WalkState`
    - `resolveDeepLink(recipes: Recipe[], searchString: string): { recipe: Recipe | null, notFoundId: string | null }`
  - Страница `navigator.html` с шапкой `#main-nav` (активный пункт «Библиотека рецептов»), фильтрами, сеткой карточек и модальной/развёрнутой панелью рецепта с переключателем `Алгоритм («Что выпало?»)` / `Вся схема целиком (Шпаргалка)`.

- [ ] **Шаг 1. Написать падающие Node-тесты в `tests/navigator.test.mjs` (включая кейсы 1, 2, 3, 5 из Review Focus)**

Использовать встроенный `node:test` и `node:assert/strict` с фикстурой из 3 мини-рецептов:
```js
test("filterRecipes: нормализация регистра, пробелов, ё/е и EN-тегов + 0 совпадений", () => { ... });
test("createWalkState / applyChoice / stepBack: точный пересчёт Div при откате и смене ветки, защита на старте", () => { ... });
test("resolveDeepLink: валидный ?recipe=<id>, пустой ?recipe=, несуществующий ?recipe=ghost", () => { ... });
test("state preservation: смена режима algorithm <-> cheatsheet не меняет WalkState", () => { ... });
```

- [ ] **Шаг 2. Запустить тесты и убедиться, что они падают**

Команда: `node --test tests/navigator.test.mjs`  
Ожидается: FAIL (`ERR_MODULE_NOT_FOUND` для `assets/js/navigator-engine.js`).

- [ ] **Шаг 3. Реализовать `assets/js/navigator-engine.js` и пройти все unit-тесты**

Реализовать чистые безDOM-функции по сигнатурам из блока `Интерфейсы`.  
Команда: `node --test tests/navigator.test.mjs`  
Ожидается: PASS (все тесты зелёные).

- [ ] **Шаг 4. Реализовать `navigator.html`, `assets/css/navigator.css` и `assets/js/navigator.js`**

- В `navigator.html` подключить `./assets/css/style.css`, `./assets/css/navigator.css`, `./assets/js/common.js` и `<script type="module" src="./assets/js/navigator.js"></script>`.
- В `assets/js/navigator.js`: загружать `./data/craft-trees.json`, при сбое `fetch` рендерить читаемый блок ошибки с кнопкой «Повторить»; синхронизировать `?recipe=<id>` через `history.replaceState`; при `notFoundId` показывать витрину и уведомление «Рецепт не найден»; сохранять `WalkState` при переключении вкладок `Что выпало?` и `Вся схема целиком`; для пустого поиска показывать кнопку «Сбросить фильтры».
- В `assets/css/navigator.css`: использовать только переменные из `style.css`, обеспечить корректную вёрстку на `390px` (1 колонка карточек, крупные кнопки исходов во всю ширину) и `1440px` (сетка 3 колонки, читаемая карточка шага и боковая лента истории).

- [ ] **Шаг 5. Запустить тесты и санитайзер, передать результат координатору**

Команда: `node --test tests/navigator.test.mjs; python scripts/sanitize_check.py`  
Ожидается: PASS, `EXIT=0`. Вернуть координатору список файлов, `git diff --stat` и вывод проверок. Коммит не выполнять.

---

### Задача 6 (Волна 2): Интеграция, сборка `data/craft-trees.json` и очистка

**Файлы:**
- Создать/обновить: `data/craft-trees.json` (через `scripts/build_craft_trees.py`)
- Изменить: `index.html`, `crafting.html`, `farming.html`, `uniques.html`, `atlas-helper.html` (блок `#main-nav`)
- Изменить: `README.md`
- Удалить: `assets/icons/auric-gold.png`, `assets/icons/omen-of-sinistral-exaltation.png`, `assets/icons/omen-of-the-liege.png`

**Интерфейсы:**
- Использует (Consumes): `scripts/build_craft_trees.py`, все 3 шарда `data/trees/*.json`, `navigator.html`.
- Предоставляет (Produces): собранный `data/craft-trees.json` на ровно 23 рецепта и сквозную навигацию на всех 6 HTML-страницах.

- [ ] **Шаг 1. Удалить 3 неиспользуемые иконки и собрать `data/craft-trees.json`**

Удалить `assets/icons/auric-gold.png`, `assets/icons/omen-of-sinistral-exaltation.png`, `assets/icons/omen-of-the-liege.png`.  
Команда: `python scripts/build_craft_trees.py`  
Ожидается: `BUILT: data/craft-trees.json (23 recipes, 0 errors)`, `EXIT=0`.

- [ ] **Шаг 2. Добавить ссылку «Библиотека рецептов» в `#main-nav` всех 5 существующих HTML-страниц**

Вставить `<a class="nav-link" href="./navigator.html">Библиотека рецептов</a>` сразу после ссылки «Главная» в `index.html`, `crafting.html`, `farming.html`, `uniques.html`, `atlas-helper.html` (в `navigator.html` она уже с классом `is-active`). На `index.html` дополнительно добавить кнопку перехода в блок `hero-actions`.

- [ ] **Шаг 3. Обновить `README.md` и проверить `.github/workflows/deploy-pages.yml`**

Добавить в `README.md` раздел про `navigator.html` (23 рецепта, 2 режима) и команды `python scripts/build_craft_trees.py --check` и `node --test tests/navigator.test.mjs`. Убедиться, что `.github/workflows/deploy-pages.yml` по-прежнему копирует в `_site/` только `*.html`, `assets/` и `data/` (без `docs/`, `tests/`, `scripts/`).

- [ ] **Шаг 4. Прогнать полный набор детерминированных проверок**

Команда: `python scripts/build_craft_trees.py --check; python -m unittest tests/test_build_craft_trees.py -v; node --test tests/navigator.test.mjs; python scripts/sanitize_check.py`  
Ожидается: все 4 команды завершаются с `EXIT=0`.

- [ ] **Шаг 5. Передать результат координатору**

Вернуть координатору список изменённых/удалённых файлов, `git diff --stat` и фактический вывод 4 проверок. Коммит не выполнять.

---

### Задача 7 (Волна 3): Финальная проверка, независимое ревью и живой браузерный прогон

**Файлы:**
- Только чтение: весь репозиторий (`paths.write = []`).

**Интерфейсы:**
- Использует (Consumes): результаты Волны 2, локальный HTTP-сервер (`python -m http.server`) и браузерная проверка.
- Предоставляет (Produces): отчёт приёмки со скриншотами `390px` и `1440px`, логом консоли/сети и вердиктом рецензента.

- [ ] **Шаг 1. Повторить автоматические проверки на итоговой ревизии**

Команда: `python scripts/build_craft_trees.py --check; python -m unittest tests/test_build_craft_trees.py -v; node --test tests/navigator.test.mjs; python scripts/sanitize_check.py`  
Ожидается: все 4 команды PASS (`EXIT=0`).

- [ ] **Шаг 2. Живой браузерный прогон всех 6 страниц (`1440px` и `390px`)**

Поднять локальный сервер из корня репозитория и проверить в браузере:
- Все 6 страниц (`index.html`, `navigator.html`, `crafting.html`, `farming.html`, `uniques.html`, `atlas-helper.html`): `0` `console.error`, `0` ответов `404`, нет горизонтального скролла на `390px` и `1440px`.
- На `navigator.html`: фильтрация по категории/бюджету/статусу, поиск RU/EN, прохождение рецепта «Перчатки 2S» по шагам до финала, кнопка «Назад» и пересчёт Div, переключение в «Вся схема целиком» и обратно, переход по `?recipe=amulet-solar-breach` и `?recipe=nonexistent`.

- [ ] **Шаг 3. Независимое ревью и последующие шаги по разрешению владельца**

Провести ревью по маршруту `NORMAL` (`engineering-code-reviewer`, `medium`). После приёмки — отдельным шагом синхронизировать хаб Obsidian (`poe-2.md`) и по явному разрешению владельца выполнить коммит и пуш на GitHub Pages через выделенную git-роль.
