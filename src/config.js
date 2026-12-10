import 'dotenv/config';

const list = (value = '') => value.split(',').map(v => v.trim()).filter(Boolean);

export const config = {
  token: process.env.BOT_TOKEN,
  admins: list(process.env.ADMIN_IDS).map(Number).filter(Number.isSafeInteger),
  ai: {
    key: process.env.OPENAI_API_KEY,
    baseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\\/$/, ''),
    model: process.env.OPENAI_MODEL || 'gpt-4o-mini'
  },
  minecraft: { host: process.env.MC_HOST || '127.0.0.1', port: Number(process.env.MC_PORT || 25565) },
  rcon: {
    host: process.env.RCON_HOST || '127.0.0.1',
    port: Number(process.env.RCON_PORT || 25575),
    password: process.env.RCON_PASSWORD
  },
  monitor: {
    urls: list(process.env.MONITOR_URLS),
    interval: Math.max(15, Number(process.env.MONITOR_INTERVAL_SECONDS || 60)) * 1000
  }
};

if (!config.token) throw new Error('BOT_TOKEN не задан. Скопируй .env.example в .env и укажи токен.');