import 'dotenv/config';
import dns from 'node:dns/promises';
import os from 'node:os';
import net from 'node:net';
import { performance } from 'node:perf_hooks';
import { Bot, InlineKeyboard } from 'grammy';
import { status as minecraftStatus } from 'minecraft-server-util';
import { Rcon } from 'rcon-client';

// Configuration
const list = (value = '') => value.split(',').map(v => v.trim()).filter(Boolean);
const config = {
  token: process.env.BOT_TOKEN,
  admins: list(process.env.ADMIN_IDS).map(Number).filter(Number.isSafeInteger),
  ai: {
    key: process.env.OPENAI_API_KEY,
    baseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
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

const isAdmin = ctx => Boolean(ctx.from && config.admins.includes(ctx.from.id));
async function requireAdmin(ctx) {
  if (isAdmin(ctx)) return true;
  await ctx.reply('⛔ Команда доступна только администраторам.');
  return false;
}

// Services
async function checkWebsite(input) {
  let url;
  try { url = new URL(input); } catch { throw new Error('Укажи корректный URL, например https://example.com'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Разрешены только HTTP и HTTPS.');
  const start = performance.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'manual' });
    return { ok: res.status >= 200 && res.status < 500, status: res.status, ms: Math.round(performance.now() - start), url: url.href };
  } catch (e) {
    return { ok: false, error: e.message, ms: Math.round(performance.now() - start), url: url.href };
  }
}

async function dnsLookup(input) {
  const host = input.trim().replace(/^https?:\/\//, '').split('/')[0];
  if (!host || host.length > 253 || !/^[a-zA-Z0-9.-]+$/.test(host)) throw new Error('Некорректный домен.');
  const results = await Promise.allSettled([
    dns.resolve4(host), dns.resolve6(host), dns.resolveMx(host), dns.resolveNs(host)
  ]);
  const val = r => r.status === 'fulfilled' ? r.value : [];
  return {
    host, A: val(results[0]), AAAA: val(results[1]),
    MX: val(results[2]).map(x => x.exchange + ' (' + x.priority + ')'), NS: val(results[3])
  };
}

async function tcpCheck(host, port) {
  if (!/^[a-zA-Z0-9.-]+$/.test(host) || host.length > 253) throw new Error('Некорректный хост.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Порт должен быть от 1 до 65535.');
  return new Promise(resolve => {
    const socket = new net.Socket();
    const start = performance.now();
    let settled = false;
    const finish = open => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ host, port, open, ms: Math.round(performance.now() - start) });
    };
    socket.setTimeout(4000);
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.once('timeout', () => finish(false));
    socket.connect(port, host);
  });
}

async function getMinecraft() {
  return minecraftStatus(config.minecraft.host, config.minecraft.port, { timeout: 5000 });
}

async function rconCommand(command) {
  if (!config.rcon.password) throw new Error('RCON не настроен в .env.');
  if (!command || command.length > 200) throw new Error('Команда пустая или слишком длинная.');
  const client = await Rcon.connect({
    host: config.rcon.host, port: config.rcon.port, password: config.rcon.password, timeout: 5000
  });
  try { return await client.send(command); } finally { await client.end(); }
}

function systemStats() {
  const total = os.totalmem(), used = total - os.freemem();
  return {
    host: os.hostname(), os: os.platform() + ' ' + os.arch(),
    uptime: Math.floor(os.uptime()), ramTotal: (total / 1024 ** 3).toFixed(2),
    ramUsed: (used / 1024 ** 3).toFixed(2), ramPercent: Math.round(used / total * 100),
    load: os.loadavg().map(v => v.toFixed(2)).join(' / ')
  };
}

async function askAI(prompt) {
  if (!config.ai.key) throw new Error('AI не настроен: добавь OPENAI_API_KEY в .env.');
  const response = await fetch(config.ai.baseUrl + '/chat/completions', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + config.ai.key, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: config.ai.model,
      messages: [
        { role: 'system', content: 'Ты JustHelper — технический помощник. Отвечай по-русски, понятно и по делу. Не заявляй, что выполнял действия на серверах.' },
        { role: 'user', content: prompt.slice(0, 6000) }
      ],
      temperature: 0.4
    }),
    signal: AbortSignal.timeout(30000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || 'AI API: HTTP ' + response.status);
  return data.choices?.[0]?.message?.content || 'AI не вернул ответ.';
}

// Telegram bot
const bot = new Bot(config.token);
const keyboard = new InlineKeyboard()
  .text('🖥 Система', 'sys').text('⛏ Minecraft', 'mc').row()
  .text('🌐 Проверить сайт', 'site').text('🔎 DNS', 'dns').row()
  .text('🤖 AI', 'ai').text('🛡 CyberTools', 'cyber').row()
  .text('ℹ️ Помощь', 'help');

const help = [
  '📚 JustHelper — команды', '',
  '/start — главное меню',
  '/help — эта справка',
  '/status — метрики хоста бота (админ)',
  '/site https://example.com — проверить сайт',
  '/dns example.com — DNS-записи',
  '/port example.com 443 — проверить TCP-порт',
  '/mc — статус Minecraft Java',
  '/rcon list — команда Minecraft (админ)',
  '/ask вопрос — спросить AI', '',
  'Мониторинг: MONITOR_URLS в .env.'
].join('\n');

bot.command('start', ctx => ctx.reply(
  '👋 Добро пожаловать в JustHelper!\n\nЕдиный помощник для серверов, Minecraft, сетевых инструментов и AI.\n\nТвой Telegram ID: ' + ctx.from.id,
  { reply_markup: keyboard }
));
bot.command('help', ctx => ctx.reply(help));

bot.command('status', async ctx => {
  if (!await requireAdmin(ctx)) return;
  const s = systemStats();
  await ctx.reply('🖥 Хост: ' + s.host + '\nОС: ' + s.os +
    '\nАптайм: ' + Math.floor(s.uptime / 3600) + ' ч ' + Math.floor(s.uptime % 3600 / 60) +
    ' мин\nRAM: ' + s.ramUsed + '/' + s.ramTotal + ' GB (' + s.ramPercent + '%)' +
    '\nLoad: ' + s.load);
});

bot.command('site', async ctx => {
  if (!ctx.match.trim()) return ctx.reply('Пример: /site https://example.com');
  try {
    const r = await checkWebsite(ctx.match.trim());
    await ctx.reply((r.ok ? '🟢 ' : '🔴 ') + r.url + '\nHTTP: ' + (r.status ?? 'ошибка') +
      '\nВремя: ' + r.ms + ' мс' + (r.error ? '\nОшибка: ' + r.error : ''));
  } catch (e) { await ctx.reply('⚠️ ' + e.message); }
});

bot.command('dns', async ctx => {
  if (!ctx.match.trim()) return ctx.reply('Пример: /dns example.com');
  try {
    const r = await dnsLookup(ctx.match.trim());
    await ctx.reply('🔎 DNS: ' + r.host + '\nA: ' + (r.A.join(', ') || '—') +
      '\nAAAA: ' + (r.AAAA.join(', ') || '—') + '\nMX: ' + (r.MX.join(', ') || '—') +
      '\nNS: ' + (r.NS.join(', ') || '—'));
  } catch (e) { await ctx.reply('⚠️ ' + e.message); }
});

bot.command('port', async ctx => {
  const [host, rawPort] = ctx.match.trim().split(/\s+/);
  if (!host || !rawPort) return ctx.reply('Пример: /port example.com 443');
  try {
    const r = await tcpCheck(host, Number(rawPort));
    await ctx.reply((r.open ? '🟢 Порт открыт' : '🔴 Порт закрыт или недоступен') +
      '\n' + r.host + ':' + r.port + '\nВремя: ' + r.ms + ' мс');
  } catch (e) { await ctx.reply('⚠️ ' + e.message); }
});

bot.command('mc', async ctx => {
  try {
    const mc = await getMinecraft();
    await ctx.reply('⛏ Minecraft Java\nВерсия: ' + (mc.version?.name || '—') +
      '\nОнлайн: ' + (mc.players?.online ?? 0) + '/' + (mc.players?.max ?? 0));
  } catch (e) { await ctx.reply('🔴 Minecraft недоступен: ' + e.message); }
});

bot.command('rcon', async ctx => {
  if (!await requireAdmin(ctx)) return;
  if (!ctx.match.trim()) return ctx.reply('Пример: /rcon list');
  try {
    const result = await rconCommand(ctx.match.trim());
    await ctx.reply('🧾 RCON:\n' + (String(result).slice(0, 3500) || '(пустой ответ)'));
  } catch (e) { await ctx.reply('⚠️ ' + e.message); }
});

bot.command('ask', async ctx => {
  if (!ctx.match.trim()) return ctx.reply('Пример: /ask объясни ошибку Java');
  await ctx.replyWithChatAction('typing');
  try { await ctx.reply((await askAI(ctx.match.trim())).slice(0, 4000)); }
  catch (e) { await ctx.reply('⚠️ ' + e.message); }
});

bot.callbackQuery('sys', async ctx => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: 'Только для администраторов', show_alert: true });
  const s = systemStats();
  await ctx.answerCallbackQuery();
  await ctx.reply('🖥 ' + s.host + '\nRAM: ' + s.ramUsed + '/' + s.ramTotal + ' GB (' + s.ramPercent + '%)\nLoad: ' + s.load);
});
bot.callbackQuery('mc', async ctx => {
  await ctx.answerCallbackQuery();
  try {
    const mc = await getMinecraft();
    await ctx.reply('⛏ Онлайн: ' + (mc.players?.online ?? 0) + '/' + (mc.players?.max ?? 0) + '\nВерсия: ' + (mc.version?.name || '—'));
  } catch { await ctx.reply('🔴 Minecraft-сервер недоступен.'); }
});
for (const [key, message] of [
  ['site', 'Команда: /site https://example.com'],
  ['dns', 'Команда: /dns example.com'],
  ['ai', 'Команда: /ask твой вопрос'],
  ['cyber', 'Доступно: /site, /dns, /port']
]) bot.callbackQuery(key, ctx => ctx.answerCallbackQuery({ text: message, show_alert: true }));
bot.callbackQuery('help', async ctx => { await ctx.answerCallbackQuery(); await ctx.reply(help); });

bot.catch(err => console.error('Ошибка Telegram bot:', err));

// Uptime monitor
function startMonitor() {
  if (!config.monitor.urls.length) {
    console.log('Мониторинг не настроен: MONITOR_URLS пуст.');
    return;
  }
  const lastState = new Map();
  const checkAll = async () => {
    for (const url of config.monitor.urls) {
      const result = await checkWebsite(url);
      const previous = lastState.get(url);
      lastState.set(url, result.ok);
      if (previous !== undefined && previous !== result.ok) {
        const message = result.ok
          ? '🟢 Сервис снова доступен: ' + url + '\nHTTP ' + result.status + ', ' + result.ms + ' мс'
          : '🔴 Сервис недоступен: ' + url + '\n' + (result.error || 'HTTP ' + result.status);
        for (const id of config.admins) {
          try { await bot.api.sendMessage(id, message); } catch (e) { console.error('Не удалось отправить alert:', e.message); }
        }
      }
    }
  };
  checkAll().catch(console.error);
  setInterval(() => checkAll().catch(console.error), config.monitor.interval);
  console.log('Мониторинг запущен для ' + config.monitor.urls.length + ' URL.');
}

startMonitor();
bot.start({ onStart: info => console.log('JustHelper запущен: @' + info.username) });
