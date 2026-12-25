# Скрипты теста

Повторяют тест OpenRouter из [Results](../results.md#openrouter-без-своего-сервера) на ссылках из [Recipe links](../recipe-links.md). В ролике 20 рецепта нет: он проверяет, что ответ `no_recipe`, а не ошибка и не выдумка. Прогоны, сделанные до добавления ссылки, сравниваются без неё. Нужен Node.js 20+ и ключ OpenRouter в файле `.env` в корне репозитория (`OPENROUTER_API_KEY=…`). Запускать из корня репозитория.

| Скрипт | Что делает | Ключ |
|---|---|---|
| `fetch-sources.mjs` | Шаг 1: достаёт описание и речь каждого ролика через `web_fetch` и кладёт в [sources](../sources/). Готовые файлы не трогает: чтобы скачать заново, удалите файл | нужен |
| `assemble.mjs` | Шаг 2: собирает рецепты одной моделью из `sources`, пишет ответы и `_run.json` (цена и время), затем сравнивает с эталоном | нужен |
| `run-module.mjs` | Оба шага через настоящий модуль [src/extract](../../../../src/extract/) на свежей загрузке, затем сравнение с эталоном. Нужен Node.js 24+. Папку с готовым прогоном не перезаписывает | нужен |
| `compare.mjs` | Сравнивает статус, число рецептов и ингредиенты в папке с ответами с [expected](../expected/) | не нужен |
| `steps.mjs` | Сравнивает шаги с эталоном: покрытие, порядок, время и температура | не нужен |
| `stability.mjs` | Сравнивает несколько полных прогонов между собой, по каждой ссылке показывает, что изменилось | не нужен |
| `coverage.mjs` | Проверяет, что в `sources` есть все цитаты эталона | не нужен |

## Проверить смену модели или инструкции

```sh
node --env-file=.env doc/research/tests/scripts/assemble.mjs deepseek/deepseek-v4.1-flash doc/research/tests/results/new-run
node --env-file=.env doc/research/tests/scripts/assemble.mjs <модель> <папка> <файл с инструкцией>
```

Инструкция по умолчанию: [results/openrouter-deepseek-v5/prompt.md](../results/openrouter-deepseek-v5/prompt.md), первая версия: [results/openrouter-deepseek/prompt.md](../results/openrouter-deepseek/prompt.md). Запрос ждёт ответ не дольше 120 с и повторяется, всего до 3 попыток. Своя инструкция оформляется так же: markdown-файл, текст в блоке `` ```text ``. Папка с ответами перезаписывается. Прогон всех ссылок на DeepSeek стоит около $0.05.

Сравнить готовые ответы без запросов к OpenRouter:

```sh
node doc/research/tests/scripts/compare.mjs doc/research/tests/results/openrouter-deepseek
node doc/research/tests/scripts/compare.mjs doc/research/tests/results/openrouter-deepseek --detail
```

## Повторить весь тест на свежей загрузке

`SOURCES=<папка>` направляет оба шага в другую папку и не трогает [sources](../sources/):

```sh
SOURCES=doc/research/tests/repeat/run-4/sources node --env-file=.env doc/research/tests/scripts/fetch-sources.mjs
SOURCES=doc/research/tests/repeat/run-4/sources node --env-file=.env doc/research/tests/scripts/assemble.mjs deepseek/deepseek-v4.1-flash doc/research/tests/repeat/run-4/answers
node doc/research/tests/scripts/stability.mjs doc/research/tests/sources,doc/research/tests/results/openrouter-deepseek-v4 doc/research/tests/repeat/run-4
```

Папка прогона для `stability.mjs`: либо `<dir>` с `sources/` и `answers/`, либо пара `<sources>,<answers>`.

Тот же тест через настоящий модуль, около $0.06:

```sh
node --env-file=.env doc/research/tests/scripts/run-module.mjs doc/research/tests/repeat/module-run-5
```

`--detail` показывает по каждой ссылке, что пропущено, где количество не совпало, что повторено и что лишнее.

Скрипт сравнения недосчитывает: не узнаёт часть названий в другом падеже или на английском. Его числа годятся, чтобы сравнивать прогоны между собой, а не как точная оценка.

## Ответы моделей

| Папка | Модель |
|---|---|
| [openrouter-deepseek](../results/openrouter-deepseek/) | `deepseek/deepseek-v4.1-flash` |
| [openrouter-haiku](../results/openrouter-haiku/) | `anthropic/claude-haiku-5.5` |
| [openrouter-gemini-3.1](../results/openrouter-gemini-3.1/) | `google/gemini-3.1-flash-lite` |
| [openrouter-gemini-2.5](../results/openrouter-gemini-2.5/) | `google/gemini-2.5-flash-lite` |

Все четыре получили одинаковые `sources` и одну инструкцию.
