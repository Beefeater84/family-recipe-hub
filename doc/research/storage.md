# Storage: хранение рецептов

## Требования

1. Нет зависимости от одного приложения.
2. Другие программы могут читать и добавлять рецепты. У каждого члена семьи может быть своё приложение со своим доступом к общей базе.
3. Почти бесплатно, без своего постоянно включённого сервера.
4. Рецепты можно выгрузить и загрузить в другое приложение.

## Из чего состоит хранение

1. **Где лежат данные.** Общая база семьи. Она должна пережить любое приложение.
2. **Через что ими пользуются.** Приложения, которые можно менять.

Готовые приложения обычно работают со своей базой. Чтобы рецепты из общей базы появились в таком приложении, их нужно скопировать через импорт или API.

## 1. Где лежат данные

Условия указаны для бесплатных тарифов.

### Базы данных

| Вариант | Тип | Рецепты | Фото | Если не пользоваться | Карта |
|---|---|---|---|---|---|
| [Cloudflare D1](https://developers.cloudflare.com/d1/platform/pricing/) | SQLite | 5 ГБ, [до 500 МБ на базу](https://developers.cloudflare.com/d1/platform/limits/) | Отдельно, в R2 | Правила об остановке в документации не нашли | Не нужна, см. [Platforms](platforms.md) |
| [Turso](https://turso.tech/pricing) | SQLite | 5 ГБ | Отдельно | Документация противоречива: [архив через 10 дней](https://docs.turso.tech/api-reference/groups/unarchive) или [всегда доступна](https://turso.tech/blog/turso-cloud-debuts-the-new-developer-plan) | Не нужна |
| [Supabase](https://supabase.com/pricing) | PostgreSQL | 500 МБ | 1 ГБ в комплекте | **Останавливается через неделю** | Не указано |
| [Neon](https://neon.com/pricing) | PostgreSQL | 1 ГБ | 5 ГБ в комплекте | [Засыпает через 5 минут](https://neon.com/docs/introduction/plans), просыпается сама | Не нужна |

### Файлы

| Вариант | Объём | Особенности |
|---|---|---|
| [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/) | 10 ГБ | Подходит для фото и файлов JSON. Для включения [нужна карта](https://community.cloudflare.com/t/r2-free-tier-is-a-payment-method-required-on-the-free-plan/987997), сверх лимита списываются деньги |
| [GitHub](https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits) | до 10 ГБ рекомендуется | Хранит историю изменений. Файлы рекомендуются до 1 МБ, поэтому фото нужно сжимать |

В файлах нет поиска, его придётся делать отдельно.

## 2. Через что ими пользуются

Приложения описаны по их документации.

| Приложение | Своя база | Доступ для программ | Экспорт | Где работает | Особенности |
|---|---|---|---|---|---|
| [Mealie](https://mealie.io/) | SQLite или PostgreSQL | API | Есть | Нужен сервер | Самый зрелый из трёх |
| [Keep Cooking](https://github.com/tpaulshippy/keep-cooking) | Cloudflare D1 + R2 | API и MCP | JSON, Markdown, schema.org, Paprika | Cloudflare | Есть приложения для Android и iOS. Новый проект, один автор. MIT |
| [Whisk](https://github.com/rsmedstad/whisk) | Cloudflare KV + R2 | MCP | Не нашли | Cloudflare | Сайт, который ставится на телефон как приложение. AGPL |
| Своё приложение | Общая база напрямую | Какой сделаем | Какой сделаем | Где угодно | Нужно написать самим |
