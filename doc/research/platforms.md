# Platforms: где работает копия семьи

## Требования

1. Устанавливается кнопкой, без терминала.
2. Бесплатно. При превышении лимита копия останавливается, а не выставляет счёт.
3. Не нужна банковская карта.
4. Выдерживает рецепт, который готовится до нескольких минут, в том числе когда человек уже закрыл приложение.
5. База создаётся вместе с приложением.

## Сравнение

Условия бесплатных тарифов.

| | Cloudflare Workers | Vercel | Netlify | Deno Deploy | Supabase |
|---|---|---|---|---|---|
| Кнопка установки | [Есть](https://developers.cloudflare.com/workers/platform/deploy-buttons/) | [Есть](https://vercel.com/docs/deploy-button) | [Есть](https://docs.netlify.com/deploy/create-deploys/) | [Есть](https://docs.deno.com/deploy/reference/button/) | Не нашли |
| Спрашивает ключи при установке | Да, с пояснениями | Да | Да | Не указано | |
| База | D1, создаётся сама | Из каталога, например Neon | Своя | Не проверено | PostgreSQL |
| Сколько может идти запрос | [Без предела](https://developers.cloudflare.com/workers/platform/limits/), пока человек на связи | [300 с](https://vercel.com/docs/functions/configuring-functions/duration) | Не проверено | Не указано | [150 с](https://supabase.com/docs/guides/functions/limits) |
| Работа в фоне | [Queues](https://developers.cloudflare.com/queues/platform/limits/) до 15 минут, [Workflows](https://developers.cloudflare.com/workflows/reference/limits/) без предела на шаг | [Workflows](https://vercel.com/docs/plans/hobby), 50 000 событий в месяц | Есть, тариф не проверен | Не проверено | Не проверено |
| Лимит | [100 000 запросов в день](https://developers.cloudflare.com/workers/platform/pricing/) | [1 млн вызовов в месяц](https://vercel.com/docs/plans/hobby) | 300 кредитов в месяц, [15 на каждое развёртывание](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/) | [1 млн запросов в месяц](https://deno.com/deploy/pricing) | |
| Лимит исчерпан | Ошибки до следующего дня | Пауза до 30 дней | Все сайты отключаются до следующего месяца | Не указано | Не проверено |
| Если не пользоваться | Такого правила в документации не нашли | Не проверено | Не проверено | Засыпает, просыпается сам | [Останавливается через неделю](https://supabase.com/pricing) |

Карту Cloudflare для Workers и D1 не просит, а для хранилища файлов R2 просит. Официальной таблицы нет, это [опыт пользователей](https://reddit.com/r/CloudFlare/comments/1x2rszj/why_is_r2_the_only_freetier_product_that_needs_a).

## Что нужно от человека

Кнопки Cloudflare, Vercel, Netlify и Deno копируют репозиторий в аккаунт человека, поэтому кроме платформы нужен аккаунт GitHub (у части платформ подходит GitLab). Третий аккаунт: OpenRouter, туда же вносится оплата.

## Как копия получает обновления

Кнопка Cloudflare создаёт [отдельную копию, а не форк](https://github.com/cloudflare/workers-sdk/issues/14254): кнопки «Sync fork» в ней нет. После любого изменения в копии Cloudflare разворачивает её сам.

Другие проекты с такой кнопкой кладут в репозиторий процесс GitHub Actions, который переносит новую версию в копию: [по кнопке](https://github.com/lixalistudio-oss/makisend/blob/main/docs/UPDATING.md) или [каждый день](https://github.com/LJAYi/open-connector-cloudflare). Что они учитывают:

- `wrangler.jsonc` в копии менять нельзя: Cloudflare записал туда ID базы.
- Процесс не может обновлять файлы в `.github/workflows/`, для этого нужен отдельный токен.
- Сначала проверка, потом запись в `main`. Если проверка не прошла, работает прошлая версия.
