# Обновление и развёртывание

## Как изменение попадает на Cloudflare

1. Изменение приходит в `main` через PR. GitHub проверяет каждый PR: типы, тесты, пробная сборка ([check.yml](../.github/workflows/check.yml)).
2. После слияния Cloudflare (Workers Builds) сам забирает `main` и запускает `npm run deploy`. Эта команда сначала повторяет проверку. Если она не прошла, продолжает работать прошлая версия.
3. Развёрнутую копию проверяет `npm run smoke -- <адрес>`: без токена копия отказывает, с токеном отдаёт рецепт, и рецепт сохранён в базе. Первый запуск извлекает рецепт (около $0.002), следующие бесплатно получают сохранённый. Сразу после развёртывания часть запросов ещё может попасть на прошлую версию: если проверка не прошла, повторите её через минуту.

Секреты (`OPENROUTER_API_KEY`, `ACCESS_TOKEN`) хранятся в Cloudflare и при обновлении остаются прежними.

## Подключить репозиторий к Cloudflare

Делается один раз, в [панели Cloudflare](https://dash.cloudflare.com/?to=/:account/workers-and-pages):

1. Workers & Pages → `family-recipe-hub` → Settings → Builds → Connect.
2. Выбрать GitHub и репозиторий. Доступ достаточно дать только к нему.
3. Ветка: `main`. Build command: пусто. Deploy command: `npm run deploy`.
4. Preview builds выключить: у предварительных версий свои настройки и секреты, без них они не работают.

Имя Worker в панели должно совпадать с `name` в [wrangler.jsonc](../wrangler.jsonc).

## База рецептов

База D1 подключена к Worker под именем `DB` ([ADR 0003](adr/0003-recipe-storage.md)). Таблицы Worker создаёт и обновляет сам.

В [wrangler.jsonc](../wrangler.jsonc) нет ни имени, ни ID базы, потому что у каждой семьи она своя. Если база уже подключена, развёртывание оставляет её на месте, и права на D1 ему не нужны. Нужны они только один раз, чтобы базу создать:

- **Развёртывание вручную** (`npm run deploy` после `wrangler login`) создаёт базу само.
- **Workers Builds** создать её не может: у его токена нет прав на D1. Если Worker уже развёрнут без базы, до слияния подключите её в панели Cloudflare:
  1. Storage & Databases → D1 → Create, имя `family-recipe-hub-db`.
  2. Workers & Pages → `family-recipe-hub` → Bindings → Add → D1 database. Variable name: `DB`, база из шага 1.

## Входы ассистентов

Входы через OAuth ([ADR 0005](adr/0005-assistant-sign-in.md)) лежат в Cloudflare KV, подключённом под именем `OAUTH_KV`. Хранилище создаётся при развёртывании, и у стандартного токена Workers Builds [есть права на KV](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/#api-token). Если развёртывание остановилось на создании KV, подключите его в панели: Storage & Databases → KV → Create, затем Workers & Pages → `family-recipe-hub` → Bindings → Add → KV namespace. Variable name: `OAUTH_KV`.

## Развернуть вручную

```sh
npx wrangler login
npm run deploy
```

Первый раз вместе с секретами из `.env`: `npx wrangler deploy --secrets-file .env`.

Осторожно: `wrangler deploy --secrets-file` может взять значения из `.env`, а не из указанного файла. Секреты тестовой копии задавайте через `wrangler secret put <NAME> --name <копия>`.

Поменять секрет: `npx wrangler secret put ACCESS_TOKEN`.

## Вернуть прошлую версию

```sh
npx wrangler rollback
```

Откат меняет только развёрнутую версию, рецепты в базе остаются. Следующее слияние в `main` снова развернёт код из `main`, поэтому ошибку нужно исправить или отменить и там.
