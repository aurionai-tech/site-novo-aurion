import type { APIRoute } from 'astro';
import { handleChat } from '../../lib/chat';

export const prerender = false;

export const POST: APIRoute = async ({ request, clientAddress, site }) => {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    payload = undefined;
  }

  let ip: string | undefined;
  try {
    ip = clientAddress;
  } catch {
    ip = undefined;
  }

  return handleChat({
    payload,
    origin: request.headers.get('origin'),
    requestOrigin: new URL(request.url).origin,
    siteOrigin: site?.origin,
    ip,
    signal: request.signal,
  });
};
