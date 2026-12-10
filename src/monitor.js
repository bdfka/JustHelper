import { config } from './config.js';
import { checkWebsite } from './services.js';

export function startMonitor(bot) {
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
          ? '🟢 Сервис снова доступен: ' + url + '\\nHTTP ' + result.status + ', ' + result.ms + ' мс'
          : '🔴 Сервис недоступен: ' + url + '\\n' + (result.error || 'HTTP ' + result.status);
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