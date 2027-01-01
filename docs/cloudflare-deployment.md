# Life Maps: Cloudflare Free + Vercel

## Целевые ресурсы

- Репозиторий: `TamiArt/health_roadmap`. Main не изменять напрямую.
- Worker: `health-roadmap`; MCP: `https://health-roadmap.plantcare-tami.workers.dev/mcp`.
- D1: `health-roadmap-db`, UUID `814cd080-d854-4d35-8ef5-5df064227885`, binding `HEALTH_DB`.
- `plantcare-tami` — существующий общий workers.dev subdomain аккаунта, не имя целевого Worker. Не менять его и не обращаться к другим проектам.
- Vercel: `https://healthroadmap.vercel.app`; `vercel.json` проксирует /api/* на отдельный Worker. Vercel также проксирует /mcp и discovery. Корень сайта — SPA; production POST на / возвращает 405. Прямой Worker /mcp сохраняется как запасной адрес.
- Секрет `DATA_ENCRYPTION_KEY`: 32 случайных байта в hex; создан как secret_text при первом deploy. Никогда не логировать, не класть в Git, не менять при обычном deploy. Потеря ключа означает потерю доступа к зашифрованным копиям.

## Архитектура и ограничения

- `server/request-handler.mjs` — общий API для Node и Worker. `server/cloudflare/worker.mjs` — Fetch-адаптер, `d1-database.mjs` — асинхронный D1, отдельная миграция.
- Данные шифруются AES-256-GCM, разбиваются на части по 1 МиБ, записываются атомарным D1 batch с CAS и идентификатором операции. Шифрованные части кодируются base64; обычные JSON медицинских записей не сохраняются в D1.
- OAuth PKCE/DCR, scopes чтение/добавление, отзыв, хеширование токенов, secure-cookie. Частотные ограничения в D1. SQLite-вариант остаётся поддерживаемым.
- Cloudflare ограничивает снимок 20 МиБ (меньше локального SQLite-лимита 100 МиБ); при превышении API 413, локальные данные остаются на устройстве. Не удалять документы для освобождения места без согласия пользователя. Нужен следующий этап инкрементального хранения больших файлов.
- Vercel origin и Worker origin различаются; гостевая IndexedDB остаётся на исходном сайте. После регистрации существующая логика предлагает перенос локального пространства в аккаунт. Перед переносом экспортировать резервную копию.
- Бесплатные квоты Cloudflare общие для аккаунта; при исчерпании запросы могут перестать выполняться. Не включать платный план.

## Обновление Worker

1. Проверить точный ID базы в wrangler.jsonc и в Cloudflare. Не применять SQL к другим D1.
2. Перед изменениями схемы сделать резервную копию и проверить восстановление. Применять только новые миграции к health-roadmap-db. 0001 уже применена при создании (идемпотентный DDL).
3. Сборка, typecheck, unit, E2E; затем deploy только целевого Worker с сохранением действующего секрета: Wrangler (с авторизованным токеном, `npx wrangler deploy --keep-vars`) или Cloudflare API. Не заменять ключ.
4. Проверить GET /api/ready = 200 и GET /.well-known/oauth-authorization-server = 200. Неавторизованный /mcp и legacy /api/mcp = 401.
5. Временно создать синтетический аккаунт, проверить OAuth, API ↔ MCP, повтор операции и отзыв. Удалить только созданный тестовый аккаунт.
6. После merge владельцем проверить прокси Vercel /api/ready и оба направления синхронизации из реального интерфейса. Не считать production UI проверенным до этого.

## Фактическая проверка 29.12.2026

Новый Worker и отдельная D1 успешно созданы; инициализация схемы прошла. Проверены реальные HTTP-ответы: readiness, OAuth consent/PKCE/token, MCP запись наблюдения, повтор без дубля, API чтение/запись, MCP чтение, отзыв/401. Синтетический аккаунт и OAuth-клиент удалены. Развёртывание frontend на Vercel из feature-ветки не подтверждено, требуется merge владельцем. Проверки крупных архивов и подключение внешнего клиента ещё не завершены.

## Исправление браузерной OAuth-авторизации 29.12.2026

Worker `health-roadmap` обновлён из ветки `fix/mcp-oauth-origin-2026-12-29` (deployment `d91f5602e3474c6bb308c54df1f696f1`); исходный D1 UUID, настройки и секрет сохранены. Реальная проверка readiness, внешнего consent GET, блокировки чужого/null Origin в POST, корректного 303, PKCE, tools/list и отзыва прошла. Синтетические записи удалены. Слияние main и проверка подключения в реальном ChatGPT-клиенте остаются отдельными шагами.

## 30.12.2026 — исправление MCP и синхронизации

Worker `health-roadmap` — version `f5ec7e1a-cb92-4a7b-9d4c-dabfd9050a46`, 100% traffic, code commit `9f64f25` ветки `fix/mcp-sync-compatibility-2026-12-30`. D1 UUID и секрет шифрования сохранены; миграций нет. Live: readiness 200, /mcp discovery, ChatGPT CORS preflight 204, legacy /api/mcp 401 без токена, Vercel PUT чек-листа 200 и GET без потерь, некорректный снимок 400, OAuth DCR/consent/PKCE, tools/list, запись наблюдения из MCP → чтение через Vercel, отзыв → 401. Синтетический аккаунт/клиент удалены; реальные данные не проверялись. Изменённый UI синхронизации и toast поступят на Vercel после merge владельцем; реальное подключение ChatGPT — отдельная приёмка.

## 01.01.2027 — OAuth recovery и Vercel MCP

Без миграций и изменения существующего DATA_ENCRYPTION_KEY. Worker поддерживает OAuth-ресурсы Vercel root и /mcp по явно заданному FRONTEND_ORIGIN; proxy нельзя строить из недоверенных Host/Forwarded. Новый Worker совместим с прежним frontend. Порядок: тесты → deploy только health-roadmap → smoke Worker → merge владельцем → Vercel production deploy → smoke обоих Vercel URL. Обычный браузерный GET root должен отдавать SPA; JSON/stream/preflight root — MCP. Если клиент не отправляет заголовки, fallback /mcp.

Worker обновлён из commit `4557e1c714c4d6a4c2e3e8cd9e3cbbe0fd588691`, версия `ec15c6ef-2655-4449-8de1-a391d2c6111a`, deployment `45602623-d06e-486e-818f-719a60fa8bd6`, трафик 100%. D1 и секрет сохранены. Live smoke: обычная регистрация/вход/session через Vercel, неправильный пароль 401; на старом Worker воспроизведён повторный access_denied; на новом retry 200 → 303, PKCE 200, оба alias metadata 200/challenge 401, tools/list 7, connections 200, revoke 200/401. Синтетический аккаунт и DCR client удалены, grants 0. GitHub CI 53175998577 и Vercel commit status success. PR #25 ожидает merge владельца; production root Vercel и фактическая авторизация ChatGPT ещё не проверены.

## 01.01.2027 — production проверка после merge #25

Vercel POST root 405, /mcp 401 с корректным OAuth challenge, metadata /mcp 200. Исправлен выбор адреса в UI, убраны root rewrites. Worker и D1 не изменены. Merge новой ветки владельцем необходим только для интерфейса; /mcp уже доступен в production.

Реальный smoke публичного Vercel /mcp: DCR 201, consent 303, PKCE 200, initialize 200, tools/list 200 (7), connections 200, revoke 200/401. Тестовые аккаунт, клиент и grants удалены. PR #26; индивидуальное подключение ChatGPT требует пользователя.
