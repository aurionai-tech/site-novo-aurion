import { CONTACT_ALLOWED_ORIGINS } from 'astro:env/server';

/** Aceita só pedidos do próprio site (e das origens extras de CONTACT_ALLOWED_ORIGINS). */
export function isAllowedOrigin(origin: string | null, requestOrigin: string, siteOrigin?: string): boolean {
  if (!origin) return false;
  const allowed = new Set([requestOrigin, siteOrigin]);
  for (const extra of CONTACT_ALLOWED_ORIGINS?.split(',') ?? []) allowed.add(extra.trim());
  return allowed.has(origin);
}

/**
 * Limite por IP em janela deslizante.
 * Memória por instância: na Vercel cada instância conta separado, então o limite é aproximado.
 */
export function createRateLimiter(limit: number, windowMs: number) {
  const attempts = new Map<string, number[]>();

  return function isRateLimited(ip: string): boolean {
    const now = Date.now();
    const recent = (attempts.get(ip) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit) {
      attempts.set(ip, recent);
      return true;
    }
    recent.push(now);
    attempts.set(ip, recent);
    return false;
  };
}
