// Mostra as conversas do assistente. Uso:
//   vercel env pull .env.local
//   node --env-file=.env.local scripts/ler-conversas.mjs
import { get, list } from '@vercel/blob';

const blobs = [];
let cursor;
do {
  const pagina = await list({ prefix: 'conversas/', cursor });
  blobs.push(...pagina.blobs);
  cursor = pagina.cursor;
} while (cursor);

blobs.sort((a, b) => a.uploadedAt - b.uploadedAt);
for (const blob of blobs) {
  const { stream } = await get(blob.url, { access: 'private', useCache: false });
  const { mensagens } = await new Response(stream).json();
  console.log(`\n=== ${blob.uploadedAt.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
  for (const m of mensagens) console.log(`${m.role === 'user' ? 'Visitante' : 'IA'}: ${m.content}\n`);
}
console.log(`${blobs.length} conversa(s).`);
