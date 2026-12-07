// SACOLA + "PERGUNTAR O PREÇO"
//
// A sacola de cada pessoa fica guardada pelo ID do Discord (sacola:discord:<id>),
// como os favoritos: entra pelo celular e continua lá.
//
//   GET  /api/sacola                                  -> { itens: [slug, ...] }
//   POST /api/sacola { slug }                         -> põe/tira o item    -> { naSacola, itens }
//   POST /api/sacola { acao:"remover", slugs:[...] }  -> tira vários        -> { itens }
//   POST /api/sacola { acao:"perguntar", itens:[{ slug, nome, nomeIngles, tipo }] }
//        O BOT NFT-SE abre um canal de ticket com a pessoa e posta esses itens
//        (veja BOT-TICKET.md). Se o ticket não estiver configurado ou der erro, manda
//        a lista para o canal da equipe pelo webhook e devolve o link do canal de tickets.
//
// COMPRA DIRETA COM PIX (Mercado Pago, veja lib/pix.js)
//   GET  /api/sacola  também devolve  pix: "teste" | "producao" | null  e a última carteira usada
//   POST /api/sacola { acao:"pix", slugs:[...], carteira:"0x...", nomes:{ slug: nome } }
//        O PREÇO É CALCULADO AQUI (lib/precos.js), nunca vem do navegador. Só entram itens com
//        preço no site (nem "Consulte", nem sem preço). Cria o pedido (pedido:<id>) e o Pix.
//        -> { pedido:{ id, total, itens, expira }, qr, qrImagem, teste }
//   POST /api/sacola { acao:"pix-status", id }    -> { situacao: "aguardando"|"pago"|"expirado"|... }
//        Quando vira "pago": avisa a equipe no Discord (uma vez só) e tira os itens da sacola.
//        A entrega por enquanto é manual; o robô comprador vem depois.
//   POST /api/sacola { acao:"pix-cancelar", id }  -> a pessoa desistiu do Pix
//
// Variáveis de ambiente: UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN,
// DISCORD_GUILD_ID + TICKET_STAFF_ROLE_IDS + TICKET_CATEGORY_ID (ticket pelo bot) e
// DISCORD_WEBHOOK_PEDIDOS (plano B; sem ela, o aviso vai para DISCORD_WEBHOOK_URL).

import { abrirTicket } from "../lib/bot/ticket/abrir.js";
import { exigirSessao } from "./_sessao.js";
import { ehAdmin } from "./_admin.js";
import { lerPrecos } from "../lib/precos.js";
import { PIX_ATIVO, PIX_TESTE, criarPix, situacaoPix, cancelarPix } from "../lib/pix.js";

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const WEBHOOK_PEDIDOS = process.env.DISCORD_WEBHOOK_PEDIDOS || process.env.DISCORD_WEBHOOK_URL || "";
const SITE = "https://nft-se.com";
// Canal de tickets de hoje (o mesmo do antigo botão "Tenho interesse")
const CANAL_TICKETS = "https://discord.com/channels/1551324519845855333/1551337178016125038";

const MAX_ITENS = 50;               // itens na sacola
const MAX_POR_PEDIDO = 30;          // itens num mesmo "perguntar o preço"
const SEGUNDOS_ENTRE_PEDIDOS = 60;  // evita cliques repetidos abrindo vários tickets
const MAX_ITENS_PIX = 20;           // itens num mesmo Pix
const MAX_TOTAL_PIX = 3000;         // R$ por Pix
const MINUTOS_PIX = 30;             // validade do Pix (o mínimo do Mercado Pago)
const DIAS_PEDIDO = 400;            // quanto tempo o pedido fica guardado
const carteiraValida = c => typeof c === "string" && /^0x[0-9a-fA-F]{40}$/.test(c);
const reaisBR = v => "R$ " + v.toFixed(2).replace(".", ",");

async function redis(...args) {
  const r = await fetch(REDIS_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
    body: JSON.stringify(args)
  });
  return (await r.json()).result;
}

const slugValido = s => typeof s === "string" && /^[a-z0-9-]{1,80}$/.test(s);
const limpar = (t, max) => String(t || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const semMarkdown = t => t.replace(/[*_`~|>]/g, "");

async function lerSacola(chave) {
  const lista = await redis("SMEMBERS", chave);
  return Array.isArray(lista) ? lista : [];
}

// Opção A: o bot abre o ticket. O bot é este mesmo projeto (lib/bot), então é uma
// chamada de função, não HTTP. Responde null quando o ticket não está configurado
// (sem DISCORD_GUILD_ID) ou deu erro, para o site usar a opção B.
async function pedirTicketAoBot(sessao, itens) {
  try {
    const dados = await abrirTicket({
      discordUserId: String(sessao.discordUserId),
      habboName: sessao.habboName || "",
      motivo: "PERGUNTAR_PRECO",
      itens
    });
    if (!dados || dados.ok !== true) return null;
    return { modo: "bot", link: typeof dados.link === "string" ? dados.link : "" };
  } catch (erro) {
    console.error("[sacola] bot não abriu o ticket:", erro);
    return null;
  }
}

// Opção B: lista no canal da equipe + a pessoa vai para o canal de tickets.
async function avisarEquipe(sessao, itens) {
  if (!WEBHOOK_PEDIDOS) return;
  const nick = semMarkdown(limpar(sessao.habboName, 40) || "Alguém");
  const linhas = itens.map(i => `• ${semMarkdown(i.nome)}${i.nomeIngles ? ` (${semMarkdown(i.nomeIngles)})` : ""} — ${i.link}`);
  let content = `🛍 **${nick}** (<@${sessao.discordUserId}>) quer saber o preço de ${itens.length} ${itens.length === 1 ? "item" : "itens"}:\n` + linhas.join("\n");
  if (content.length > 1900) content = content.slice(0, 1890) + "\n…";
  try {
    await fetch(WEBHOOK_PEDIDOS, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "Catálogo NFT-SE", content, allowed_mentions: { parse: [] } })
    });
  } catch {
    // o pedido segue: a pessoa ainda vai para o canal de tickets com a lista copiada
  }
}

// Quem pode ver o botão do Pix: no modo teste, só admin; em produção, todo mundo logado
async function pixLiberado(sessao) {
  if (!PIX_ATIVO()) return null;
  if (!PIX_TESTE()) return "producao";
  return (await ehAdmin(sessao)) ? "teste" : null;
}

async function lerPedido(id) {
  if (typeof id !== "string" || !/^P[0-9a-z]{6,30}$/.test(id)) return null;
  try { return JSON.parse((await redis("GET", "pedido:" + id)) || "null"); } catch { return null; }
}
const gravarPedido = p => redis("SET", "pedido:" + p.id, JSON.stringify(p), "EX", DIAS_PEDIDO * 86400);

async function avisarPagamento(p) {
  if (!WEBHOOK_PEDIDOS) return;
  const nick = semMarkdown(limpar(p.nick, 40) || "Alguém");
  const linhas = p.itens.map(i => `• ${semMarkdown(i.nome)} — ${reaisBR(i.rs)} — ${SITE}/#item/${i.slug}`);
  let content = (p.teste ? "🧪 **TESTE** (Pix de mentira, não entregar) — " : "") +
    `💸 **Pix pago!** Pedido \`${p.id}\` de **${nick}** (<@${p.discord}>)\n` +
    `Total: **${reaisBR(p.total)}** · Carteira: \`${p.carteira}\`\n` + linhas.join("\n");
  if (content.length > 1900) content = content.slice(0, 1890) + "\n…";
  try {
    await fetch(WEBHOOK_PEDIDOS, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "Catálogo NFT-SE", content, allowed_mentions: { parse: [] } })
    });
  } catch (e) { console.error("[pix] aviso no Discord falhou:", e); }
}

async function criarPedidoPix(sessao, corpo, res) {
  const modo = await pixLiberado(sessao);
  if (!modo) return res.status(403).json({ erro: "O pagamento por Pix ainda não está liberado." });
  const carteira = String(corpo.carteira || "").trim();
  if (!carteiraValida(carteira)) return res.status(400).json({ erro: "Confira a carteira: ela começa com 0x e tem 42 caracteres." });
  const slugs = [...new Set((Array.isArray(corpo.slugs) ? corpo.slugs : []).filter(slugValido))].slice(0, MAX_ITENS_PIX);
  if (!slugs.length) return res.status(400).json({ erro: "Escolha pelo menos um item." });

  const precos = await lerPrecos();
  if (!precos) return res.status(503).json({ erro: "Os preços estão sendo atualizados. Tente de novo em alguns minutos." });
  const nomes = corpo.nomes && typeof corpo.nomes === "object" ? corpo.nomes : {};
  const semPreco = slugs.filter(sl => !(precos.rs[sl] > 0));
  if (semPreco.length) return res.status(400).json({ erro: "Algum item escolhido está sem preço agora (ou é \"Consulte\"). Tire ele da seleção ou pergunte o preço no atendimento.", semPreco });
  const itens = slugs.map(sl => ({ slug: sl, nome: limpar(nomes[sl], 80) || sl, rs: precos.rs[sl] }));
  const total = Math.round(itens.reduce((t, i) => t + i.rs, 0) * 100) / 100;
  if (total > MAX_TOTAL_PIX) return res.status(400).json({ erro: `Por Pix, o limite é R$ ${MAX_TOTAL_PIX} por pedido. Divida em mais de um pedido ou fale com o atendimento.` });

  const liberado = await redis("SET", `pix:espera:${sessao.discordUserId}`, "1", "NX", "EX", 10);
  if (liberado !== "OK") return res.status(429).json({ erro: "Espere alguns segundos antes de gerar outro Pix." });

  // um Pix aberto por pessoa: o anterior é cancelado
  const anteriorId = await redis("GET", `pix:aberto:${sessao.discordUserId}`);
  const anterior = anteriorId && await lerPedido(anteriorId);
  if (anterior && anterior.situacao === "aguardando") {
    await cancelarPix(anterior.mpId);
    anterior.situacao = "cancelado"; await gravarPedido(anterior);
  }

  const id = "P" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  let cobranca;
  try {
    cobranca = await criarPix({ pedidoId: id, total, discordUserId: String(sessao.discordUserId), minutos: MINUTOS_PIX });
  } catch (e) {
    console.error("[pix] não criou o Pix:", e);
    return res.status(502).json({ erro: "Não consegui gerar o Pix agora. Tente de novo em instantes." });
  }
  const pedido = {
    id, teste: modo === "teste", discord: String(sessao.discordUserId), nick: limpar(sessao.habboName, 40),
    carteira, itens, total, criado: Date.now(), expira: Date.now() + MINUTOS_PIX * 60e3,
    mpId: cobranca.mpId, situacao: "aguardando", dolar: precos.dolar
  };
  await gravarPedido(pedido);
  await redis("SET", `pix:aberto:${sessao.discordUserId}`, id, "EX", (MINUTOS_PIX + 5) * 60);
  await redis("SET", `carteira:discord:${sessao.discordUserId}`, carteira);
  try {
    await redis("LPUSH", `pedidos:discord:${sessao.discordUserId}`, id);
    await redis("LPUSH", "pedidos:pix", id);
    await redis("LTRIM", "pedidos:pix", 0, 4999);
  } catch {}
  return res.status(200).json({
    ok: true, teste: pedido.teste,
    pedido: { id, total, itens, expira: pedido.expira },
    qr: cobranca.qr, qrImagem: cobranca.qrImagem
  });
}

async function statusPedidoPix(sessao, corpo, res, chaveSacola) {
  const p = await lerPedido(corpo.id);
  if (!p || p.discord !== String(sessao.discordUserId)) return res.status(404).json({ erro: "Pedido não encontrado." });
  if (p.situacao === "aguardando") {
    try {
      const s = await situacaoPix(p.mpId);
      if (s.situacao !== "aguardando") {
        p.situacao = s.situacao;
        if (s.situacao === "pago") p.pago = Date.now();
        await gravarPedido(p);
      }
    } catch (e) {
      console.error("[pix] não consultei o Mercado Pago:", e);
    }
  }
  if (p.situacao === "pago") {
    // avisa a equipe uma vez só, mesmo com várias abas perguntando ao mesmo tempo
    const primeiro = await redis("SET", `pix:avisado:${p.id}`, "1", "NX", "EX", DIAS_PEDIDO * 86400);
    if (primeiro === "OK") {
      await avisarPagamento(p);
      try { await redis("SREM", chaveSacola, ...p.itens.map(i => i.slug)); } catch {}
      try { await redis("DEL", `pix:aberto:${p.discord}`); } catch {}
    }
  }
  return res.status(200).json({ ok: true, situacao: p.situacao, id: p.id, total: p.total });
}

async function cancelarPedidoPix(sessao, corpo, res, chaveSacola) {
  const p = await lerPedido(corpo.id);
  if (!p || p.discord !== String(sessao.discordUserId)) return res.status(404).json({ erro: "Pedido não encontrado." });
  if (p.situacao === "aguardando") {
    await cancelarPix(p.mpId);
    // confere: se o pagamento entrou no último segundo, não marca como cancelado
    try {
      const s = await situacaoPix(p.mpId);
      if (s.situacao === "pago") return statusPedidoPix(sessao, corpo, res, chaveSacola);
    } catch {}
    p.situacao = "cancelado"; await gravarPedido(p);
  }
  return res.status(200).json({ ok: true, situacao: p.situacao });
}

export default async function handler(req, res) {
  const sessao = await exigirSessao(req, res);
  if (!sessao) return;
  const chave = `sacola:discord:${sessao.discordUserId}`;

  if (req.method === "GET") {
    const [itens, pix, carteira] = await Promise.all([
      lerSacola(chave),
      pixLiberado(sessao).catch(() => null),
      redis("GET", `carteira:discord:${sessao.discordUserId}`).catch(() => null)
    ]);
    return res.status(200).json({ itens, pix, carteira: carteira || "" });
  }
  if (req.method !== "POST") return res.status(405).json({ erro: "Método não permitido." });

  const corpo = req.body || {};

  if (corpo.acao === "pix") return criarPedidoPix(sessao, corpo, res);
  if (corpo.acao === "pix-status") return statusPedidoPix(sessao, corpo, res, chave);
  if (corpo.acao === "pix-cancelar") return cancelarPedidoPix(sessao, corpo, res, chave);

  if (corpo.acao === "remover") {
    const slugs = (Array.isArray(corpo.slugs) ? corpo.slugs : []).filter(slugValido).slice(0, MAX_ITENS);
    if (slugs.length) await redis("SREM", chave, ...slugs);
    return res.status(200).json({ itens: await lerSacola(chave) });
  }

  if (corpo.acao === "perguntar") {
    const itens = (Array.isArray(corpo.itens) ? corpo.itens : [])
      .filter(i => i && slugValido(i.slug))
      .slice(0, MAX_POR_PEDIDO)
      .map(i => ({
        slug: i.slug,
        nome: limpar(i.nome, 80) || i.slug,
        nomeIngles: limpar(i.nomeIngles, 80),
        tipo: ["roupa", "furni", "balao", "emblema", "efeito", "pet"].includes(i.tipo) ? i.tipo : "",
        link: `${SITE}/#item/${i.slug}`
      }));
    if (!itens.length) return res.status(400).json({ erro: "Escolha pelo menos um item." });

    const liberado = await redis("SET", `sacola:pedido:${sessao.discordUserId}`, "1", "NX", "EX", SEGUNDOS_ENTRE_PEDIDOS);
    if (liberado !== "OK") {
      return res.status(429).json({ erro: "Você acabou de fazer um pedido. Espere um minutinho antes de mandar outro." });
    }

    // registro para o painel de admin (pedidos de preço e itens mais pedidos)
    try {
      await redis("LPUSH", "pedidos:log", JSON.stringify({ t: Date.now(), id: String(sessao.discordUserId), nick: limpar(sessao.habboName, 40), itens: itens.map(i => i.slug) }));
      await redis("LTRIM", "pedidos:log", 0, 1999);
    } catch {}

    const doBot = await pedirTicketAoBot(sessao, itens);
    if (doBot) return res.status(200).json({ ok: true, modo: "bot", link: doBot.link || CANAL_TICKETS });

    await avisarEquipe(sessao, itens);
    return res.status(200).json({ ok: true, modo: "canal", link: CANAL_TICKETS });
  }

  // Põe ou tira um item
  const { slug } = corpo;
  if (!slugValido(slug)) return res.status(400).json({ erro: "Informe o item." });
  const jaTinha = await redis("SISMEMBER", chave, slug);
  if (jaTinha) await redis("SREM", chave, slug);
  else {
    const qtd = await redis("SCARD", chave);
    if (qtd >= MAX_ITENS) return res.status(400).json({ erro: `A sacola aceita até ${MAX_ITENS} itens.` });
    await redis("SADD", chave, slug);
  }
  return res.status(200).json({ naSacola: !jaTinha, itens: await lerSacola(chave) });
}
