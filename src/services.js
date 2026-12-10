import dns from 'node:dns/promises';
import os from 'node:os';
import net from 'node:net';
import { performance } from 'node:perf_hooks';
import { status as minecraftStatus } from 'minecraft-server-util';
import { Rcon } from 'rcon-client';
import { config } from './config.js';

export async function checkWebsite(input) {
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

export async function dnsLookup(input) {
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

export async function tcpCheck(host, port) {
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

export async function getMinecraft() {
  return minecraftStatus(config.minecraft.host, config.minecraft.port, { timeout: 5000 });
}

export async function rconCommand(command) {
  if (!config.rcon.password) throw new Error('RCON не настроен в .env.');
  if (!command || command.length > 200) throw new Error('Команда пустая или слишком длинная.');
  const client = await Rcon.connect({
    host: config.rcon.host, port: config.rcon.port, password: config.rcon.password, timeout: 5000
  });
  try { return await client.send(command); } finally { await client.end(); }
}

export function systemStats() {
  const total = os.totalmem(), used = total - os.freemem();
  return {
    host: os.hostname(), os: os.platform() + ' ' + os.arch(),
    uptime: Math.floor(os.uptime()), ramTotal: (total / 1024 ** 3).toFixed(2),
    ramUsed: (used / 1024 ** 3).toFixed(2), ramPercent: Math.round(used / total * 100),
    load: os.loadavg().map(v => v.toFixed(2)).join(' / ')
  };
}

export async function askAI(prompt) {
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