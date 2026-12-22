# Обновление и развёртывание

## Как изменение попадает на Cloudflare

1. Изменение приходит в `main` через PR. GitHub проверяет каждый PR: типы, тесты, пробная сборка ([check.yml](../.github/workflows/check.yml)).
2. После слияния Cloudflare (Workers Builds) сам забирает `main` и запускает `npm run deploy`. Эта команда сначала повторяет проверку. Если она не прошла, продолжает работать прошлая версия.
3. Развёрнутую копию проверяет `npm run smoke -- <адрес>`: без токена копия отказывает, с токеном отдаёт рецепт. Стоит около $0.002.

Секреты (`OPENROUTER_API_KEY`, `ACCESS_TOKEN`) хранятся в Cloudflare и при обновлении остаются прежними.

## Подключить репозиторий к Cloudflare

Делается один раз, в [панели Cloudflare](https://dash.cloudflare.com/?to=/:account/workers-and-pages):

1. Workers & Pages → `family-recipe-hub` → Settings → Builds → Connect.
2. Выбрать GitHub и репозиторий. Доступ достаточно дать только к нему.
3. Ветка: `main`. Build command: пусто. Deploy command: `npm run deploy`.
4. Preview builds выключить: у предварительных версий свои настройки и секреты, без них они не работают.

Имя Worker в панели должно совпадать с `name` в [wrangler.jsonc](../wrangler.jsonc).

## Развернуть вручную

```sh
npx wrangler login
npm run deploy
```

Первый раз вместе с секретами из `.env`: `npx wrangler deploy --secrets-file .env`.

Поменять секрет: `npx wrangler secret put ACCESS_TOKEN`.

## Вернуть прошлую версию

```sh
npx wrangler rollback
```

Откат меняет только развёрнутую версию. Следующее слияние в `main` снова развернёт код из `main`, поэтому ошибку нужно исправить или отменить и там.
