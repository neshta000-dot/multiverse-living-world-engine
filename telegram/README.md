# MULTIVERSE LIVING WORLD — Telegram
V1.0.4, начальный тестовый загрузчик. Не является полной реализацией девяти модулей. История не запущена. Только проверка подключения и тест меню.
## Развёртывание существующего Worker
- Cloudflare Workers & Pages → multiverse-living-world → Settings → Builds → Connect.
- Репозиторий: neshta000-dot/multiverse-living-world-engine; production branch: main; root directory: telegram; build command: npm test; deploy command: npx wrangler deploy.
- AI/DB привязки заданы в wrangler.jsonc; database_id — идентификатор ресурса, не секрет. keep_vars сохраняет переменные панели; после развёртывания проверь наличие Production secrets.
- Выключить preview builds для этого теста. При наличии Build watch paths ограничить telegram/**.
- Runtime variables and secrets: TELEGRAM_BOT_TOKEN из BotFather и SETUP_SECRET — самостоятельно сгенерированный уникальный случайный пароль не короче 24 символов. Оба Production Secret, никогда не в Git.
- Открыть https://multiverse-living-world.sulimps5.workers.dev/setup, ввести SETUP_SECRET (не токен BotFather) и нажать подключение. Проверяются Telegram, AI и DB; тест AI расходует небольшую часть лимита; вебхук защищён заголовком секретного токена.
- Проверить /start в личном чате с ботом. После успешной настройки удалить SETUP_SECRET из Runtime secrets, чтобы заблокировать повторную настройку. Не удалять TELEGRAM_BOT_TOKEN. Для повторной настройки создать новый SETUP_SECRET.
- Тест не сохраняет данные игроков, не генерирует историю, не реализует миграции и не обновляет игровые правила. Тесты локально имитируют API, реальное соединение проверяется пользователем после деплоя.

## Первая сборка
После подключения GitHub и сохранения настроек Cloudflare новый коммит в main запускает сборку. Успех сборки проверяйте в Deployments; соединение с Telegram активируется отдельно через /setup. Прогресс сборки не означает активацию игровой истории.
