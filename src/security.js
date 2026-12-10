import { config } from './config.js';

export const isAdmin = ctx => Boolean(ctx.from && config.admins.includes(ctx.from.id));

export async function requireAdmin(ctx) {
  if (isAdmin(ctx)) return true;
  await ctx.reply('⛔ Команда доступна только администраторам.');
  return false;
}