// MISSÕES — tarefas simples que valem Cubos uma vez só por conta (bloco "Missões" de Recompensas).
//
// Decidido em 17/12/2026: ligar a carteira 20, salvar 1 visual 10, ter 5 favoritos 10.
// O navegador só diz QUAL missão quer receber: se ela foi cumprida, quem confere é o servidor, no banco.
//
// "Uma vez só" fica no mesmo hash dos bônus automáticos (cubinhos:auto:<discordId>, HSETNX): desfazer a missão
// (tirar a carteira, apagar o visual) e refazer não paga de novo, e um lançamento apagado pelo admin não volta.
// Cada carteira também vale uma vez só, mesmo usada em várias contas (guardada como código embaralhado, por 400 dias).

import crypto from "node:crypto";
import { redis } from "./redis.js";
import { chaveMov, idDiscordValido } from "./cubinhos.js";

export const MISSOES = [
  { id: "carteira", cubos: 20, meta: 1, motivo: "Missão: conectar a carteira" },
  { id: "visual", cubos: 10, meta: 1, motivo: "Missão: salvar um visual" },
  { id: "favoritos", cubos: 10, meta: 5, motivo: "Missão: favoritar 5 itens" }
];
const K = {
  feitos: id => "cubinhos:auto:" + id,
  carteira: id => "carteira:discord:" + id,
  carteiraUsada: c => "missao:carteira:" + crypto.createHash("sha256").update(c.toLowerCase()).digest("hex")
};
const CARTEIRA_USADA_S = 400 * 86400;
const publico = msg => Object.assign(new Error(msg), { publico: true });
const lerCarteiraSalva = async id => { const c = await redis("GET", K.carteira(id)); return /^0x[0-9a-fA-F]{40}$/.test(String(c || "")) ? c : ""; };

async function progresso(id, missao) {
  const n = missao.id === "carteira" ? (await lerCarteiraSalva(id) ? 1 : 0)
    : missao.id === "visual" ? await redis("HLEN", "visuais:discord:" + id)
    : await redis("SCARD", "favoritos:discord:" + id);
  return Math.min(missao.meta, Number(n) || 0);
}

/** [{ id, cubos, meta, feito: quanto já fez, recebida }] na ordem da tela. */
export async function estadoMissoes(discordId) {
  const id = String(discordId);
  if (!idDiscordValido(id)) return null;
  return Promise.all(MISSOES.map(async m => {
    const recebida = !!(await redis("HGET", K.feitos(id), "missao-" + m.id));
    return { id: m.id, cubos: m.cubos, meta: m.meta, feito: recebida ? m.meta : await progresso(id, m), recebida };
  }));
}

/** Paga a missão, se ela foi cumprida e ainda não foi paga. Pedir de novo não faz nada. */
export async function receberMissao(discordId, qual) {
  const id = String(discordId), m = MISSOES.find(x => x.id === qual);
  if (!idDiscordValido(id)) throw publico("Entre de novo com o Discord para receber seus Cubos.");
  if (!m) throw publico("Missão não encontrada.");
  const campo = "missao-" + m.id;
  if (await redis("HGET", K.feitos(id), campo)) return { ganhou: 0, missoes: await estadoMissoes(id) };
  if (await progresso(id, m) < m.meta) throw publico("Esta missão ainda não foi concluída.");
  if (m.id === "carteira") {
    const chave = K.carteiraUsada(await lerCarteiraSalva(id));
    const livre = await redis("SET", chave, id, "NX", "EX", CARTEIRA_USADA_S);
    if (livre !== "OK" && String(await redis("GET", chave)) !== id) throw publico("Esta carteira já foi usada nesta missão por outra conta.");
  }
  const agora = Date.now();
  if (Number(await redis("HSETNX", K.feitos(id), campo, String(agora))) !== 1) return { ganhou: 0, missoes: await estadoMissoes(id) };
  const mov = { id: "ms-" + m.id, t: agora, cubinhos: m.cubos, dourados: 0, motivo: m.motivo, tipo: "missao", auto: campo };
  try { await redis("HSET", chaveMov(id), mov.id, JSON.stringify(mov)); }
  catch (e) { await redis("HDEL", K.feitos(id), campo).catch(() => {}); throw e; }   // sem o lançamento, a missão volta a ficar por receber
  return { ganhou: m.cubos, missoes: await estadoMissoes(id) };
}
