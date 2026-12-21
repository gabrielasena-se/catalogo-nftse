// MINHA COLEÇÃO (página de perfil)
//
// A pessoa informa a carteira (0x...) uma vez; o site lê os NFTs dela na Immutable (é tudo público)
// e o catálogo mostra o selo "Já tenho". A carteira é a mesma que a sacola já guarda no checkout
// (carteira:discord:<id>), então quem já comprou pelo site não precisa digitar de novo.
// "Comprei aqui" vem dos pedidos pagos no site (pedidos:discord:<id>).
//
// A lista de NFTs fica guardada 30 min por carteira (colecao:<carteira>) para não consultar
// a Immutable a cada página. Quem casa cada NFT com o item do catálogo é o navegador
// (pelo nome em inglês ou pelo código da imagem, igual ao robô de preços).

import { redis } from "./redis.js";
import { XP_POR_CODIGO } from "./xp-colecionador.js";

const API = "https://api.immutable.com/v1/chains/imtbl-zkevm-mainnet";
const COLECOES = {
  "0x33976ee1477c75171b2b34814d75ebc37413e589": "furni",
  "0xdbf185750d135ea5581f9853db9f9657fb843a62": "roupa",
  "0x2da5094f8c6cd42f5b3b24803f998a28b40a398f": "balao",
  "0xb7727da90019d072a5f8fdd58ff4522f796a20c5": "pet"
};
const CACHE_S = 1800;
const K = {
  carteira: id => "carteira:discord:" + id,
  cache: c => "colecao:" + c.toLowerCase(),
  trava: id => "colecao:atualizar:" + id,
  pedidos: id => "pedidos:discord:" + id,
  ranking: "colecionadores:xp"   // sorted set: XP de colecionador de cada pessoa (id do Discord), atualizado quando ela abre o perfil
};
// a posição só aparece quando já tem gente suficiente com carteira ligada (senão "1º" não quer dizer nada)
const MIN_RANKING = 5;
const xpDaLista = itens => itens.reduce((t, x) => t + (XP_POR_CODIGO[x.c] || 0) * (x.q || 1), 0);
const publico = msg => Object.assign(new Error(msg), { publico: true });
// posição de uma pessoa no ranking de colecionadores (null se ela não está nele, ou se ainda tem pouca gente).
// Só a posição: o total de pessoas nunca vai para a tela.
export async function posicaoNoRanking(discordId) {
  const xp = await redis("ZSCORE", K.ranking, String(discordId));
  if (xp == null || Number(await redis("ZCARD", K.ranking)) < MIN_RANKING) return null;
  return Number(await redis("ZCOUNT", K.ranking, "(" + xp, "+inf")) + 1;
}
export const carteiraValida = c => typeof c === "string" && /^0x[0-9a-fA-F]{40}$/.test(c);

// NFTs da carteira, só das coleções do Habbo: [{ n: nome em inglês, c: código da imagem, k: coleção, q: quantos }]
export async function lerCarteira(carteira, { atualizar = false } = {}) {
  if (atualizar) await redis("DEL", K.cache(carteira));
  const guardado = await redis("GET", K.cache(carteira));
  if (guardado) { try { return JSON.parse(guardado); } catch {} }
  const porItem = {};
  let cursor = "", paginas = 0;
  do {
    const r = await fetch(`${API}/accounts/${carteira}/nfts?page_size=200${cursor ? "&page_cursor=" + encodeURIComponent(cursor) : ""}`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error("Immutable respondeu " + r.status);
    const j = await r.json();
    for (const n of j.result || []) {
      const k = COLECOES[String(n.contract_address || "").toLowerCase()];
      if (!k) continue;
      const c = String(n.image || "").split("/").pop().replace(/\.(png|gif|webp)$/i, "");
      // a Immutable registrou parte das almofadas vermelhas como "A Snow Drift" (Monte de Neve): vale o código
      const nome = c === "nft_a4_pillow" ? "Festive Red Pillow" : String(n.name || "");
      const chave = k + "|" + nome + "|" + c;
      (porItem[chave] ||= { n: nome, c, k, q: 0 }).q += Number(n.balance) || 1;
    }
    cursor = j.page && j.page.next_cursor;
  } while (cursor && ++paginas < 25);
  const lista = { t: Date.now(), itens: Object.values(porItem) };
  await redis("SET", K.cache(carteira), JSON.stringify(lista), "EX", CACHE_S);
  return lista;
}

// Itens dos pedidos pagos no site (sem os de teste)
async function comprados(id) {
  const ids = (await redis("LRANGE", K.pedidos(id), 0, 199)) || [];
  const slugs = {};
  for (const p of ids) {
    let ped = null;
    try { ped = JSON.parse((await redis("GET", "pedido:" + p)) || "null"); } catch {}
    if (!ped || ped.teste || ped.situacao !== "pago") continue;
    for (const i of ped.itens || []) if (i.slug) slugs[i.slug] = (slugs[i.slug] || 0) + (Number(i.qtd) || 1);
  }
  return slugs;
}

/** O que a página de perfil e os selos do catálogo precisam. */
export async function minhaColecao(discordId, { atualizar = false } = {}) {
  const id = String(discordId);
  const carteira = (await redis("GET", K.carteira(id))) || "";
  const resposta = { ok: true, carteira, comprados: await comprados(id), itens: [], atualizado: null };
  if (!carteiraValida(carteira)) { await redis("ZREM", K.ranking, id); return { ...resposta, carteira: "" }; }
  // "Atualizar agora": no máximo uma vez por minuto por pessoa
  if (atualizar && (await redis("SET", K.trava(id), "1", "NX", "EX", 60)) === "OK") await redis("DEL", K.cache(carteira));
  try {
    const l = await lerCarteira(carteira);
    resposta.itens = l.itens; resposta.atualizado = l.t;
    // XP de colecionador e posição na comunidade NFT-SE
    const xp = xpDaLista(l.itens);
    resposta.xp = xp;
    if (xp > 0) {
      await redis("ZADD", K.ranking, xp, id);
      if (Number(await redis("ZCARD", K.ranking)) >= MIN_RANKING)
        resposta.posicao = Number(await redis("ZCOUNT", K.ranking, "(" + xp, "+inf")) + 1;
    } else await redis("ZREM", K.ranking, id);
  } catch (e) {
    console.error("[colecao]", e);
    resposta.erro = "Não consegui ler a sua carteira agora. Tente de novo em instantes.";
  }
  return resposta;
}

export async function salvarCarteira(discordId, bruto) {
  const id = String(discordId), c = String(bruto || "").trim();
  if (!c) { await redis("DEL", K.carteira(id)); return minhaColecao(id); }
  if (!carteiraValida(c)) throw publico("Confira a carteira: ela começa com 0x e tem 42 caracteres.");
  await redis("SET", K.carteira(id), c);
  return minhaColecao(id);
}
