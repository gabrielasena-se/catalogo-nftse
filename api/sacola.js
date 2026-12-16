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
//   POST /api/sacola { acao:"pix", slugs:[...], qtds:{ slug: n }, carteira:"0x...", nomes:{ slug: nome } }
//        QUANTIDADE: cada unidade sai pelo seu anúncio (1ª = menor preço, 2ª = o anúncio seguinte...),
//        com os preços que o robô guarda (até 6 por item). Sem preço para todas, recusa.
//        O PREÇO É CALCULADO AQUI (lib/precos.js), nunca vem do navegador. Só entram itens com
//        preço no site (nem "Consulte", nem sem preço). Cria o pedido (pedido:<id>) e o Pix.
//        -> { pedido:{ id, total, itens, expira }, qr, qrImagem, teste }
//   POST /api/sacola { acao:"pix-status", id }    -> { situacao: "aguardando"|"pago"|"expirado"|... }
//        Quando vira "pago": avisa a equipe no Discord (uma vez só) e tira os itens da sacola.
//        A entrega por enquanto é manual; o robô comprador vem depois.
//   POST /api/sacola { acao:"pix-cancelar", id }  -> a pessoa desistiu do Pix
//   POST /api/sacola { acao:"cartao", slugs, carteira, nomes }
//        CARTÃO DE CRÉDITO pela página do Mercado Pago (Checkout Pro). Preço = preço do Pix + 5%
//        (a taxa do cartão vai para o cliente), parcelas com juros pagos pelo cliente, até R$ 500.
//        -> { pedido, url }  (o site manda a pessoa para a url; ela volta em /?pedido=<id>#sacola
//        e o site pergunta "pix-status" com esse id, que serve para os dois jeitos de pagar)
//        CONFIRMAR A CARTEIRA: nas 3 primeiras compras e sempre que a carteira for diferente das que já
//        receberam uma compra paga, "pix" e "cartao" respondem 409 { confirmarCarteira:true } e só seguem com
//        carteiraConfirmada igual à carteira (a janela do site manda depois que a pessoa confere).
//   POST /api/sacola?webhook=mp   AVISO DO MERCADO PAGO (sem login). Configurado no painel do
//        Mercado Pago (app → Webhooks, evento "Order (Mercado Pago)"). Garante que o pagamento entra
//        mesmo se a pessoa pagar e fechar a aba. O aviso só serve de gatilho: o pedido é reconsultado
//        direto no Mercado Pago com o nosso token, então um aviso falso não libera nada.
//
// Variáveis de ambiente: UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN,
// DISCORD_GUILD_ID + TICKET_STAFF_ROLE_IDS + TICKET_CATEGORY_ID (ticket pelo bot) e
// DISCORD_WEBHOOK_PEDIDOS (plano B; sem ela, o aviso vai para DISCORD_WEBHOOK_URL).

import { abrirTicket } from "../lib/bot/ticket/abrir.js";
import { exigirSessao } from "./_sessao.js";
import { ehAdmin, temCargoTestador } from "./_admin.js";
import { lerPrecos } from "../lib/precos.js";
import { PIX_ATIVO, PIX_TESTE, criarPix, situacaoPix, cancelarPix, criarCheckoutCartao, assinaturaWebhookValida } from "../lib/pix.js";
import { dentroDoLimite } from "../lib/limite.js";
import { contaCubinhos } from "../lib/cubinhos.js";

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
const COMPRAS_COM_CONFIRMACAO = 3;  // nas primeiras compras, a pessoa confirma a carteira antes de pagar
const MAX_TOTAL_PIX = 3000;         // R$ por Pix
const MINUTOS_PIX = 30;             // validade do Pix (o mínimo do Mercado Pago)
const DIAS_PEDIDO = 400;            // quanto tempo o pedido fica guardado
const carteiraValida = c => typeof c === "string" && /^0x[0-9a-fA-F]{40}$/.test(c);
const reaisBR = v => "R$ " + v.toFixed(2).replace(".", ",");
const ACRESCIMO_CARTAO = 0.05;      // a taxa do cartão (4,98%) vai para o cliente
const MAX_TOTAL_CARTAO = 500;       // R$ por compra no cartão, no começo (risco de contestação)
const PARCELAS_CARTAO = 12;
const precoCartao = rs => Math.round(rs * (1 + ACRESCIMO_CARTAO) * 100) / 100;
const MAX_QTD = 6;                  // unidades do mesmo item num pedido (o robô guarda 6 anúncios)
const somar = l => Math.round(l.reduce((t, v) => t + v, 0) * 100) / 100;
// valor de um item do pedido (todas as unidades), no Pix ou no cartão
const valorItem = (i, cartao) => cartao ? somar((i.precos || [i.rs]).map(precoCartao)) : i.rs;

// Monta os itens do pedido com o preço de AGORA (nunca o que vem do navegador).
// Devolve { itens } ou { erro }.
function montarItens(corpo, precos) {
  const slugs = [...new Set((Array.isArray(corpo.slugs) ? corpo.slugs : []).filter(slugValido))].slice(0, MAX_ITENS_PIX);
  if (!slugs.length) return { erro: "Escolha pelo menos um item." };
  const nomes = corpo.nomes && typeof corpo.nomes === "object" ? corpo.nomes : {};
  const qtds = corpo.qtds && typeof corpo.qtds === "object" ? corpo.qtds : {};
  const semPreco = slugs.filter(sl => !(precos.rs[sl] > 0));
  if (semPreco.length) return { erro: "Algum item escolhido está sem preço agora (ou é \"Consulte\"). Tire ele da seleção ou compre pelo Discord.", semPreco };
  const itens = [];
  for (const sl of slugs) {
    const nome = limpar(nomes[sl], 80) || sl;
    const qtd = Math.max(1, Math.min(MAX_QTD, Math.floor(Number(qtds[sl]) || 1)));
    const unidades = [precos.rs[sl], ...((precos.proximos && precos.proximos[sl]) || [])];
    if (unidades.length < qtd) {
      return { erro: `Agora só há ${unidades.length} ${unidades.length === 1 ? "unidade" : "unidades"} de "${nome}" com preço à venda. Diminua a quantidade ou compre pelo Discord.` };
    }
    const lista = unidades.slice(0, qtd);
    itens.push({ slug: sl, nome, qtd, precos: lista, rs: somar(lista) });
  }
  return { itens };
}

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
async function pedirTicketAoBot(sessao, itens, comprar) {
  try {
    const dados = await abrirTicket({
      discordUserId: String(sessao.discordUserId),
      habboName: sessao.habboName || "",
      motivo: comprar ? "COMPRAR" : "PERGUNTAR_PRECO",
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
  const linhas = itens.map(i => `• ${semMarkdown(i.nome)}${i.nomeIngles ? ` (${semMarkdown(i.nomeIngles)})` : ""}${i.preco ? ` — ${i.preco}` : ""} — ${i.link}`);
  let content = `🛍 **${nick}** (<@${sessao.discordUserId}>) ${itens.some(i => i.preco !== undefined) ? "quer comprar pelo Discord" : "quer saber o preço de"} ${itens.length} ${itens.length === 1 ? "item" : "itens"}:\n` + linhas.join("\n");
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

// Quem pode ver o botão do Pix: no modo teste, só admin e cargo Testador; em produção, todo mundo logado
async function pixLiberado(sessao) {
  if (!PIX_ATIVO()) return null;
  if (!PIX_TESTE()) return "producao";
  return ((await ehAdmin(sessao)) || (await temCargoTestador(sessao && sessao.discordUserId))) ? "teste" : null;
}

async function lerPedido(id) {
  if (typeof id !== "string" || !/^P[0-9a-z]{6,30}$/.test(id)) return null;
  try { return JSON.parse((await redis("GET", "pedido:" + id)) || "null"); } catch { return null; }
}
const gravarPedido = p => redis("SET", "pedido:" + p.id, JSON.stringify(p), "EX", DIAS_PEDIDO * 86400);

async function avisarPagamento(p) {
  if (!WEBHOOK_PEDIDOS) return;
  const nick = semMarkdown(limpar(p.nick, 40) || "Alguém");
const cartao = p.metodo === "cartao";
  const linhas = p.itens.map(i => `• ${(i.qtd || 1) > 1 ? `**${i.qtd}×** ` : ""}${semMarkdown(i.nome)} — ${reaisBR(valorItem(i, cartao))}${(i.qtd || 1) > 1 ? ` (${(i.precos || []).map(v => reaisBR(cartao ? precoCartao(v) : v)).join(" + ")})` : ""} — ${SITE}/#item/${i.slug}`);
  let content = (p.teste ? "🧪 **TESTE** (pagamento de mentira, não entregar) — " : "") +
    (cartao
      ? `💳 **Cartão aprovado!** Pedido \`${p.id}\` de **${nick}** (<@${p.discord}>)\n⚠️ Cartão: confira a pessoa antes de entregar (risco de contestação).\n`
      : `💸 **Pix pago!** Pedido \`${p.id}\` de **${nick}** (<@${p.discord}>)\n`) +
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

// Venda paga no site entra sozinha no Finanças, já ligada à conta do Discord de quem comprou
// (os Cubos saem dali: cada R$ 1 = 1 Cubo, veja lib/cubinhos.js). HSETNX: grava uma vez só.
async function lancarVendaNoFinancas(p) {
  const cartao = p.metodo === "cartao";
  const data = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);   // dia no horário de Brasília
  const itens = p.itens.map(i => ((i.qtd || 1) > 1 ? i.qtd + "× " : "") + i.nome).join(", ");
  const registro = {
    id: ("site" + p.id.slice(1)).toLowerCase().slice(0, 20), tipo: "venda", data,
    descricao: ((p.teste ? "🧪 TESTE — " : "") + `Site (${cartao ? "cartão" : "Pix"}) pedido ${p.id}: ${itens}`).slice(0, 300),
    comprador: String(p.nick || "").slice(0, 80), discordId: String(p.discord), pedido: p.id,
    valor: p.total, recebido: 0, custo: 0, eth: 0, criadoEm: Date.now()
  };
  await redis("HSETNX", "financas:registros", registro.id, JSON.stringify(registro));
}

// Ticket com a pessoa: "recebemos o seu pedido" e, logo depois, quantos Cubos ela ganhou
async function ticketDoPedidoPago(p, cubos, saldo) {
  const cartao = p.metodo === "cartao";
  const itens = p.itens.map(i => ({
    slug: i.slug, nome: ((i.qtd || 1) > 1 ? i.qtd + "× " : "") + i.nome,
    preco: reaisBR(valorItem(i, cartao)), link: `${SITE}/#item/${i.slug}`
  }));
  try {
    const dados = await abrirTicket({
      discordUserId: p.discord, habboName: p.nick || "", motivo: "PAGO", itens,
      pago: { id: p.id, total: reaisBR(p.total), metodo: cartao ? "cartão" : "Pix", carteira: p.carteira, teste: !!p.teste, cubos, saldo }
    });
    return dados && dados.ok ? dados.link || "" : "";
  } catch (e) {
    console.error("[pagamento] não abri o ticket do pedido pago:", e);
    return "";
  }
}

// Item enviado para a carteira errada não volta. Nas primeiras compras, e sempre que a carteira for nova,
// a pessoa precisa confirmar o endereço antes de pagar. Na dúvida (banco fora do ar), pede a confirmação.
async function faltaConfirmarCarteira(sessao, carteira, corpo) {
  const alvo = carteira.toLowerCase();
  if (typeof corpo.carteiraConfirmada === "string" && corpo.carteiraConfirmada.trim().toLowerCase() === alvo) return null;
  let pagos = [];
  try {
    const ids = (await redis("LRANGE", `pedidos:discord:${sessao.discordUserId}`, 0, 49) || []).filter(id => /^P[0-9a-z]{6,30}$/.test(id));
    const lidos = ids.length ? await redis("MGET", ...ids.map(id => "pedido:" + id)) : [];
    pagos = (lidos || []).map(t => { try { return JSON.parse(t || "null"); } catch { return null; } })
      .filter(p => p && p.situacao === "pago" && (!p.teste || PIX_TESTE()));
  } catch (e) { console.error("[sacola] não li as compras anteriores:", e); }
  const conhecida = pagos.some(p => String(p.carteira || "").toLowerCase() === alvo);
  if (conhecida && pagos.length >= COMPRAS_COM_CONFIRMACAO) return null;
  return { erro: "Confirme a carteira antes de pagar.", confirmarCarteira: true, carteiraNova: pagos.length > 0 && !conhecida };
}

async function criarPedidoPix(sessao, corpo, res) {
  const modo = await pixLiberado(sessao);
  if (!modo) return res.status(403).json({ erro: "O pagamento por Pix ainda não está liberado." });
  const carteira = String(corpo.carteira || "").trim();
  if (!carteiraValida(carteira)) return res.status(400).json({ erro: "Confira a carteira: ela começa com 0x e tem 42 caracteres." });
  const falta = await faltaConfirmarCarteira(sessao, carteira, corpo);
  if (falta) return res.status(409).json(falta);
  const precos = await lerPrecos();
  if (!precos) return res.status(503).json({ erro: "Os preços estão sendo atualizados. Tente de novo em alguns minutos." });
  const montado = montarItens(corpo, precos);
  if (montado.erro) return res.status(400).json({ erro: montado.erro, semPreco: montado.semPreco });
  const itens = montado.itens;
  const total = somar(itens.map(i => valorItem(i, false)));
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
    // guarda o último erro para conferir sem depender dos registros da Vercel
    try { await redis("SET", "pix:ultimo-erro", JSON.stringify({ quando: Date.now(), onde: "pix", msg: String(e && e.message || e), resposta: e && e.resposta || "" }), "EX", 7 * 86400); } catch {}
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

async function criarPedidoCartao(sessao, corpo, res) {
  const modo = await pixLiberado(sessao);
  if (!modo) return res.status(403).json({ erro: "O pagamento com cartão ainda não está liberado." });
  const carteira = String(corpo.carteira || "").trim();
  if (!carteiraValida(carteira)) return res.status(400).json({ erro: "Confira a carteira: ela começa com 0x e tem 42 caracteres." });
  const falta = await faltaConfirmarCarteira(sessao, carteira, corpo);
  if (falta) return res.status(409).json(falta);
  const precos = await lerPrecos();
  if (!precos) return res.status(503).json({ erro: "Os preços estão sendo atualizados. Tente de novo em alguns minutos." });
  const montado = montarItens(corpo, precos);
  if (montado.erro) return res.status(400).json({ erro: montado.erro, semPreco: montado.semPreco });
  const itens = montado.itens;
  const total = somar(itens.map(i => valorItem(i, true)));
  if (total > MAX_TOTAL_CARTAO) return res.status(400).json({ erro: `No cartão, o limite é R$ ${MAX_TOTAL_CARTAO} por compra. Tire alguns itens, divida em mais de uma compra ou pague com Pix.` });

  const liberado = await redis("SET", `pix:espera:${sessao.discordUserId}`, "1", "NX", "EX", 10);
  if (liberado !== "OK") return res.status(429).json({ erro: "Espere alguns segundos antes de tentar de novo." });

  const anteriorId = await redis("GET", `pix:aberto:${sessao.discordUserId}`);
  const anterior = anteriorId && await lerPedido(anteriorId);
  if (anterior && anterior.situacao === "aguardando") {
    await cancelarPix(anterior.mpId);
    anterior.situacao = "cancelado"; await gravarPedido(anterior);
  }

  const id = "P" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  let checkout;
  try {
    checkout = await criarCheckoutCartao({
      pedidoId: id, total, parcelas: PARCELAS_CARTAO,
      itens: itens.map(i => ({ slug: i.slug, nome: i.qtd > 1 ? `${i.nome} (${i.qtd} unidades)` : i.nome, valor: valorItem(i, true) })),
      voltarPara: `${SITE}/?pedido=${id}#sacola`
    });
  } catch (e) {
    console.error("[cartao] não criou o checkout:", e);
    // guarda o último erro para conferir sem depender dos registros da Vercel
    try { await redis("SET", "pix:ultimo-erro", JSON.stringify({ quando: Date.now(), onde: "cartao", msg: String(e && e.message || e), resposta: e && e.resposta || "" }), "EX", 7 * 86400); } catch {}
    return res.status(502).json({ erro: "Não consegui abrir o pagamento com cartão agora. Tente de novo em instantes ou pague com Pix." });
  }
  if (!checkout.url) return res.status(502).json({ erro: "O Mercado Pago não devolveu a página de pagamento. Tente de novo em instantes." });
  const pedido = {
    id, metodo: "cartao", teste: modo === "teste", discord: String(sessao.discordUserId), nick: limpar(sessao.habboName, 40),
    carteira, itens, total, criado: Date.now(), expira: Date.now() + 2 * 3600e3,
    mpId: checkout.mpId, situacao: "aguardando", dolar: precos.dolar
  };
  await gravarPedido(pedido);
  await redis("SET", `pix:aberto:${sessao.discordUserId}`, id, "EX", 2 * 3600 + 300);
  await redis("SET", `carteira:discord:${sessao.discordUserId}`, carteira);
  try {
    await redis("LPUSH", `pedidos:discord:${sessao.discordUserId}`, id);
    await redis("LPUSH", "pedidos:pix", id);
    await redis("LTRIM", "pedidos:pix", 0, 4999);
  } catch {}
  return res.status(200).json({ ok: true, teste: pedido.teste, pedido: { id, total }, url: checkout.url });
}

// Consulta o Mercado Pago e, se o pedido foi pago, faz tudo uma vez só: aviso no Discord, tira da sacola,
// lança no Finanças, Cubos e ticket. Usado pela janela do site (pix-status) e pelo aviso do Mercado Pago.
async function atualizarPedido(p) {
  const chaveSacola = `sacola:discord:${p.discord}`;
  if (p.situacao === "aguardando") {
    try {
      const s = await situacaoPix(p.mpId);
      if (s.situacao === "pago" && s.valorPago && s.valorPago + 0.01 < p.total) {
        // pago a menos do que o pedido: não libera, avisa nos registros
        console.error("[pagamento] valor pago menor que o pedido", p.id, s.valorPago, p.total);
        p.situacao = "conferir"; await gravarPedido(p);
      } else if (s.situacao !== "aguardando") {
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
      p.cubos = Math.max(0, Math.floor(p.total));
      try { await lancarVendaNoFinancas(p); } catch (e) { console.error("[pagamento] não lancei no Finanças:", e); }
      let saldo = null;
      try { saldo = (await contaCubinhos(p.discord)).saldo; } catch {}
      p.saldoCubos = saldo;
      p.ticket = await ticketDoPedidoPago(p, p.cubos, saldo);
      await gravarPedido(p);
    } else if (p.cubos == null) {
      // outro pedido de consulta (a janela do site ou o aviso do Mercado Pago) está terminando de registrar
      // o pagamento agora: espera um pouco para devolver já com os Cubos e o ticket
      for (let i = 0; i < 8; i++) {
        await new Promise(r => setTimeout(r, 1000));
        const novo = await lerPedido(p.id);
        if (novo && novo.cubos != null) return novo;
      }
    }
  }
  return p;
}

async function statusPedidoPix(sessao, corpo, res) {
  const lido = await lerPedido(corpo.id);
  if (!lido || lido.discord !== String(sessao.discordUserId)) return res.status(404).json({ erro: "Pedido não encontrado." });
  const p = await atualizarPedido(lido);
  return res.status(200).json({ ok: true, situacao: p.situacao, id: p.id, total: p.total, metodo: p.metodo || "pix", itens: p.itens.length, carteira: p.carteira,
    cubos: p.cubos ?? null, saldoCubos: p.saldoCubos ?? null, ticket: p.ticket || "" });
}

async function cancelarPedidoPix(sessao, corpo, res, chaveSacola) {
  const p = await lerPedido(corpo.id);
  if (!p || p.discord !== String(sessao.discordUserId)) return res.status(404).json({ erro: "Pedido não encontrado." });
  if (p.situacao === "aguardando") {
    await cancelarPix(p.mpId);
    // confere: se o pagamento entrou no último segundo, não marca como cancelado
    try {
      const s = await situacaoPix(p.mpId);
      if (s.situacao === "pago") return statusPedidoPix(sessao, corpo, res);
    } catch {}
    p.situacao = "cancelado"; await gravarPedido(p);
  }
  return res.status(200).json({ ok: true, situacao: p.situacao });
}

// PASSE DO ROBÔ DE CONFERÊNCIA (scripts/pix-conferir.mjs): ele não tem a assinatura do Mercado Pago.
// Antes de chamar, grava no Redis um passe sorteado (mp:passe:<64 hex> = id do pedido, 60 s) e manda no
// cabeçalho x-passe-conferencia. Só quem já tem acesso ao Redis consegue criar um. Aqui o passe é
// lido e apagado de uma vez (GETDEL): serve uma vez só, e só para aquele pedido.
async function passeDoRobo(req, mpId) {
  const passe = String((req.headers || {})["x-passe-conferencia"] || "");
  if (!/^[0-9a-f]{64}$/.test(passe) || !mpId) return false;
  if (!(await dentroDoLimite(req, "passe-mp", { max: 60, segundos: 60 }))) return false;
  try { return (await redis("GETDEL", "mp:passe:" + passe)) === mpId; } catch { return false; }
}

// Aviso do Mercado Pago: responde 200 sempre (senão ele repete a cada 15 min) e reconsulta o pedido lá.
async function avisoMercadoPago(req, res) {
  // Rota aberta: sem a assinatura certa, ninguém consegue fazer o site consultar o Mercado Pago
  // em nome dele (cada aviso falso custaria uma chamada à API e ao Redis).
  const q = req.query || {}, b = (req.body && typeof req.body === "object") ? req.body : {};
  const mpId = String((b.data && b.data.id) || q["data.id"] || q.id || "").trim();
  const assinatura = assinaturaWebhookValida(req);
  if (assinatura === false && !(await passeDoRobo(req, mpId))) { console.error("[webhook mp] assinatura inválida"); return res.status(401).json({ ok: false }); }
  if (assinatura === null) {
    console.warn("[webhook mp] MP_WEBHOOK_SECRET não configurada: aviso aceito sem conferir a assinatura");
    if (!(await dentroDoLimite(req, "webhook-mp", { max: 60, segundos: 60 }))) return res.status(429).json({ ok: false });
  }
  const tipo = String(b.type || q.type || q.topic || "");
  if (!PIX_ATIVO() || !/^ORD[0-9A-Za-z]{6,60}$/.test(mpId) || (tipo && tipo !== "order")) return res.status(200).json({ ok: true, ignorado: true });
  // no máximo uma consulta por pedido a cada 5 s (o Mercado Pago às vezes manda o mesmo aviso repetido)
  if ((await redis("SET", `mp:aviso:${mpId}`, "1", "NX", "EX", 5).catch(() => "OK")) !== "OK") return res.status(200).json({ ok: true });
  try {
    const s = await situacaoPix(mpId);
    const p = await lerPedido(s.pedidoId);
    if (!p || p.mpId !== s.mpId) { console.error("[webhook mp] pedido não encontrado para", mpId, s.pedidoId); return res.status(200).json({ ok: true }); }
    const antes = p.situacao, depois = (await atualizarPedido(p)).situacao;
    console.log("[webhook mp]", p.id, mpId, antes, "→", depois);
  } catch (e) {
    console.error("[webhook mp] falhou:", mpId, e);
  }
  return res.status(200).json({ ok: true });
}

export default async function handler(req, res) {
  if (req.method === "POST" && req.query && req.query.webhook === "mp") return avisoMercadoPago(req, res);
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
  if (corpo.acao === "cartao") return criarPedidoCartao(sessao, corpo, res);
  if (corpo.acao === "pix-status") return statusPedidoPix(sessao, corpo, res);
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
    const comprar = corpo.modo === "comprar";
    if (comprar) {
      // "Comprar pelo Discord": leva o preço do site de agora para a equipe ver no ticket
      const precos = await lerPrecos().catch(() => null);
      const qtds = corpo.qtds && typeof corpo.qtds === "object" ? corpo.qtds : {};
      for (const i of itens) {
        const v = precos && precos.rs[i.slug];
        const qtd = Math.max(1, Math.min(MAX_QTD, Math.floor(Number(qtds[i.slug]) || 1)));
        if (qtd > 1) i.nome = `${qtd}× ${i.nome}`;
        const unidades = v > 0 ? [v, ...((precos.proximos && precos.proximos[i.slug]) || [])].slice(0, qtd) : [];
        i.preco = v > 0 ? reaisBR(somar(unidades)) + (unidades.length < qtd ? ` (só ${unidades.length} com preço)` : "")
          : (precos && precos.consulte.includes(i.slug) ? "Consulte" : "");
      }
    }

    const liberado = await redis("SET", `sacola:pedido:${sessao.discordUserId}`, "1", "NX", "EX", SEGUNDOS_ENTRE_PEDIDOS);
    if (liberado !== "OK") {
      return res.status(429).json({ erro: "Você acabou de fazer um pedido. Espere um minutinho antes de mandar outro." });
    }

    // registro para o painel de admin (pedidos de preço e itens mais pedidos)
    try {
      await redis("LPUSH", "pedidos:log", JSON.stringify({ t: Date.now(), id: String(sessao.discordUserId), nick: limpar(sessao.habboName, 40), itens: itens.map(i => i.slug) }));
      await redis("LTRIM", "pedidos:log", 0, 1999);
    } catch {}

    const doBot = await pedirTicketAoBot(sessao, itens, comprar);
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
