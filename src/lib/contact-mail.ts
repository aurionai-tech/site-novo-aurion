import {
  CONTACT_MAIL_FROM,
  CONTACT_MAIL_TO,
  MICROSOFT_CLIENT_ID,
  MICROSOFT_CLIENT_SECRET,
  MICROSOFT_TENANT_ID,
} from 'astro:env/server';
import { sendGraphMail } from './microsoft-graph-mail';
import { MENSAGEM_TELEFONE_INVALIDO, telefoneBrasileiroValido } from './phone';
import { createRateLimiter, isAllowedOrigin } from './request-guard';

const FALLBACK_MAILBOX = 'contato@aurionai.com.br';
const MAX_FIELD_LENGTH = 5000;

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ContactResult {
  status: number;
  body: { ok: true } | { ok: false; error: string };
}

interface ContactRequest {
  payload: unknown;
  origin: string | null;
  requestOrigin: string;
  siteOrigin?: string;
  ip?: string;
}

const isRateLimited = createRateLimiter(5, 15 * 60 * 1000);

function field(data: Record<string, unknown>, key: string): string {
  const value = data[key];
  return typeof value === 'string' ? value.trim().slice(0, MAX_FIELD_LENGTH) : '';
}

const fail = (status: number, error: string): ContactResult => ({ status, body: { ok: false, error } });

export async function handleContactSubmission({
  payload,
  origin,
  requestOrigin,
  siteOrigin,
  ip,
}: ContactRequest): Promise<ContactResult> {
  if (!isAllowedOrigin(origin, requestOrigin, siteOrigin)) return fail(403, 'Origem não autorizada.');
  if (ip && isRateLimited(ip)) return fail(429, 'Muitas tentativas. Aguarde alguns minutos e tente de novo.');

  if (!payload || typeof payload !== 'object') return fail(400, 'Dados inválidos.');
  const data = payload as Record<string, unknown>;

  if (field(data, '_hp')) return { status: 200, body: { ok: true } };

  const nome = field(data, 'nome').replace(/[\r\n]+/g, ' ').slice(0, 120);
  const email = field(data, 'email');
  const telefone = field(data, 'telefone');
  const contexto = field(data, 'contexto') || field(data, 'processo');

  const emailValido = EMAIL_REGEX.test(email) && email.length <= 254;
  const origem = field(data, 'origem') || 'site';
  const horario = field(data, 'horario').slice(0, 200);

  if (!nome) return fail(400, 'Informe o seu nome.');
  if (!telefone) return fail(400, 'Informe o WhatsApp.');
  if (!telefoneBrasileiroValido(telefone)) return fail(400, MENSAGEM_TELEFONE_INVALIDO);
  if (!contexto) return fail(400, 'Escreva uma frase sobre o que você quer resolver.');
  if (email && !emailValido) return fail(400, 'Informe um e-mail válido.');
  if (data.lgpd !== true) return fail(400, 'É preciso concordar com a política de privacidade.');

  if (!MICROSOFT_TENANT_ID || !MICROSOFT_CLIENT_ID || !MICROSOFT_CLIENT_SECRET) {
    return fail(503, 'Envio de e-mail indisponível no momento.');
  }

  const pedidoPeloChat = origem === 'chat';

  const text = [
    pedidoPeloChat
      ? 'Pedido de conversa feito pelo assistente de IA do site. Confirme o horário com a pessoa pelo WhatsApp.'
      : 'Pedido de diagnóstico enviado pelo site.',
    '',
    `Nome: ${nome}`,
    `Empresa: ${field(data, 'empresa') || 'não informado'}`,
    `E-mail: ${email || 'não informado'}`,
    `Telefone / WhatsApp: ${telefone || 'não informado'}`,
    ...(pedidoPeloChat ? [`Preferência de horário: ${horario || 'não informada'}`] : []),
    `Ramo de atuação: ${field(data, 'segmento') || 'não informado'}`,
    `Origem: ${origem}`,
    '',
    'O que você quer resolver:',
    contexto || 'não informado',
    '',
    `Consentimento LGPD: sim (${new Date().toISOString()})`,
  ].join('\n');

  try {
    await sendGraphMail(
      { tenantId: MICROSOFT_TENANT_ID, clientId: MICROSOFT_CLIENT_ID, clientSecret: MICROSOFT_CLIENT_SECRET },
      {
        from: CONTACT_MAIL_FROM || FALLBACK_MAILBOX,
        to: (CONTACT_MAIL_TO || FALLBACK_MAILBOX).split(',').map((a) => a.trim()).filter(Boolean),
        subject: pedidoPeloChat ? `[Site Aurion] Agendamento pelo chat: ${nome}` : `[Site Aurion] Mensagem de ${nome}`,
        text,
        ...(emailValido ? { replyTo: { address: email, name: nome } } : {}),
      },
    );
  } catch (error) {
    console.error('[contato] Falha ao enviar pela Microsoft Graph:', error);
    return fail(502, 'Não foi possível enviar agora. Tente de novo em instantes.');
  }

  return { status: 200, body: { ok: true } };
}
