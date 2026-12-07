// PREÇO EM REAIS DOS ITENS — usado pelo site (api/catalogo.js) e pela cobrança Pix (api/sacola.js),
// para o Pix cobrar exatamente o valor que a pessoa vê na tela.

import { redis } from "./redis.js";

const CHAVE_PRECOS = "catalogo:precos-vivo";   // gravado pelo robô dos preços (scripts/precos-robo.mjs)

// Regra do preço em reais mostrado no site (a mesma da Calculadora do admin):
// NFT + 2% da compra de ETH + US$ 0,09 a cada R$ 100 + taxa NFT-SE (15%, mínimo de US$ 0,60), tudo vezes o dólar.
const REGRA_PRECO = { compraEth: 0.02, fixo: 0.09, porReais: 100, taxa: 0.15, minimo: 0.60 };
// Preço que não dá para confiar vira "Consulte": acima deste valor em reais, ou item com só 1 anúncio à venda
const CONSULTE_ACIMA_RS = 3000;
const PRECO_VALIDO_POR_MS = 3 * 60 * 60e3;   // se o robô parar por mais de 3 h, o site volta a mostrar só as faixas

export function precoEmReais(usd, dolar) {
  const r = REGRA_PRECO;
  const total = usd * (1 + r.compraEth) + r.fixo * (usd * dolar) / r.porReais + Math.max(usd * r.taxa, r.minimo);
  return Math.round(total * dolar * 100) / 100;
}

export async function lerPrecos() {
  try {
    const p = JSON.parse((await redis("GET", CHAVE_PRECOS)) || "null");
    if (!p || !p.atualizado || Date.now() - new Date(p.atualizado).getTime() > PRECO_VALIDO_POR_MS) return null;
    const rs = {}, consulte = [], ofertas = {}, proximos = {};
    for (const [slug, usd] of Object.entries(p.usd || {})) {
      if (!(usd > 0)) continue;
      const valor = precoEmReais(usd, p.dolar);
      if (p.anuncios && p.anuncios[slug] > 0) ofertas[slug] = p.anuncios[slug];
      if (valor > CONSULTE_ACIMA_RS || (p.anuncios && p.anuncios[slug] === 1)) { consulte.push(slug); continue; }
      rs[slug] = valor;
      // os anúncios seguintes ao menor (para quem quer mais de uma unidade), só até o limite do "Consulte"
      const seg = ((p.proximos && p.proximos[slug]) || []).slice(1).map(u => precoEmReais(u, p.dolar)).filter(v => v <= CONSULTE_ACIMA_RS);
      if (seg.length) proximos[slug] = seg;
    }
    return { atualizado: p.atualizado, dolar: p.dolar, rs, consulte, ofertas, proximos };
  } catch {
    return null;
  }
}

