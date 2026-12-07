import Anthropic from '@anthropic-ai/sdk';
import { ANTHROPIC_API_KEY } from 'astro:env/server';
import { CHAT_SYSTEM_PROMPT } from './chat-prompt';
import { registrarConversa } from './chat-registro';
import { EMAIL_REGEX } from './contact-mail';
import { MENSAGEM_TELEFONE_INVALIDO, telefoneBrasileiroValido } from './phone';
import { createRateLimiter, isAllowedOrigin } from './request-guard';

// Modelo rápido e barato, adequado a um chat de atendimento. Trocar aqui se quiser respostas mais elaboradas.
const MODEL = 'claude-haiku-5-5';
const MAX_TOKENS = 2048;
const MAX_MESSAGES = 30;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_TOOL_ROUNDS = 3;

const isRateLimited = createRateLimiter(30, 15 * 60 * 1000);

const MENSAGEM_FALHA =
  'Não consegui responder agora. Tente de novo ou chame no WhatsApp.';

/** Dados que o servidor validou e o navegador mostra no cartão de confirmação. */
export interface ResumoAgendamento {
  nome: string;
  telefone: string;
  email: string;
  empresa: string;
  horario: string;
  assunto: string;
}

/** Linha do NDJSON enviado ao navegador. */
type Evento =
  | { t: 'texto'; v: string }
  | { t: 'resumo'; v: ResumoAgendamento }
  | { t: 'erro'; v: string }
  | { t: 'fim' };

const FERRAMENTA_AGENDAMENTO: Anthropic.Tool = {
  name: 'preparar_agendamento',
  description:
    'Mostra ao visitante um resumo do pedido de conversa com a equipe da Aurion, com botões para conferir, aceitar a política de privacidade e enviar. ' +
    'Não envia nada sozinha: o envio só acontece quando a pessoa confirma. ' +
    'Use quando já tiver nome, WhatsApp com DDD, o assunto e a preferência de horário.',
  // Entrada pequena, mas o padrão do SDK em streaming com ferramenta própria é ligar isto e validar no servidor.
  eager_input_streaming: true,
  input_schema: {
    type: 'object',
    properties: {
      nome: { type: 'string', description: 'Nome da pessoa.' },
      telefone: { type: 'string', description: 'WhatsApp com DDD, como a pessoa escreveu.' },
      assunto: { type: 'string', description: 'O que a pessoa quer resolver, em uma ou duas frases.' },
      horario: { type: 'string', description: 'Preferência de dia e período, ex.: "terças à tarde".' },
      empresa: { type: 'string', description: 'Nome da empresa, se informado.' },
      email: { type: 'string', description: 'E-mail, se informado.' },
    },
    required: ['nome', 'telefone', 'assunto', 'horario'],
  },
};

const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Valida a entrada da ferramenta. A IA pode errar ou ser induzida a errar, então nada passa sem checagem. */
function validarAgendamento(input: unknown): { ok: true; dados: ResumoAgendamento } | { ok: false; erro: string } {
  if (!input || typeof input !== 'object') return { ok: false, erro: 'Entrada inválida.' };
  const d = input as Record<string, unknown>;

  const dados: ResumoAgendamento = {
    nome: texto(d.nome, 120),
    telefone: texto(d.telefone, 30),
    email: texto(d.email, 254),
    empresa: texto(d.empresa, 120),
    horario: texto(d.horario, 200),
    assunto: texto(d.assunto, 1000),
  };

  const faltando = (['nome', 'telefone', 'assunto', 'horario'] as const).filter((k) => !dados[k]);
  if (faltando.length) return { ok: false, erro: `Faltam dados obrigatórios: ${faltando.join(', ')}.` };
  if (!telefoneBrasileiroValido(dados.telefone)) return { ok: false, erro: MENSAGEM_TELEFONE_INVALIDO };
  if (dados.email && !EMAIL_REGEX.test(dados.email)) return { ok: false, erro: 'O e-mail informado não é válido.' };

  return { ok: true, dados };
}

/** Aceita só texto, alternando usuário e assistente, começando e terminando no usuário. */
function lerHistorico(payload: unknown): Anthropic.MessageParam[] | null {
  if (!payload || typeof payload !== 'object') return null;
  const bruto = (payload as { messages?: unknown }).messages;
  if (!Array.isArray(bruto) || bruto.length === 0) return null;

  const mensagens: Anthropic.MessageParam[] = [];
  for (const item of bruto.slice(-MAX_MESSAGES)) {
    if (!item || typeof item !== 'object') return null;
    const { role, content } = item as { role?: unknown; content?: unknown };
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') return null;
    const limpo = content.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!limpo) continue;
    const anterior = mensagens.at(-1);
    // Junta mensagens seguidas do mesmo papel (ex.: saudação local + resposta).
    if (anterior && anterior.role === role) anterior.content = `${anterior.content}\n\n${limpo}`;
    else mensagens.push({ role, content: limpo });
  }

  while (mensagens[0]?.role === 'assistant') mensagens.shift();
  if (mensagens.length === 0 || mensagens.at(-1)?.role !== 'user') return null;
  return mensagens;
}

interface ChatRequest {
  payload: unknown;
  origin: string | null;
  requestOrigin: string;
  siteOrigin?: string;
  ip?: string;
  signal: AbortSignal;
}

const json = (status: number, error: string) => Response.json({ ok: false, error }, { status });

export async function handleChat({ payload, origin, requestOrigin, siteOrigin, ip, signal }: ChatRequest): Promise<Response> {
  if (!isAllowedOrigin(origin, requestOrigin, siteOrigin)) return json(403, 'Origem não autorizada.');
  if (ip && isRateLimited(ip)) return json(429, 'Muitas mensagens em pouco tempo. Aguarde alguns minutos.');
  if (!ANTHROPIC_API_KEY) return json(503, 'O assistente está indisponível no momento.');

  const historico = lerHistorico(payload);
  if (!historico) return json(400, 'Mensagem inválida.');

  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY, timeout: 30_000, maxRetries: 1 });
  const encoder = new TextEncoder();

  const corpo = new ReadableStream<Uint8Array>({
    async start(controller) {
      const enviar = (evento: Evento) => controller.enqueue(encoder.encode(`${JSON.stringify(evento)}\n`));
      const messages = [...historico];
      let resposta = '';

      try {
        for (let rodada = 0; rodada < MAX_TOOL_ROUNDS; rodada++) {
          const stream = client.messages.stream(
            {
              model: MODEL,
              max_tokens: MAX_TOKENS,
              // Chat de atendimento: pouco raciocínio, resposta rápida.
              output_config: { effort: 'low' },
              system: [{ type: 'text', text: CHAT_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
              tools: [FERRAMENTA_AGENDAMENTO],
              messages,
            },
            { signal },
          );
          stream.on('text', (delta) => {
            resposta += delta;
            enviar({ t: 'texto', v: delta });
          });

          const mensagem = await stream.finalMessage();

          if (mensagem.stop_reason === 'refusal') {
            enviar({ t: 'erro', v: 'Não posso ajudar com isso aqui. Para outros assuntos, chame no WhatsApp.' });
            break;
          }

          const chamadas = mensagem.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
          if (chamadas.length === 0) break;

          // Entrada cortada por max_tokens pode parecer válida; melhor não usar.
          if (mensagem.stop_reason === 'max_tokens') {
            enviar({ t: 'erro', v: MENSAGEM_FALHA });
            break;
          }

          messages.push({ role: 'assistant', content: mensagem.content });

          const resultados: Anthropic.ToolResultBlockParam[] = chamadas.map((chamada) => {
            if (chamada.name !== FERRAMENTA_AGENDAMENTO.name) {
              return { type: 'tool_result', tool_use_id: chamada.id, is_error: true, content: 'Ferramenta desconhecida.' };
            }
            const validacao = validarAgendamento(chamada.input);
            if (!validacao.ok) {
              return { type: 'tool_result', tool_use_id: chamada.id, is_error: true, content: validacao.erro };
            }
            enviar({ t: 'resumo', v: validacao.dados });
            return {
              type: 'tool_result',
              tool_use_id: chamada.id,
              content: 'Resumo exibido. Aguardando a pessoa conferir, aceitar a política de privacidade e tocar em "Confirmar e enviar".',
            };
          });

          messages.push({ role: 'user', content: resultados });
        }
      } catch (error) {
        if (!signal.aborted) {
          if (error instanceof Anthropic.RateLimitError) console.error('[chat] Limite da API da Anthropic atingido.');
          else if (error instanceof Anthropic.AuthenticationError) console.error('[chat] ANTHROPIC_API_KEY inválida.');
          else if (error instanceof Anthropic.APIError) console.error(`[chat] Erro da API (${error.status}):`, error.message);
          else console.error('[chat] Falha inesperada:', error);
          enviar({ t: 'erro', v: MENSAGEM_FALHA });
        }
      } finally {
        // Se a pessoa fechou a aba, o fluxo já foi cancelado e fechar de novo lança erro.
        try {
          if (!signal.aborted) enviar({ t: 'fim' });
        } catch {
          /* fluxo já encerrado */
        }
        // Salva antes de fechar: depois disso a função pode ser encerrada pela hospedagem.
        await registrarConversa((payload as { conversa?: unknown }).conversa, [
          ...historico.map((m) => ({ role: m.role, content: String(m.content) })),
          ...(resposta.trim() ? [{ role: 'assistant', content: resposta.trim() }] : []),
        ]);
        try {
          controller.close();
        } catch {
          /* fluxo já encerrado */
        }
      }
    },
  });

  return new Response(corpo, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    },
  });
}
