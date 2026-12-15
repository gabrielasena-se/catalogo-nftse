// AVALIAÇÕES ENVIADAS PELAS PESSOAS (página inicial > depoimentos > "Deixar minha avaliação")
//
// A pessoa logada escreve e a avaliação fica ESPERANDO aprovação em site:avaliacoes
// (hash: ID do Discord -> { id, de, nick, texto, data }). Uma por pessoa: enviar de novo troca a que
// está esperando. Só depois de aprovada no #admin > 💬 Depoimentos ela vai para site:depoimentos.
// O nick é sempre o da sessão, nunca o que o navegador manda (ninguém escreve no nome de outro).

import { redis } from "./redis.js";

const CHAVE = "site:avaliacoes";
const DIAS_ESPERANDO = 90;      // sem resposta, some sozinha
const MAX_ESPERANDO = 500;
export const MIN_TEXTO = 60, MAX_TEXTO = 500;   // o mínimo enche umas 2 linhas do balão (o mesmo AVALIACAO_MIN da página)
const publico = msg => Object.assign(new Error(msg), { publico: true });
const idValido = id => /^\d{5,25}$/.test(String(id || ""));

// texto simples: sem caracteres de controle ou invisíveis de direção, no máximo uma linha em branco seguida
export const limparTexto = t => (typeof t === "string" ? t : "").slice(0, 5000)
  .replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
  .replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();

export async function enviarAvaliacao(sessao, bruto) {
  const de = String(sessao.discordUserId), nick = limparTexto(sessao.habboName).replace(/\n/g, " ").slice(0, 40);
  if (!idValido(de) || !nick) throw publico("Não encontrei o seu nick. Saia e entre de novo.");
  const texto = limparTexto(bruto);
  // espaços e linhas em branco repetidos contam como um só (não dá para completar com espaço)
  if (texto.replace(/\s+/g, " ").length < MIN_TEXTO) throw publico("Escreva pelo menos " + MIN_TEXTO + " caracteres.");
  if (texto.length > MAX_TEXTO) throw publico("Ficou grande demais: o limite é de " + MAX_TEXTO + " caracteres.");
  const jaTinha = await redis("HGET", CHAVE, de);
  if (!jaTinha && Number(await redis("HLEN", CHAVE)) >= MAX_ESPERANDO) throw publico("Temos muitas avaliações esperando. Tente de novo mais tarde.");
  const nova = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), de, nick, texto, data: new Date().toISOString().slice(0, 10) };
  await redis("HSET", CHAVE, de, JSON.stringify(nova));
  await redis("EXPIRE", CHAVE, DIAS_ESPERANDO * 86400);
  return { nova, trocou: !!jaTinha };
}

// as que esperam aprovação, da mais antiga para a mais nova
export async function avaliacoesEsperando() {
  const brutas = (await redis("HVALS", CHAVE)) || [];
  return brutas.map(b => { try { return JSON.parse(b); } catch { return null; } })
    .filter(a => a && idValido(a.de) && a.texto).sort((a, b) => (a.id < b.id ? -1 : 1));
}

// Tira da espera e devolve a avaliação (para aprovar ou recusar). O id precisa ser o que o admin viu na tela:
// se a pessoa trocou o texto nesse meio-tempo, não aprova um texto que ninguém leu.
export async function tirarDaEspera(de, id) {
  if (!idValido(de)) throw publico("Avaliação inválida.");
  let a = null;
  try { a = JSON.parse((await redis("HGET", CHAVE, String(de))) || "null"); } catch {}
  if (!a) throw publico("Essa avaliação não está mais esperando.");
  if (a.id !== id) throw publico("A pessoa mudou o texto agora há pouco. Abra a aba de novo para ler a versão nova.");
  await redis("HDEL", CHAVE, String(de));
  return a;
}
