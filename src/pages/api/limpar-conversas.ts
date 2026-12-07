// Chamado uma vez por dia pelo cron da Vercel (vercel.json), que envia o CRON_SECRET no cabeçalho.
import type { APIRoute } from 'astro';
import { apagarConversasAntigas } from '../../lib/chat-registro';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || request.headers.get('authorization') !== `Bearer ${segredo}`) {
    return new Response('Não autorizado.', { status: 401 });
  }
  return Response.json({ ok: true, apagadas: await apagarConversasAntigas() });
};
