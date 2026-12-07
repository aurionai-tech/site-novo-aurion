// Registro das conversas do assistente (Vercel Blob privado), para a equipe ler o que perguntam.
// Sem IP nem identificação do visitante; contatos e documentos são ocultados antes de salvar.
import { del, list, put } from '@vercel/blob';

export const DIAS_DE_RETENCAO = 30;
const PASTA = 'conversas/';
const ID_VALIDO = /^[0-9a-f-]{36}$/i;

export const ocultarDados = (texto: string) =>
  texto
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[e-mail]')
    // Telefone, CPF, CNPJ, cartão: 8 dígitos ou mais, com a pontuação usual no meio.
    .replace(/\+?\(?\d(?:[\s().\/-]{0,3}\d){7,}/g, '[número]');

export async function registrarConversa(id: unknown, mensagens: { role: string; content: string }[]) {
  // Fora da Vercel (dev sem credencial, Azure) não há onde salvar.
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) return;
  if (typeof id !== 'string' || !ID_VALIDO.test(id)) return;

  const conteudo = {
    atualizadaEm: new Date().toISOString(),
    mensagens: mensagens.map(({ role, content }) => ({ role, content: ocultarDados(content) })),
  };

  try {
    // Um arquivo por conversa, reescrito a cada resposta.
    await put(`${PASTA}${id}.json`, JSON.stringify(conteudo), {
      access: 'private',
      allowOverwrite: true,
      contentType: 'application/json',
    });
  } catch (error) {
    console.error('[chat] Não foi possível registrar a conversa:', error);
  }
}

export async function apagarConversasAntigas() {
  const limite = Date.now() - DIAS_DE_RETENCAO * 24 * 60 * 60 * 1000;
  let cursor: string | undefined;
  const antigas: string[] = [];
  do {
    const pagina = await list({ prefix: PASTA, cursor });
    antigas.push(...pagina.blobs.filter((b) => b.uploadedAt.getTime() < limite).map((b) => b.url));
    cursor = pagina.cursor;
  } while (cursor);
  if (antigas.length) await del(antigas);
  return antigas.length;
}
