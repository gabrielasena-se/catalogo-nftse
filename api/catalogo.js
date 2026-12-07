// CATÁLOGO — ITENS ADICIONADOS PELO PAINEL DE ADMIN
//
// COMO USAR
// 1. Coloque este arquivo dentro da pasta  api  (a mesma onde estão
//    favoritos.js e figuredata.js), com o nome  catalogo.js
// 2. Usa as variáveis de ambiente UPSTASH_REDIS_REST_URL,
//    UPSTASH_REDIS_REST_TOKEN e ADMIN_SECRET, e a sessão do Discord
//    (veja _sessao.js): só quem tem sessão ativa lê a lista, e o painel de
//    admin precisa da sessão E da senha de admin.
// 3. Publique (redeploy) o site.
//
// O que ele faz: guarda, no mesmo banco de dados (Redis) que já é usado
// pros favoritos, a lista de itens que você for cadastrando
// pelo painel (?admin=1) depois que o site já estiver no ar — sem precisar
// editar o catalogo.html nem publicar de novo. O site principal busca essa
// lista e junta com os itens que já vêm prontos no arquivo.

import { redis } from "../lib/redis.js";
import { exigirSessao } from "./_sessao.js";
import { ehAdmin } from "./_admin.js";

const CHAVE_REDIS = "catalogo:extra";
const CHAVE_FAIXAS = "catalogo:faixas";
const CHAVE_TAGS = "catalogo:tags";
const CHAVE_PRECOS = "catalogo:precos-vivo";   // gravado pelo robô dos preços (scripts/precos-robo.mjs)

// Regra do preço em reais mostrado no site (a mesma da Calculadora do admin):
// NFT + 2% da compra de ETH + US$ 0,09 a cada R$ 100 + taxa NFT-SE (15%, mínimo de US$ 0,60), tudo vezes o dólar.
const REGRA_PRECO = { compraEth: 0.02, fixo: 0.09, porReais: 100, taxa: 0.15, minimo: 0.60 };
// Preço que não dá para confiar vira "Consulte": acima deste valor em reais, ou item com só 1 anúncio à venda
const CONSULTE_ACIMA_RS = 3000;
const PRECO_VALIDO_POR_MS = 3 * 60 * 60e3;   // se o robô parar por mais de 3 h, o site volta a mostrar só as faixas

function precoEmReais(usd, dolar) {
  const r = REGRA_PRECO;
  const total = usd * (1 + r.compraEth) + r.fixo * (usd * dolar) / r.porReais + Math.max(usd * r.taxa, r.minimo);
  return Math.round(total * dolar * 100) / 100;
}

async function lerPrecos() {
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

async function lerExtras() {
  const bruto = await redis("GET", CHAVE_REDIS);
  if (!bruto) return [];
  try {
    const lista = JSON.parse(bruto);
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
}

async function lerFaixas() {
  const bruto = await redis("GET", CHAVE_FAIXAS);
  if (!bruto) return {};
  try {
    const obj = JSON.parse(bruto);
    return obj && typeof obj === "object" ? obj : {};
  } catch {
    return {};
  }
}

// Tags colocadas à mão pelo painel: { slug: ["tag", ...] }
async function lerTags() {
  const bruto = await redis("GET", CHAVE_TAGS);
  if (!bruto) return {};
  try {
    const obj = JSON.parse(bruto);
    return obj && typeof obj === "object" ? obj : {};
  } catch {
    return {};
  }
}

async function salvarFaixas(obj) {
  await redis("SET", CHAVE_FAIXAS, JSON.stringify(obj));
}

async function salvarExtras(lista) {
  await redis("SET", CHAVE_REDIS, JSON.stringify(lista));
}

function gerarSlug(texto) {
  return String(texto || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // tira acento
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export default async function handler(req, res) {
  // GET /api/catalogo?publico=1: só os preços, para quem ainda não entrou (os preços são abertos a todos;
  // itens, faixas e tags dos visitantes já vêm na página, veja api/app.js)
  if (req.method === "GET" && req.query && req.query.publico) {
    res.setHeader("Cache-Control", "public, s-maxage=120, stale-while-revalidate=300");
    return res.status(200).json({ precos: await lerPrecos() });
  }

  const sessao = await exigirSessao(req, res);
  if (!sessao) return;

  // Quem tem sessão ativa pode VER a lista (é o que o site usa pra montar o catálogo)
  if (req.method === "GET") {
    // GET /api/catalogo?vendas=<slug>: vendas do item nos últimos 7 dias (gravadas pelo robô dos preços),
    // em reais pela nossa regra, com o dólar do dia de cada venda
    // GET /api/catalogo?ultimas=1: as vendas mais recentes da rede (para o sininho), com quantas ofertas restam,
    // e quando os preços foram gravados pela última vez (o site avisa "Preços atualizados" quando muda)
    if (req.query && req.query.ultimas) {
      let u = {}, p = {};
      try { u = JSON.parse((await redis("GET", "catalogo:vendas-ultimas")) || "{}") || {}; } catch { u = {}; }
      try { p = JSON.parse((await redis("GET", CHAVE_PRECOS)) || "{}") || {}; } catch { p = {}; }
      const ultimas = (u.ultimas || []).map(([slug, quando]) => ({ slug, quando, restam: (p.anuncios || {})[slug] || 0 }));
      return res.status(200).json({ atualizado: u.atualizado || null, precos: p.atualizado || null, ultimas });
    }
    if (req.query && req.query.vendas) {
      let lista = [];
      try { lista = JSON.parse((await redis("HGET", "catalogo:vendas", String(req.query.vendas).slice(0, 80))) || "[]"); } catch { lista = []; }
      const limite = Date.now() - 7 * 24 * 60 * 60e3;
      const vendas = lista.filter(v => v[0] >= limite && v[1] > 0).map(([quando, usd, dolar]) => ({ quando, rs: precoEmReais(usd, dolar) }));
      return res.status(200).json({ vendas });
    }
    const itens = await lerExtras();
    const faixas = await lerFaixas();
    const tags = await lerTags();
    const precos = await lerPrecos();
    return res.status(200).json({ itens, faixas, tags, precos });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ erro: "Método não permitido." });
  }

  const { acao, adminSecret, item, slug, faixa, tags } = req.body || {};

  // Admin = cargo "Administrador" no Discord (ou a senha antiga), veja _admin.js
  if (!(await ehAdmin(sessao, adminSecret))) {
    return res.status(403).json({ erro: "Só quem tem o cargo Administrador no Discord pode fazer isso." });
  }

  // Só confere a senha de admin (usado pra liberar o painel na tela)
  if (acao === "verificar") {
    return res.status(200).json({ ok: true });
  }

  const extras = await lerExtras();

  // Cadastrar um item novo
  if (acao === "criar") {
    if (!item || !item.tipo || !item.pt || !item.en) {
      return res.status(400).json({ erro: "Preencha ao menos o tipo, o nome em português e em inglês." });
    }
    if (!["roupa", "furni", "balao", "emblema", "efeito", "pet"].includes(item.tipo)) {
      return res.status(400).json({ erro: "Tipo inválido." });
    }

    let slugFinal = gerarSlug(item.slug || item.pt);
    if (!slugFinal) {
      return res.status(400).json({ erro: "Não consegui gerar um código (slug) pra esse item — tenta digitar um nome com letras." });
    }
    // evita repetir um slug já usado nos itens extras
    let sufixo = 2;
    const slugsUsados = new Set(extras.map(e => e.slug));
    while (slugsUsados.has(slugFinal)) {
      slugFinal = gerarSlug(item.slug || item.pt) + "-" + sufixo;
      sufixo++;
    }

    const novoItem = {
      slug: slugFinal,
      tipo: item.tipo,
      pt: item.pt,
      en: item.en,
      img: item.img || "",
      desc: item.desc || ""
    };
    const faixaNum = parseInt(item.faixa, 10);
    if (faixaNum >= 1 && faixaNum <= 4) novoItem.faixa = faixaNum;
    if (item.tipo === "roupa") {
      novoItem.peca = item.peca || "";
      if (item.genero === "F" || item.genero === "M") novoItem.genero = item.genero;
    }

    extras.push(novoItem);
    await salvarExtras(extras);
    return res.status(200).json({ ok: true, item: novoItem });
  }

  // Remover um item cadastrado pelo painel (não remove os que já vêm no arquivo)
  if (acao === "remover") {
    if (!slug) return res.status(400).json({ erro: "Informe o item a remover." });
    const restantes = extras.filter(e => e.slug !== slug);
    if (restantes.length === extras.length) {
      return res.status(404).json({ erro: "Esse item não foi encontrado entre os cadastrados pelo painel." });
    }
    await salvarExtras(restantes);
    return res.status(200).json({ ok: true });
  }

  // Marcar (ou tirar) a faixa de preço de QUALQUER item, mesmo os que já vêm prontos no arquivo
  if (acao === "definirFaixa") {
    if (!slug) return res.status(400).json({ erro: "Informe o item." });
    const faixas = await lerFaixas();
    const faixaNum = parseInt(faixa, 10);
    if (faixaNum >= 1 && faixaNum <= 4) {
      faixas[slug] = faixaNum;
    } else {
      delete faixas[slug];
    }
    await salvarFaixas(faixas);
    return res.status(200).json({ ok: true, faixas });
  }

  // Tags de busca de QUALQUER item (lista vazia apaga as tags daquele item)
  if (acao === "definirTags") {
    if (!slug) return res.status(400).json({ erro: "Informe o item." });
    const limpas = [...new Set((Array.isArray(tags) ? tags : [])
      .map(t => String(t).trim().replace(/\s+/g, " ").slice(0, 30))
      .filter(Boolean))].slice(0, 20);
    const todas = await lerTags();
    if (limpas.length) todas[slug] = limpas; else delete todas[slug];
    await redis("SET", CHAVE_TAGS, JSON.stringify(todas));
    return res.status(200).json({ ok: true, tags: limpas });
  }

  return res.status(400).json({ erro: "Ação inválida." });
}
