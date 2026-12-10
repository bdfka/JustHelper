# JustHelper

Модульный Telegram-бот на Node.js: CyberTools, Minecraft Control, AI Assistant и Server Monitor.

## Требования
- Node.js 20+
- Telegram bot token от [@BotFather](https://t.me/BotFather)

## Установка
```bash
npm install
cp .env.example .env
```
Заполни `BOT_TOKEN` и `ADMIN_IDS` в `.env`, затем запусти:
```bash
npm start
```

## Команды
- `/start`, `/help` — меню и справка
- `/status` — метрики хоста бота (администратор)
- `/site https://example.com` — HTTP-проверка сайта
- `/dns example.com` — DNS-записи
- `/port example.com 443` — проверка TCP-порта
- `/mc` — статус Minecraft Java-сервера
- `/rcon list` — RCON-команда (администратор)
- `/ask вопрос` — AI-помощник

## Настройка
Скопируй `.env.example` в `.env`. Для RCON включи его в `server.properties`, задай сложный пароль и не выставляй RCON в публичный интернет.

Мониторинг сайтов задаётся в `MONITOR_URLS` через запятую. Уведомления о смене состояния отправляются администраторам.

## Безопасность
- Никогда не коммить `.env` и не публикуй токены.
- Ограничь `ADMIN_IDS` доверенными Telegram ID.
- Проверяй только свои системы или системы, на проверку которых есть разрешение.
- Бот не выполняет произвольные shell-команды.
- Запускай процесс от отдельного непривилегированного пользователя.

## Структура
`src/index.js` — Telegram handlers; `src/services.js` — API и интеграции; `src/monitor.js` — мониторинг; `src/security.js` — проверки доступа.
