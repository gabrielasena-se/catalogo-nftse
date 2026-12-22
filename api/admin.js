// PÁGINA DE ADMINISTRAÇÃO
//
//   GET  /api/admin                            -> { admin: true|false }  (para mostrar o link "Admin")
//   POST /api/admin { acao:"painel", dias }    -> números do painel (só admin)
//   POST /api/admin { acao:"financas" }                  -> { registros }  controle financeiro (só admin)
//   POST /api/admin { acao:"financas-salvar", registro } -> grava (novo ou editado)
//   POST /api/admin { acao:"financas-apagar", id }       -> apaga um registro
//   POST /api/admin { acao:"estoque" }                   -> { registros, precos }  NFTs em estoque (só admin)
//   POST /api/admin { acao:"estoque-salvar", registro }  -> grava (novo ou editado)
//   POST /api/admin { acao:"estoque-apagar", id }        -> apaga um registro
//   POST /api/admin { acao:"manutencao", ligar }         -> tranca (true) ou abre (false) o site (veja api/app.js)
//   POST /api/admin { acao:"sala-salvar", sala, imagens } -> grava o quarto da página inicial (aba 🏠 Quarto)
//   POST /api/admin { acao:"sala-padrao" }               -> apaga o quarto salvo (volta ao padrão do catálogo)
//   POST /api/admin { acao:"depoimentos" }               -> { depoimentos } da página inicial (aba 💬 Depoimentos)
//   POST /api/admin { acao:"vitrine-salvar", slugs:[a,b,c] } -> os 3 itens de "Toda a coleção" na página inicial ("" = automático)
//   POST /api/admin { acao:"destaques-salvar", slugs:[8] } -> os 8 "Destaques da loja" da página inicial ("" = automático)
//   POST /api/admin { acao:"depoimento-salvar", depoimento } -> grava (novo ou editado)
//   POST /api/admin { acao:"depoimento-apagar", id }     -> apaga
//   POST /api/admin { acao:"depoimento-aprovar" | "depoimento-recusar", de, id } -> avaliação enviada por uma pessoa (lib/avaliacoes.js)
//   POST /api/admin { acao:"depoimentos-ordem", ids }    -> nova ordem (a página mostra nessa ordem)
//   POST /api/admin { acao:"cubinhos" }                  -> compradores do Finanças com vínculo, saldo e nível (veja lib/cubinhos.js)
//   POST /api/admin { acao:"cubinhos-vincular", nome, id, nick } -> liga (ou desliga, id vazio) um comprador a uma conta do Discord
//   POST /api/admin { acao:"cubinhos-carteira", id, carteira } -> liga (ou tira, vazio) a carteira 0x… da conta (Meu perfil / ranking)
//   POST /api/admin { acao:"cubinhos-bonus", id, cubinhos, dourados, motivo } -> dá (ou tira, negativo) Cubos para uma conta
//   POST /api/admin { acao:"cubinhos-bonus-apagar", id, mov } -> desfaz um bônus
//   POST /api/admin { acao:"recompensas…" } -> loja, códigos e sorteios das Recompensas (lib/recompensas.js)
//
// Admin = cargo "Administrador" no Discord (veja _admin.js).
// Os números saem do que o site já guarda no Redis: acessos:log (páginas abertas),
// contagens (favoritos), sacola:discord:* (sacolas) e pedidos:log (pedidos de preço).

import { redis } from "../lib/redis.js";
import { exigirSessao } from "./_sessao.js";
import { exigirAdmin, temCargoAdmin } from "./_admin.js";
import { lerFunil } from "../lib/funil.js";
import { adminRecompensas } from "../lib/recompensas.js";
import { avaliacoesEsperando, tirarDaEspera } from "../lib/avaliacoes.js";
import { carteiraValida, lerCarteira, salvarCarteira } from "../lib/colecao.js";
import { CHAVE_VINCULOS, chaveMov, contaCubinhos, idDiscordValido, lerVendas, lerVinculos, normalizarNome, NIVEIS } from "../lib/cubinhos.js";

const MINUTOS_ENTRE_VISITAS = 30;      // mais que isso sem abrir página = visita nova
const FUSO_MS = -3 * 3600e3;           // horário de Brasília

const lerLista = async (chave, fim) =>
  ((await redis("LRANGE", chave, 0, fim)) || [])
    .map(b => { try { return JSON.parse(b); } catch { return null; } })
    .filter(Boolean);

const diaBR = t => new Date(t + FUSO_MS).toISOString().slice(0, 10);
const horaBR = t => new Date(t + FUSO_MS).getUTCHours();
const topo = (contagem, n = 15) => Object.entries(contagem).sort((a, b) => b[1] - a[1]).slice(0, n).map(([slug, qtd]) => ({ slug, qtd }));

async function contarSacolas() {
  const porItem = {};
  let pessoas = 0, cursor = "0", voltas = 0;
  do {
    const [prox, chaves] = await redis("SCAN", cursor, "MATCH", "sacola:discord:*", "COUNT", 200);
    cursor = prox;
    for (const chave of chaves || []) {
      const itens = (await redis("SMEMBERS", chave)) || [];
      if (itens.length) pessoas++;
      itens.forEach(s => { porItem[s] = (porItem[s] || 0) + 1; });
    }
  } while (cursor !== "0" && ++voltas < 50);
  return { pessoas, itens: topo(porItem) };
}

async function painel(dias) {
  const agora = Date.now(), desde = agora - dias * 864e5;
  const acessos = (await lerLista("acessos:log", 4999)).filter(a => a.t >= desde).sort((a, b) => a.t - b.t);

  // agrupa em visitas: páginas seguidas da mesma pessoa com menos de 30 min entre elas
  const abertas = {}, visitas = [];
  for (const a of acessos) {
    const v = abertas[a.id];
    if (v && a.t - v.fim <= MINUTOS_ENTRE_VISITAS * 60e3) { v.fim = a.t; v.paginas++; }
    else { const nova = { id: a.id, inicio: a.t, fim: a.t, paginas: 1 }; abertas[a.id] = nova; visitas.push(nova); }
  }

  const porDia = {};
  for (let t = desde; t <= agora; t += 864e5) porDia[diaBR(t)] = { visitas: 0, pessoas: new Set() };
  visitas.forEach(v => { const d = porDia[diaBR(v.inicio)]; if (d) { d.visitas++; d.pessoas.add(v.id); } });

  const porHora = Array(24).fill(0);
  visitas.forEach(v => { porHora[horaBR(v.inicio)]++; });

  const vistos = {};
  acessos.forEach(a => { if (String(a.pagina).startsWith("item/")) { const s = a.pagina.slice(5); vistos[s] = (vistos[s] || 0) + 1; } });

  const duracoes = visitas.map(v => v.fim - v.inicio);
  const umaPagina = visitas.filter(v => v.paginas === 1).length;

  // favoritos (contagem geral, não só do período)
  const brutoFav = (await redis("HGETALL", "contagens")) || [];
  const favoritos = {};
  for (let i = 0; i < brutoFav.length; i += 2) { const n = parseInt(brutoFav[i + 1], 10) || 0; if (n > 0) favoritos[brutoFav[i]] = n; }

  const pedidos = (await lerLista("pedidos:log", 1999)).filter(p => p.t >= desde);
  const pedidosPorItem = {};
  pedidos.forEach(p => (p.itens || []).forEach(s => { pedidosPorItem[s] = (pedidosPorItem[s] || 0) + 1; }));

  return {
    dias,
    visitas: visitas.length,
    pessoas: new Set(visitas.map(v => v.id)).size,
    paginas: acessos.length,
    duracaoMediaMin: duracoes.length ? Math.round(duracoes.reduce((s, d) => s + d, 0) / duracoes.length / 6e3) / 10 : 0,
    visitasDeUmaPagina: umaPagina,
    paginasPorVisita: visitas.length ? Math.round(acessos.length / visitas.length * 10) / 10 : 0,
    porDia: Object.entries(porDia).map(([dia, d]) => ({ dia, visitas: d.visitas, pessoas: d.pessoas.size })),
    porHora,
    maisVistos: topo(vistos),
    maisFavoritados: topo(favoritos),
    sacolas: await contarSacolas(),
    pedidos: { total: pedidos.length, pessoas: new Set(pedidos.map(p => p.id)).size, itens: topo(pedidosPorItem, 10) },
    visuaisPublicos: (await redis("HLEN", "visuais:publicos")) || 0,
    funil: await lerFunil(dias).catch(() => null)
  };
}

// ----- Controle financeiro: compras de ETH, outras despesas e vendas (valores em R$) -----
const CHAVE_FINANCAS = "financas:registros";   // hash id -> JSON
const TIPOS_FINANCAS = ["compra-eth", "despesa", "venda"];
const valor = v => { const n = Number(v); return isFinite(n) && n >= 0 && n < 1e9 ? Math.round(n * 1e6) / 1e6 : 0; };
const texto = (v, max) => String(v || "").trim().slice(0, max);

async function listarFinancas() {
  const bruto = (await redis("HGETALL", CHAVE_FINANCAS)) || [];
  const registros = [];
  for (let i = 1; i < bruto.length; i += 2) { try { registros.push(JSON.parse(bruto[i])); } catch {} }
  return registros.sort((a, b) => (b.data || "").localeCompare(a.data || "") || (b.criadoEm || 0) - (a.criadoEm || 0));
}

function limparRegistro(r) {
  if (!r || !TIPOS_FINANCAS.includes(r.tipo)) return null;
  const data = /^\d{4}-\d{2}-\d{2}$/.test(r.data) ? r.data : null;
  if (!data) return null;
  const id = /^[a-z0-9]{6,20}$/.test(r.id || "") ? r.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  return {
    id, tipo: r.tipo, data,
    descricao: texto(r.descricao, 300),
    comprador: texto(r.comprador, 80),   // venda: nome de quem comprou (opcional)
    ...(/^\d{5,25}$/.test(String(r.discordId || "")) ? { discordId: String(r.discordId) } : {}),   // venda paga no site: conta do Discord
    ...(/^P[0-9a-z]{6,30}$/.test(String(r.pedido || "")) ? { pedido: String(r.pedido) } : {}),      // venda paga no site: número do pedido
    valor: valor(r.valor),          // compra-eth: quanto pagou | despesa: valor | venda: quanto cobrou
    recebido: valor(r.recebido),    // compra-eth: quanto entrou (em R$)
    custo: valor(r.custo),          // venda: quanto custaram os NFTs (em R$)
    eth: valor(r.eth),              // compra-eth: ETH recebido (opcional)
    criadoEm: Number(r.criadoEm) || Date.now()
  };
}

// ----- Cubos: compradores do Finanças, vínculo com o Discord, saldo e bônus -----
async function painelCubinhos() {
  const [vendas, vinculos, acessos] = await Promise.all([lerVendas(), lerVinculos(), lerLista("acessos:log", 4999)]);
  // compradores = nomes escritos nas vendas do Finanças (mesmo nome = mesma pessoa, sem diferença de maiúsculas)
  const porNome = {};
  for (const v of vendas) {
    // venda paga no site já vem ligada à conta do Discord: fica numa linha própria, já vinculada
    const n = v.discordId ? "discord:" + v.discordId : normalizarNome(v.comprador); if (!n) continue;
    const c = porNome[n] || (porNome[n] = { nome: String(v.comprador || "").trim() || "Compra no site", chave: n, total: 0, vendas: 0 });
    c.total = Math.round((c.total + (Number(v.valor) || 0)) * 100) / 100; c.vendas++;
  }
  // vínculos feitos para nomes que (ainda) não têm venda também aparecem, para dar para desfazer
  for (const [n, v] of Object.entries(vinculos)) if (!porNome[n]) porNome[n] = { nome: n, chave: n, total: 0, vendas: 0, vinculo: v };
  const contas = {};
  for (const c of Object.values(porNome)) {
    c.vinculo = vinculos[c.chave] || (c.chave.startsWith("discord:") ? { id: c.chave.slice(8), nick: c.nome, site: true } : null);
    if (c.vinculo && !contas[c.vinculo.id]) contas[c.vinculo.id] = await contaCubinhos(c.vinculo.id, vendas, vinculos);
    if (c.vinculo) { const k = contas[c.vinculo.id]; c.conta = { saldo: k.saldo, dourados: k.dourados, totalGasto: k.totalGasto, nivel: k.nivel.nome, bonus: k.extrato.filter(x => x.tipo !== "compra" && x.tipo !== "expirado") };
      // carteira ligada ao perfil (para o ranking de colecionadores); só o admin vê
      const cart = await redis("GET", "carteira:discord:" + c.vinculo.id);
      c.conta.carteira = carteiraValida(cart) ? cart : "";
      const xp = await redis("ZSCORE", "colecionadores:xp", String(c.vinculo.id));
      c.conta.xp = xp == null ? null : Number(xp); }
  }
  // pessoas que já entraram no site (para escolher a conta sem precisar do ID): a mais recente primeiro
  const conhecidos = [], vistos = new Set();
  for (const a of acessos) { if (a && a.id && !vistos.has(a.id)) { vistos.add(a.id); conhecidos.push({ id: String(a.id), nick: a.nick || "" }); } }
  return { compradores: Object.values(porNome).sort((a, b) => b.total - a.total), conhecidos, niveis: NIVEIS };
}

// ----- Estoque: NFTs que a NFT-SE já tem (valores em R$ e US$) -----
// Os preços de hoje vêm de catalogo:precos ({ data, usd: { slug: US$ } }), gravado a cada atualização
// do catálogo com os preços da TokenTrove.
const CHAVE_ESTOQUE = "estoque:registros";   // hash id -> JSON

async function listarEstoque() {
  const bruto = (await redis("HGETALL", CHAVE_ESTOQUE)) || [];
  const registros = [];
  for (let i = 1; i < bruto.length; i += 2) { try { registros.push(JSON.parse(bruto[i])); } catch {} }
  registros.sort((a, b) => (b.data || "").localeCompare(a.data || "") || (b.criadoEm || 0) - (a.criadoEm || 0));
  let precos = { data: null, usd: {} };
  try { precos = JSON.parse((await redis("GET", "catalogo:precos")) || "null") || precos; } catch {}
  return { registros, precos };
}

function limparEstoque(r) {
  if (!r) return null;
  const nome = texto(r.nome, 120);
  if (!nome) return null;
  const data = /^\d{4}-\d{2}-\d{2}$/.test(r.data || "") ? r.data : "";
  const id = /^[a-z0-9]{6,20}$/.test(r.id || "") ? r.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const qtd = Math.max(1, Math.min(9999, Math.round(Number(r.qtd) || 1)));
  return {
    id, nome, data, qtd,
    conta: texto(r.conta, 40),         // avatar/carteira onde o NFT está
    slug: /^[a-z0-9-]{1,80}$/.test(r.slug || "") ? r.slug : "",
    pago: valor(r.pago),               // quanto pagou no total (R$)
    cambios: Math.max(0, Math.min(1e7, Math.round(Number(r.cambios) || 0))),   // ou: quantos câmbios pagou (moeda do jogo)
    comprado: valor(r.comprado),       // por quanto comprou no total (US$, preço da TokenTrove)
    atualManual: valor(r.atualManual), // valor de hoje por unidade (US$), quando não há preço automático
    obs: texto(r.obs, 300),
    vendido: !!r.vendido,              // vendido: sai das contas do estoque, mas o registro fica
    venda: r.vendido ? valor(r.venda) : 0,   // quanto recebeu na venda (R$)
    dataVenda: r.vendido && /^\d{4}-\d{2}-\d{2}$/.test(r.dataVenda || "") ? r.dataVenda : "",
    // venda registrada no Finanças com "Item do estoque": a venda que deu baixa e, se a unidade
    // saiu de um registro com várias, o registro de onde ela saiu (para desfazer ao apagar a venda)
    ...(r.vendido && /^[a-z0-9]{6,20}$/.test(r.financa || "") ? { financa: r.financa } : {}),
    ...(/^[a-z0-9]{6,20}$/.test(r.origem || "") ? { origem: r.origem } : {}),
    criadoEm: Number(r.criadoEm) || Date.now()
  };
}

// Venda do Finanças ligada a um item do estoque: dá baixa em 1 unidade.
// Registro com 1 unidade: vira vendido. Com várias: separa 1 unidade (com o custo dela) num registro
// vendido e tira essa unidade (e o custo dela) do registro original.
const ID_REG = /^[a-z0-9]{6,20}$/;
const lerJSON = async (chave, id) => { try { return JSON.parse((await redis("HGET", chave, id)) || "null"); } catch { return null; } };
const dois = n => Math.round(n * 100) / 100;
async function baixarEstoque(estoqueId, venda) {
  if (!ID_REG.test(String(estoqueId || ""))) return { erro: "Item do estoque inválido." };
  const rec = await lerJSON(CHAVE_ESTOQUE, estoqueId);
  if (!rec || rec.vendido) return { erro: "Esse item não está mais à venda no estoque. Atualize a página." };
  const marcar = r => Object.assign(r, { vendido: true, venda: venda.valor, dataVenda: venda.data, financa: venda.id });
  const qtd = Math.max(1, Number(rec.qtd) || 1);
  if (qtd <= 1) {
    await redis("HSET", CHAVE_ESTOQUE, rec.id, JSON.stringify(marcar(rec)));
    return { id: rec.id };
  }
  const un = { pago: dois((rec.pago || 0) / qtd), cambios: Math.round((rec.cambios || 0) / qtd), comprado: Math.round((rec.comprado || 0) / qtd * 1e6) / 1e6 };
  const novo = marcar({ ...rec, ...un, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), qtd: 1, origem: rec.id, criadoEm: Date.now() });
  Object.assign(rec, { qtd: qtd - 1, pago: dois(Math.max(0, (rec.pago || 0) - un.pago)), cambios: Math.max(0, (rec.cambios || 0) - un.cambios), comprado: Math.max(0, Math.round(((rec.comprado || 0) - un.comprado) * 1e6) / 1e6) });
  await redis("HSET", CHAVE_ESTOQUE, novo.id, JSON.stringify(novo), rec.id, JSON.stringify(rec));
  return { id: novo.id };
}
// Apagou a venda: o item volta para o estoque (devolve a unidade ao registro de origem, se ainda existir).
async function desfazerBaixa(estoqueId, financaId) {
  if (!ID_REG.test(String(estoqueId || ""))) return;
  const rec = await lerJSON(CHAVE_ESTOQUE, estoqueId);
  if (!rec || rec.financa !== financaId) return;
  const orig = rec.origem ? await lerJSON(CHAVE_ESTOQUE, rec.origem) : null;
  if (orig && !orig.vendido) {
    Object.assign(orig, { qtd: (Number(orig.qtd) || 1) + 1, pago: dois((orig.pago || 0) + (rec.pago || 0)), cambios: (orig.cambios || 0) + (rec.cambios || 0), comprado: Math.round(((orig.comprado || 0) + (rec.comprado || 0)) * 1e6) / 1e6 });
    await redis("HSET", CHAVE_ESTOQUE, orig.id, JSON.stringify(orig));
    await redis("HDEL", CHAVE_ESTOQUE, rec.id);
    return;
  }
  Object.assign(rec, { vendido: false, venda: 0, dataVenda: "" });
  delete rec.financa;
  await redis("HSET", CHAVE_ESTOQUE, rec.id, JSON.stringify(rec));
}

// ----- Quarto da página inicial (montado na aba 🏠 Quarto do admin) -----
// site:sala = JSON { v, avatar: { tx, ty }, mobis: [...] } (o /api/app entrega dentro da página, em SALA_SALVA)
// sala:img  = hash "slug.dir.estado" -> PNG em base64 (servido por /api/app?salaimg=...)
const CHAVE_SALA = "site:sala", CHAVE_SALA_IMG = "sala:img";

// site:vitrine = JSON [slug, slug, slug] — os 3 itens de "Toda a coleção" na página inicial ("" = o mais curtido daquele lugar)
const CHAVE_VITRINE = "site:vitrine";
// site:destaques = JSON [8 slugs] — os "Destaques da loja" da página inicial ("" = o site completa sozinho). Vale 400 dias sem mexer.
const CHAVE_DESTAQUES = "site:destaques", QTD_DESTAQUES = 8, PRAZO_DESTAQUES = 400 * 86400;
async function salvarDestaques(corpo) {
  const slugs = Array.isArray(corpo.slugs) ? corpo.slugs : [];
  if (slugs.length !== QTD_DESTAQUES || !slugs.every(s => s === "" || (typeof s === "string" && /^[a-z0-9-]{1,80}$/.test(s)))) return { status: 400, json: { erro: "Confira os oito itens." } };
  const escolhidos = slugs.filter(Boolean);
  if (new Set(escolhidos).size !== escolhidos.length) return { status: 400, json: { erro: "O mesmo item está em dois lugares." } };
  await redis("SET", CHAVE_DESTAQUES, JSON.stringify(slugs), "EX", String(PRAZO_DESTAQUES));
  return { status: 200, json: { ok: true, slugs } };
}
async function salvarVitrine(corpo) {
  const slugs = Array.isArray(corpo.slugs) ? corpo.slugs : [];
  if (slugs.length !== 3 || !slugs.every(s => s === "" || (typeof s === "string" && /^[a-z0-9-]{1,80}$/.test(s)))) return { status: 400, json: { erro: "Confira os três itens." } };
  const escolhidos = slugs.filter(Boolean);
  if (new Set(escolhidos).size !== escolhidos.length) return { status: 400, json: { erro: "O mesmo item está em dois lugares." } };
  await redis("SET", CHAVE_VITRINE, JSON.stringify(slugs));
  return { status: 200, json: { ok: true, slugs } };
}

// site:depoimentos = JSON [{ id, nick, texto, item (slug, opcional), ativo, data }] — a ordem da lista é a da página
const CHAVE_DEPOIMENTOS = "site:depoimentos";
async function acaoDepoimentos(corpo) {
  let lista = [];
  try { lista = JSON.parse((await redis("GET", CHAVE_DEPOIMENTOS)) || "[]") || []; } catch {}
  const gravar = async () => { await redis("SET", CHAVE_DEPOIMENTOS, JSON.stringify(lista)); return { status: 200, json: { ok: true, depoimentos: lista } }; };
  if (corpo.acao === "depoimentos") return { status: 200, json: { depoimentos: lista, esperando: await avaliacoesEsperando() } };
  // avaliação enviada pela pessoa: aprovar coloca na página (no lugar da anterior dela, se tiver); recusar só apaga
  if (corpo.acao === "depoimento-aprovar" || corpo.acao === "depoimento-recusar") {
    let a;
    try { a = await tirarDaEspera(corpo.de, corpo.id); }
    catch (e) { if (e.publico) return { status: 400, json: { erro: e.message } }; throw e; }
    if (corpo.acao === "depoimento-recusar") return { status: 200, json: { ok: true, depoimentos: lista } };
    await redis("HSETNX", "cubinhos:auto:" + a.de, "depoimento", String(Date.now())).catch(() => {});   // missão "Deixe um depoimento" (lib/missoes.js)
    const dela = lista.find(x => x.de === a.de);
    if (dela) Object.assign(dela, { nick: a.nick, texto: a.texto, data: a.data, ativo: true });
    else lista.unshift({ id: a.id, de: a.de, nick: a.nick, texto: a.texto, item: "", ativo: true, data: a.data });
    return gravar();
  }
  if (corpo.acao === "depoimento-salvar") {
    const d = corpo.depoimento || {};
    const nick = texto(d.nick, 40), txt = texto(d.texto, 500);
    if (!nick || !txt) return { status: 400, json: { erro: "Coloque o nick e o depoimento." } };
    const item = /^[a-z0-9-]{1,80}$/.test(d.item || "") ? d.item : "";
    const atual = lista.find(x => x.id === d.id);
    if (atual) Object.assign(atual, { nick, texto: txt, item, ativo: d.ativo !== false });
    else lista.unshift({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), nick, texto: txt, item, ativo: d.ativo !== false, data: new Date().toISOString().slice(0, 10) });
    return gravar();
  }
  if (corpo.acao === "depoimento-apagar") { lista = lista.filter(x => x.id !== corpo.id); return gravar(); }
  if (corpo.acao === "depoimentos-ordem") {
    const ids = Array.isArray(corpo.ids) ? corpo.ids : [];
    lista.sort((a, b) => (ids.indexOf(a.id) + 1 || 1e9) - (ids.indexOf(b.id) + 1 || 1e9));
    return gravar();
  }
  return { status: 400, json: { erro: "Ação desconhecida." } };
}
const DESTINOS_SALA = ["", "roupa", "furni", "balao", "editor", "novos", "sacola", "tema"];
// número dentro de [min, max]; se não vier, usa o padrão
const numero = (v, min, max, casas = 2, padrao = 0) => { const n = v == null || v === "" ? padrao : Number(v), f = 10 ** casas; return Math.round(Math.max(min, Math.min(max, isFinite(n) ? n : padrao)) * f) / f; };

function limparSala(s) {
  if (!s || !Array.isArray(s.mobis)) return { erro: "Quarto inválido." };
  if (s.mobis.length > 60) return { erro: "Muitos mobis: o limite é 60." };
  const mobis = [];
  for (const m of s.mobis) {
    if (!m || !/^[a-z0-9-]{1,80}$/.test(m.slug || "")) return { erro: "Mobi inválido no quarto." };
    const dir = Number(m.dir), estado = Number(m.estado);
    if (!Number.isInteger(dir) || dir < 0 || dir > 7 || !Number.isInteger(estado) || estado < 0 || estado > 999) return { erro: "Não entendi a direção ou o estado de " + m.slug + "." };
    const parede = m.parede === "e" || m.parede === "d" ? m.parede : "";
    mobis.push({
      slug: m.slug, dir, estado,
      tx: numero(m.tx, -1, 9), ty: numero(m.ty, -1, 9), k: numero(m.k, .3, 4, 2, 2), zf: numero(m.zf, -300, 300, 0),
      destino: DESTINOS_SALA.includes(m.destino) ? m.destino : "",
      ox: numero(m.ox, -3000, 3000, 0), oy: numero(m.oy, -3000, 3000, 0), w: numero(m.w, 1, 3000, 0), h: numero(m.h, 1, 3000, 0),
      quadros: numero(m.quadros, 1, 64, 0, 1), fps: numero(m.fps, .2, 24, 2, 12),   // mobi animado: quadros lado a lado na imagem
      ...(parede ? { parede, alt: numero(m.alt, 0, 400, 0) } : {})
    });
  }
  const a = s.avatar || {};
  const balao = /^[a-z0-9-]{1,40}$/.test(s.balao || "") ? s.balao : "";   // balão de fala do personagem (item da aba Balões)
  // visual do personagem (um dos visuais salvos da admin) e onde ele senta no passeio ("-" = não passeia)
  const figura = typeof s.figura === "string" && /^[a-z]{2}-\d{1,6}(-\d{1,6}){0,2}(\.[a-z]{2}-\d{1,6}(-\d{1,6}){0,2}){0,29}$/.test(s.figura) ? s.figura : "";
  const sentar = typeof s.sentar === "string" && /^(-|[a-z0-9-]{1,80})$/.test(s.sentar) ? s.sentar : "";
  return { v: Date.now(), avatar: { tx: numero(a.tx, -1, 9), ty: numero(a.ty, -1, 9), dir: numero(a.dir, 0, 7, 0, 4) }, balao, nome: texto(s.nome, 20), figura, sentar, mobis };
}

async function salvarSala(corpo) {
  const sala = limparSala(corpo.sala);
  if (sala.erro) return { status: 400, json: { erro: sala.erro } };
  const imagens = corpo.imagens && typeof corpo.imagens === "object" ? corpo.imagens : {};
  const usadas = [...new Set(sala.mobis.map(m => `${m.slug}.${m.dir}.${m.estado}`))];
  const novas = [];
  for (const c of usadas) {
    const b = imagens[c];
    if (b == null) continue;
    if (typeof b !== "string" || !/^iVBOR[A-Za-z0-9+/]+=*$/.test(b)) return { status: 400, json: { erro: "Imagem inválida." } };
    if (b.length > 900000) return { status: 400, json: { erro: "A imagem de " + c.split(".")[0] + " ficou grande demais." } };
    novas.push([c, b]);
  }
  for (const [c, b] of novas) await redis("HSET", CHAVE_SALA_IMG, c, b);   // uma por vez: cada envio ao Redis fica pequeno
  const existentes = (await redis("HKEYS", CHAVE_SALA_IMG)) || [];
  const faltando = usadas.filter(c => !existentes.includes(c));
  if (faltando.length) return { status: 400, json: { erro: "faltou a imagem de " + faltando.join(", ") } };
  const sobrando = existentes.filter(c => !usadas.includes(c));   // imagens de mobis que saíram do quarto
  if (sobrando.length) await redis("HDEL", CHAVE_SALA_IMG, ...sobrando);
  await redis("SET", CHAVE_SALA, JSON.stringify(sala));
  return { status: 200, json: { sala } };
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    const sessao = await exigirSessao(req, res);
    if (!sessao) return;
    return res.status(200).json({ admin: await temCargoAdmin(sessao.discordUserId) });
  }
  if (req.method !== "POST") return res.status(405).json({ erro: "Método não permitido." });

  const sessao = await exigirAdmin(req, res);
  if (!sessao) return;
  const corpo = req.body || {};
  if (corpo.acao === "painel") {
    const dias = [1, 7, 30].includes(Number(corpo.dias)) ? Number(corpo.dias) : 7;
    return res.status(200).json(await painel(dias));
  }
  if (corpo.acao === "manutencao") {
    if (corpo.ligar) await redis("SET", "site:manutencao", "1"); else await redis("DEL", "site:manutencao");
    return res.status(200).json({ ok: true, manutencao: !!corpo.ligar });
  }
  if (corpo.acao === "sala-salvar") { const r = await salvarSala(corpo); return res.status(r.status).json(r.json); }
  if (corpo.acao === "destaques-salvar") { const r = await salvarDestaques(corpo); return res.status(r.status).json(r.json); }
  if (corpo.acao === "vitrine-salvar") { const r = await salvarVitrine(corpo); return res.status(r.status).json(r.json); }
  if (/^depoimento/.test(corpo.acao || "")) { const r = await acaoDepoimentos(corpo); return res.status(r.status).json(r.json); }
  if (corpo.acao === "sala-padrao") { await redis("DEL", CHAVE_SALA); return res.status(200).json({ ok: true }); }
  if (corpo.acao === "financas") return res.status(200).json({ registros: await listarFinancas() });
  if (corpo.acao === "financas-salvar") {
    const reg = limparRegistro(corpo.registro);
    if (!reg) return res.status(400).json({ erro: "Confira o tipo e a data." });
    // a ligação com o estoque é só do servidor: vem do registro já gravado, nunca do navegador
    const antigo = await lerJSON(CHAVE_FINANCAS, reg.id);
    if (antigo && antigo.estoqueId) {
      reg.estoqueId = antigo.estoqueId;
      const rec = await lerJSON(CHAVE_ESTOQUE, antigo.estoqueId);   // editou a venda: acompanha valor e data no estoque
      if (rec && rec.financa === reg.id && reg.tipo === "venda") await redis("HSET", CHAVE_ESTOQUE, rec.id, JSON.stringify({ ...rec, venda: reg.valor, dataVenda: reg.data }));
    } else if (reg.tipo === "venda" && corpo.baixaEstoque) {
      const b = await baixarEstoque(corpo.baixaEstoque, reg);
      if (b.erro) return res.status(400).json({ erro: b.erro });
      reg.estoqueId = b.id;
    }
    await redis("HSET", CHAVE_FINANCAS, reg.id, JSON.stringify(reg));
    return res.status(200).json({ registro: reg });
  }
  if (corpo.acao === "financas-apagar") {
    if (!/^[a-z0-9]{6,20}$/.test(String(corpo.id || ""))) return res.status(400).json({ erro: "Registro inválido." });
    const antigo = await lerJSON(CHAVE_FINANCAS, corpo.id);
    if (antigo && antigo.estoqueId) await desfazerBaixa(antigo.estoqueId, antigo.id);
    await redis("HDEL", CHAVE_FINANCAS, corpo.id);
    return res.status(200).json({ ok: true });
  }
  if (corpo.acao === "cubinhos") return res.status(200).json(await painelCubinhos());
  if (String(corpo.acao || "").startsWith("recompensas")) {
    try { return res.status(200).json(await adminRecompensas(corpo)); }
    catch (e) { if (e.publico) return res.status(400).json({ erro: e.message }); throw e; }
  }
  if (corpo.acao === "cubinhos-vincular") {
    const nome = normalizarNome(corpo.nome);
    if (!nome || nome.length > 80) return res.status(400).json({ erro: "Nome inválido." });
    if (!corpo.id) { await redis("HDEL", CHAVE_VINCULOS, nome); return res.status(200).json({ ok: true }); }
    if (!idDiscordValido(corpo.id)) return res.status(400).json({ erro: "ID do Discord inválido (são só números)." });
    await redis("HSET", CHAVE_VINCULOS, nome, JSON.stringify({ id: String(corpo.id), nick: texto(corpo.nick, 40) }));
    return res.status(200).json({ ok: true });
  }
  // liga (ou tira, vazio) a carteira 0x… de uma conta: a mesma do Meu perfil; entra no ranking de colecionadores na hora
  if (corpo.acao === "cubinhos-carteira") {
    if (!idDiscordValido(corpo.id)) return res.status(400).json({ erro: "Conta inválida." });
    const c = String(corpo.carteira || "").trim();
    if (c && !carteiraValida(c)) return res.status(400).json({ erro: "Confira a carteira: ela começa com 0x e tem 42 caracteres." });
    const r = await salvarCarteira(corpo.id, c);
    return res.status(200).json({ ok: true, xp: r.xp ?? null, erro: r.erro || undefined });
  }
  if (corpo.acao === "cubinhos-bonus") {
    if (!idDiscordValido(corpo.id)) return res.status(400).json({ erro: "Conta inválida." });
    const inteiro = (v, max) => { const n = Math.trunc(Number(v) || 0); return Math.max(-max, Math.min(max, n)); };
    const mov = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t: Date.now(), cubinhos: inteiro(corpo.cubinhos, 100000), dourados: inteiro(corpo.dourados, 100), motivo: texto(corpo.motivo, 120) || "Bônus" };
    if (!mov.cubinhos && !mov.dourados) return res.status(400).json({ erro: "Coloque quantos Cubos (ou Dourados)." });
    await redis("HSET", chaveMov(corpo.id), mov.id, JSON.stringify(mov));
    return res.status(200).json({ ok: true, mov });
  }
  if (corpo.acao === "cubinhos-bonus-apagar") {
    if (!idDiscordValido(corpo.id) || !/^[a-z0-9]{6,20}$/.test(String(corpo.mov || ""))) return res.status(400).json({ erro: "Bônus inválido." });
    await redis("HDEL", chaveMov(corpo.id), corpo.mov);
    return res.status(200).json({ ok: true });
  }
  if (corpo.acao === "estoque") return res.status(200).json(await listarEstoque());
  // Estoque × carteira: lê os NFTs da carteira da loja (guardada em estoque:carteira) para comparar
  if (corpo.acao === "estoque-carteira") {
    let carteira = String(corpo.carteira || "").trim();
    if (carteira) {
      if (!carteiraValida(carteira)) return res.status(400).json({ erro: "Confira a carteira: ela começa com 0x e tem 42 caracteres." });
      await redis("SET", "estoque:carteira", carteira);
    } else carteira = (await redis("GET", "estoque:carteira")) || "";
    if (!carteiraValida(carteira)) return res.status(200).json({ carteira: "", itens: [] });
    try {
      const l = await lerCarteira(carteira, { atualizar: !!corpo.atualizar });
      return res.status(200).json({ carteira, itens: l.itens, atualizado: l.t });
    } catch (e) {
      console.error("[estoque-carteira]", e);
      return res.status(502).json({ erro: "Não consegui ler a carteira agora. Tente de novo em instantes." });
    }
  }
  if (corpo.acao === "estoque-salvar") {
    const reg = limparEstoque(corpo.registro);
    if (!reg) return res.status(400).json({ erro: "Coloque o nome do item." });
    await redis("HSET", CHAVE_ESTOQUE, reg.id, JSON.stringify(reg));
    return res.status(200).json({ registro: reg });
  }
  if (corpo.acao === "estoque-apagar") {
    if (!/^[a-z0-9]{6,20}$/.test(String(corpo.id || ""))) return res.status(400).json({ erro: "Registro inválido." });
    await redis("HDEL", CHAVE_ESTOQUE, corpo.id);
    return res.status(200).json({ ok: true });
  }
  return res.status(400).json({ erro: "Ação inválida." });
}
