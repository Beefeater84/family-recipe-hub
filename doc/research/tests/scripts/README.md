# Скрипты теста

Повторяют тест OpenRouter из [Results](../results.md#openrouter-без-своего-сервера) на 19 ссылках из [Recipe links](../recipe-links.md). Нужен Node.js 20+ и ключ OpenRouter в файле `.env` в корне репозитория (`OPENROUTER_API_KEY=…`). Запускать из корня репозитория.

| Скрипт | Что делает | Ключ |
|---|---|---|
| `fetch-sources.mjs` | Шаг 1: достаёт описание и речь каждого ролика через `web_fetch` и кладёт в [sources](../sources/). Готовые файлы не трогает: чтобы скачать заново, удалите файл | нужен |
| `assemble.mjs` | Шаг 2: собирает рецепты одной моделью из `sources`, пишет ответы и `_run.json` (цена и время), затем сравнивает с эталоном | нужен |
| `compare.mjs` | Сравнивает папку с ответами с [expected](../expected/) | не нужен |
| `coverage.mjs` | Проверяет, что в `sources` есть все цитаты эталона | не нужен |

## Проверить смену модели или инструкции

```sh
node --env-file=.env doc/research/tests/scripts/assemble.mjs deepseek/deepseek-v4.1-flash doc/research/tests/results/new-run
node --env-file=.env doc/research/tests/scripts/assemble.mjs <модель> <папка> <файл с инструкцией>
```

Инструкция по умолчанию: [results/openrouter-deepseek/prompt.md](../results/openrouter-deepseek/prompt.md). Своя инструкция оформляется так же: markdown-файл, текст в блоке `` ```text ``. Папка с ответами перезаписывается. Прогон 19 ссылок на DeepSeek стоит около $0.05.

Сравнить готовые ответы без запросов к OpenRouter:

```sh
node doc/research/tests/scripts/compare.mjs doc/research/tests/results/openrouter-deepseek
node doc/research/tests/scripts/compare.mjs doc/research/tests/results/openrouter-deepseek --detail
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
