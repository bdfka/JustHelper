import { Bot, InlineKeyboard } from 'grammy';
import { config } from './config.js';
import { isAdmin, requireAdmin } from './security.js';
import { askAI, checkWebsite, dnsLookup, tcpCheck, getMinecraft, rconCommand, systemStats } from './services.js';
import { startMonitor } from './monitor.js';

const bot = new Bot(config.token);
const keyboard = new InlineKeyboard()
  .text('🖥 Система', 'sys').text('⛏ Minecraft', 'mc').row()
  .text('🌐 Проверить сайт', 'site').text('🔎 DNS', 'dns').row()
  .text('🤖 AI', 'ai').text('🛡 CyberTools', 'cyber').row()
  .text('ℹ️ Помощь', 'help');

const help = [
  '📚 JustHelper — команды',
  '',
  '/start — главное меню',
  '/help — эта справка',
  '/status — метрики хоста бота (админ)',
  '/site https://example.com — проверить сайт',
  '/dns example.com — DNS-записи',
  '/port example.com 443 — проверить TCP-порт',
  '/mc — статус Minecraft Java',
  '/rcon list — команда Minecraft (админ)',
  '/ask вопрос — спросить AI',
  '',
  'Мониторинг: MONITOR_URLS в .env.'
].join('\\n');

bot.command('start', ctx => ctx.reply(
  '👋 Добро пожаловать в JustHelper!\\n\\nЕдиный помощник для серверов, Minecraft, сетевых инструментов и AI.\\n\\nТвой Telegram ID: ' + ctx.from.id,
  { reply_markup: keyboard }
));
bot.command('help', ctx => ctx.reply(help));

bot.command('status', async ctx => {
  if (!await requireAdmin(ctx)) return;
  const s = systemStats();
  await ctx.reply('🖥 Хост: ' + s.host + '\\nОС: ' + s.os +
    '\\nАптайм: ' + Math.floor(s.uptime / 3600) + ' ч ' + Math.floor(s.uptime % 3600 / 60) +
    ' мин\\nRAM: ' + s.ramUsed + '/' + s.ramTotal + ' GB (' + s.ramPercent + '%)' +
    '\\nLoad: ' + s.load);
});

bot.command('site', async ctx => {
  if (!ctx.match.trim()) return ctx.reply('Пример: /site https://example.com');
  try {
    const r = await checkWebsite(ctx.match.trim());
    await ctx.reply((r.ok ? '🟢 ' : '🔴 ') + r.url + '\\nHTTP: ' + (r.status ?? 'ошибка') +
      '\\nВремя: ' + r.ms + ' мс' + (r.error ? '\\nОшибка: ' + r.error : ''));
  } catch (e) { await ctx.reply('⚠️ ' + e.message); }
});

bot.command('dns', async ctx => {
  if (!ctx.match.trim()) return ctx.reply('Пример: /dns example.com');
  try {
    const r = await dnsLookup(ctx.match.trim());
    await ctx.reply('🔎 DNS: ' + r.host + '\\nA: ' + (r.A.join(', ') || '—') +
      '\\nAAAA: ' + (r.AAAA.join(', ') || '—') + '\\nMX: ' + (r.MX.join(', ') || '—') +
      '\\nNS: ' + (r.NS.join(', ') || '—'));
  } catch (e) { await ctx.reply('⚠️ ' + e.message); }
});

bot.command('port', async ctx => {
  const [host, rawPort] = ctx.match.trim().split(/\\s+/);
  if (!host || !rawPort) return ctx.reply('Пример: /port example.com 443');
  try {
    const r = await tcpCheck(host, Number(rawPort));
    await ctx.reply((r.open ? '🟢 Порт открыт' : '🔴 Порт закрыт или недоступен') +
      '\\n' + r.host + ':' + r.port + '\\nВремя: ' + r.ms + ' мс');
  } catch (e) { await ctx.reply('⚠️ ' + e.message); }
});

bot.command('mc', async ctx => {
  try {
    const mc = await getMinecraft();
    await ctx.reply('⛏ Minecraft Java\\nВерсия: ' + (mc.version?.name || '—') +
      '\\nОнлайн: ' + (mc.players?.online ?? 0) + '/' + (mc.players?.max ?? 0));
  } catch (e) { await ctx.reply('🔴 Minecraft недоступен: ' + e.message); }
});

bot.command('rcon', async ctx => {
  if (!await requireAdmin(ctx)) return;
  if (!ctx.match.trim()) return ctx.reply('Пример: /rcon list');
  try {
    const result = await rconCommand(ctx.match.trim());
    await ctx.reply('🧾 RCON:\\n' + (String(result).slice(0, 3500) || '(пустой ответ)'));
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
  await ctx.reply('🖥 ' + s.host + '\\nRAM: ' + s.ramUsed + '/' + s.ramTotal + ' GB (' + s.ramPercent + '%)\\nLoad: ' + s.load);
});
bot.callbackQuery('mc', async ctx => {
  await ctx.answerCallbackQuery();
  try {
    const mc = await getMinecraft();
    await ctx.reply('⛏ Онлайн: ' + (mc.players?.online ?? 0) + '/' + (mc.players?.max ?? 0) + '\\nВерсия: ' + (mc.version?.name || '—'));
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
startMonitor(bot);
bot.start({ onStart: info => console.log('JustHelper запущен: @' + info.username) });