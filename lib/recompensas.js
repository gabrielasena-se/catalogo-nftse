// RECOMPENSAS — onde os Cubos são gastos (página #recompensas do site e a aba 🎁 do admin).
//
// Três partes:
//   • Loja: itens com estoque e preço em Cubos. Trocou, os Cubos saem na hora e o bot abre um ticket
//     no Discord para a equipe entregar.
//   • Códigos de campanha: cada código dá Cubos, uma vez por pessoa, com limite de usos e validade.
//   • Sorteio: bilhetes comprados com Cubos; na hora marcada o site sorteia sozinho (na primeira visita
//     depois do horário). Prêmio em Cubos cai na conta; prêmio em NFT abre ticket, com prazo de entrega.
//
// Os Cubos gastos e ganhos aqui viram movimentos em cubinhos:mov:<discordId> (lib/cubinhos.js), com
// um "tipo" (troca, bilhete, codigo, premio, reembolso) para o extrato mostrar de onde veio.
// Regra combinada: Cubos de COMPRA só podem ser gastos 24 h depois (protege contra estorno).

import crypto from "node:crypto";
import { redis } from "./redis.js";
import { lerFaixasVivas } from "./precos.js";
import { contaCubinhos, chaveMov, idDiscordValido } from "./cubinhos.js";
import { estadoCheckin } from "./checkin.js";
import { estadoMissoes } from "./missoes.js";
import { abrirTicket } from "./bot/ticket/abrir.js";

const SITE = "https://nft-se.com";
const K = {
  itens: "recompensas:itens",                      // id -> item da loja
  vendidos: "recompensas:vendidos",                // id -> quantos já saíram
  esgotou: "recompensas:esgotou",                  // id -> quando saiu a última unidade (ms), para mostrar os últimos esgotados
  renova: "recompensas:loja-renova",               // quando a loja troca as ofertas (ms); some sozinho 1 dia depois
  porPessoa: id => "recompensas:pessoa:" + id,     // discordId -> quantos essa pessoa já pegou do item
  trocas: "recompensas:trocas",                    // id -> troca feita (para o admin entregar)
  codigos: "recompensas:codigos",                  // CODIGO -> código de campanha
  usos: c => "recompensas:usos:" + c,              // set de quem já usou o código
  sorteios: "recompensas:sorteios",                // id -> sorteio
  bilhetes: id => "recompensas:bilhetes:" + id,    // discordId -> quantos bilhetes
  nicks: id => "recompensas:nicks:" + id,          // discordId -> nick do Habbo (para a lista)
  trava: id => "recompensas:trava:" + id,          // uma compra por vez por pessoa
  sorteando: id => "recompensas:sorteando:" + id,
  caixas: "recompensas:caixas",                    // id -> caixa misteriosa (preço, cor, prêmios)
  caixaSaidos: "recompensas:caixa-saidos",         // id do prêmio NFT -> quantos já saíram
  abertura: id => "recompensas:abertura:" + id,    // discordId -> caixa aberta esperando a escolha da carta
  caixaHist: "recompensas:caixas-abertas"          // id -> caixa aberta e prêmio (para o admin)
};
export const ESPERA_COMPRA_MS = 24 * 3600e3;
const PRAZO_PADRAO = 7;
const PRORROGA_MS = 3 * 864e5;   // sorteio que não bate o mínimo de bilhetes ganha mais 3 dias (uma vez)

const novoId = () => Date.now().toString(36) + crypto.randomBytes(3).toString("hex");
const publico = msg => Object.assign(new Error(msg), { publico: true });
const inteiro = (v, min, max) => Math.max(min, Math.min(max, Math.trunc(Number(v) || 0)));
const texto = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const fmt = n => Number(n || 0).toLocaleString("pt-BR");

async function lerHash(chave) {
  const b = (await redis("HGETALL", chave)) || [];
  const o = {};
  for (let i = 0; i < b.length; i += 2) { try { o[b[i]] = JSON.parse(b[i + 1]); } catch { o[b[i]] = b[i + 1]; } }
  return o;
}
async function lerUm(chave, campo) {
  const v = await redis("HGET", chave, campo);
  if (v == null) return null;
  try { return JSON.parse(v); } catch { return null; }
}
const gravar = (chave, obj, campo = obj.id) => redis("HSET", chave, campo, JSON.stringify(obj));

async function comTrava(id, fn) {
  const ok = await redis("SET", K.trava(id), "1", "NX", "PX", "20000");
  if (ok !== "OK") throw publico("Calma, ainda estamos terminando o seu pedido anterior. Tente de novo em alguns segundos.");
  try { return await fn(); } finally { await redis("DEL", K.trava(id)).catch(() => {}); }
}

async function lancar(id, cubinhos, motivo, tipo, extra = {}) {
  const mov = { id: novoId(), t: Date.now(), cubinhos, dourados: 0, motivo: texto(motivo, 120), tipo, ...extra };
  await redis("HSET", chaveMov(id), mov.id, JSON.stringify(mov));
  return mov;
}

/** Saldo, quanto já pode ser gasto (Cubos de compra esperam 24 h) e quando o resto libera. */
export async function saldoParaGastar(id) {
  const conta = await contaCubinhos(id);
  const agora = Date.now();
  const presos = conta.extrato.filter(x => x.tipo === "compra" && x.cubinhos > 0 && agora - x.t < ESPERA_COMPRA_MS);
  const esperando = presos.reduce((s, x) => s + x.cubinhos, 0);
  const liberaEm = presos.length ? Math.min(...presos.map(x => x.t)) + ESPERA_COMPRA_MS : null;
  return { conta, saldo: conta.saldo, livre: Math.max(0, Math.min(conta.saldo, conta.saldo - esperando)), esperando, liberaEm };
}

function semSaldo(s, custo) {
  if (s.livre >= custo) return null;
  if (s.saldo >= custo) return publico(`Seus Cubos de compras recentes ainda estão sendo liberados (leva 24 h depois da compra). Agora você pode usar ${fmt(s.livre)} Cubos.`);
  return publico(`Faltam ${fmt(custo - s.saldo)} Cubos para isso. Seu saldo é de ${fmt(s.saldo)} Cubos.`);
}

// Ticket no Discord com a pessoa. Se o bot falhar, a troca continua valendo (fica na lista do admin).
async function ticketRecompensa(sessao, recompensa) {
  try {
    const d = await abrirTicket({
      discordUserId: sessao.discordUserId, habboName: sessao.habboName || "", motivo: "RECOMPENSA",
      itens: [{ slug: recompensa.slug || "", nome: recompensa.nome, preco: recompensa.precoTexto || "", link: recompensa.slug ? `${SITE}/#item/${recompensa.slug}` : `${SITE}/#recompensas` }],
      recompensa
    });
    return d && d.ok ? d.link || "" : "";
  } catch (e) { console.error("[recompensas] ticket falhou:", e); return ""; }
}

/* ------------------------------- LOJA ------------------------------- */

function itemPublico(it, vendidos, esgotou) {
  const restam = Math.max(0, (it.estoque || 0) - (Number(vendidos) || 0));
  return { id: it.id, nome: it.nome, slug: it.slug || "", imagem: it.imagem || "", descricao: it.descricao || "", preco: it.preco, restam, limite: it.limite || 0, prazo: it.prazo || PRAZO_PADRAO, ...(restam ? {} : { esgotouEm: Number(esgotou) || 0 }) };
}

export async function trocarItem(sessao, itemId) {
  const id = String(sessao.discordUserId);
  return comTrava(id, async () => {
    const item = await lerUm(K.itens, String(itemId || ""));
    if (!item || !item.ativo) throw publico("Esse item não está mais disponível.");
    if ((Number(await redis("HGET", K.vendidos, item.id)) || 0) >= (item.estoque || 0)) throw publico("Esse item esgotou. 😕");
    if (item.limite) {
      const ja = Number(await redis("HGET", K.porPessoa(item.id), id)) || 0;
      if (ja >= item.limite) throw publico(item.limite === 1 ? "Você já pegou esse item. Ele é um por pessoa." : `Você já pegou ${item.limite} desse item, que é o máximo por pessoa.`);
    }
    const s = await saldoParaGastar(id);
    const erro = semSaldo(s, item.preco);
    if (erro) throw erro;
    const saiu = await redis("HINCRBY", K.vendidos, item.id, 1);
    if (saiu > (item.estoque || 0)) { await redis("HINCRBY", K.vendidos, item.id, -1); throw publico("Esse item acabou de esgotar. 😕"); }
    if (saiu === (item.estoque || 0)) await redis("HSET", K.esgotou, item.id, String(Date.now()));
    if (item.limite) await redis("HINCRBY", K.porPessoa(item.id), id, 1);
    const mov = await lancar(id, -item.preco, "Troca: " + item.nome, "troca", { item: item.id });
    const troca = { id: mov.id, t: mov.t, item: item.id, nome: item.nome, preco: item.preco, discordId: id, nick: sessao.habboName || "", entregue: false };
    await gravar(K.trocas, troca);
    const ticket = await ticketRecompensa(sessao, { tipo: "troca", nome: item.nome, slug: item.slug, cubos: item.preco, precoTexto: `${fmt(item.preco)} Cubos`, prazo: item.prazo || PRAZO_PADRAO });
    if (ticket) { troca.ticket = ticket; await gravar(K.trocas, troca); }
    return { ok: true, saldo: s.saldo - item.preco, ticket, prazo: item.prazo || PRAZO_PADRAO };
  });
}

/* ------------------------------ CÓDIGOS ----------------------------- */

const limparCodigo = c => String(c || "").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 30);

export async function resgatarCodigo(sessao, bruto) {
  const id = String(sessao.discordUserId), cod = limparCodigo(bruto);
  if (cod.length < 3) throw publico("Digite o código.");
  const c = await lerUm(K.codigos, cod);
  if (!c || c.desligado) throw publico("Código não encontrado. Confira se digitou certinho.");
  if (c.validade && Date.now() > c.validade) throw publico("Esse código já expirou.");
  if (!(await redis("SADD", K.usos(cod), id))) throw publico("Você já usou esse código.");
  if (c.maxUsos) {
    const n = await redis("SCARD", K.usos(cod));
    if (n > c.maxUsos) { await redis("SREM", K.usos(cod), id); throw publico("Esse código já foi usado por todo mundo que podia. 😕"); }
  }
  await lancar(id, c.cubos, c.motivo || `Código ${cod}`, "codigo", { codigo: cod });
  const s = await saldoParaGastar(id);
  return { ok: true, cubos: c.cubos, saldo: s.saldo };
}

/* ------------------------------ SORTEIO ----------------------------- */

const fase = (s, agora = Date.now()) => s.status !== "aberto" ? s.status : agora < s.inicio ? "embreve" : agora < s.fim ? "aberto" : "sorteando";

// Cancela devolvendo os Cubos de todos os bilhetes.
async function cancelarSorteio(s, motivo) {
  s.status = "cancelado"; s.canceladoEm = Date.now(); s.motivoCancelado = motivo;
  await gravar(K.sorteios, s);
  const bil = await lerHash(K.bilhetes(s.id));
  let devolvidos = 0;
  for (const [id, n] of Object.entries(bil)) {
    const q = Number(n) || 0;
    if (q > 0 && idDiscordValido(id)) { await lancar(id, q * s.preco, `Sorteio cancelado: ${s.premio.nome} (Cubos devolvidos)`, "reembolso", { sorteio: s.id }); devolvidos++; }
  }
  return devolvidos;
}

// Sorteia quem passou do horário (no máximo uma vez: trava + confere o status de novo).
// Sem o mínimo de bilhetes: prorroga 3 dias uma vez; se ainda faltar, cancela e devolve os Cubos.
// "Sortear agora" no admin (forcar) ignora o mínimo.
async function sortear(s, forcar = false) {
  if (fase(s) !== "sorteando") return s;
  if ((await redis("SET", K.sorteando(s.id), "1", "NX", "PX", "60000")) !== "OK") return s;
  try {
    const atual = await lerUm(K.sorteios, s.id);
    if (!atual || fase(atual) !== "sorteando") return atual || s;
    const bil = await lerHash(K.bilhetes(s.id)), nicks = await lerHash(K.nicks(s.id));
    const lista = Object.entries(bil).map(([id, n]) => [id, Number(n) || 0]).filter(([, n]) => n > 0);
    const total = lista.reduce((t, [, n]) => t + n, 0);
    if (!forcar && atual.minimo && total < atual.minimo) {
      if (!atual.prorrogado) {
        atual.prorrogado = true; atual.fimOriginal = atual.fim; atual.fim = Math.max(atual.fim, Date.now()) + PRORROGA_MS;
        await gravar(K.sorteios, atual);
      } else await cancelarSorteio(atual, "minimo");
      return atual;
    }
    atual.status = "sorteado"; atual.sorteadoEm = Date.now(); atual.total = total; atual.vencedor = null;
    if (total) {
      let r = crypto.randomInt(total), ganhou = lista[0];
      for (const par of lista) { if (r < par[1]) { ganhou = par; break; } r -= par[1]; }
      atual.vencedor = { discordId: ganhou[0], nick: String(nicks[ganhou[0]] || ""), bilhetes: ganhou[1] };
    }
    await gravar(K.sorteios, atual);
    if (atual.vencedor) {
      const v = atual.vencedor, p = atual.premio;
      if (p.tipo === "cubos") await lancar(v.discordId, p.cubos, `Prêmio do sorteio: ${p.nome}`, "premio", { sorteio: atual.id });
      else {
        atual.ticket = await ticketRecompensa({ discordUserId: v.discordId, habboName: v.nick }, { tipo: "sorteio", nome: p.nome, slug: p.slug, bilhetes: v.bilhetes, total, prazo: atual.prazo || PRAZO_PADRAO });
        await gravar(K.sorteios, atual);
      }
    }
    return atual;
  } finally { await redis("DEL", K.sorteando(s.id)).catch(() => {}); }
}

async function todosSorteios() {
  const todos = Object.values(await lerHash(K.sorteios)).filter(s => s && s.id);
  const prontos = [];
  for (const s of todos) prontos.push(fase(s) === "sorteando" ? await sortear(s) : s);
  return prontos;
}
/** Chamado em várias visitas (página de Cubos, Recompensas, admin): sorteia o que já venceu. */
export async function verificarSorteios() { try { await todosSorteios(); } catch (e) { console.error("[recompensas] verificar sorteios:", e); } }

// Nome que aparece para todos no sorteio (participantes, vencedor, últimos vencedores): a prévia da carteira
// guardada (0x3bba…35b8, como nos sorteios de NFT) ou, para quem não tem carteira, o nick escondido pela
// metade (an•••bo). O endereço inteiro e o nick nunca saem daqui. A equipe vê o nick no admin.
export function previaCarteira(c) {
  return typeof c === "string" && /^0x[0-9a-fA-F]{40}$/.test(c) ? c.slice(0, 6) + "…" + c.slice(-4) : "";
}
export function nickEscondido(nick) {
  const l = [...String(nick || "").trim()];
  if (!l.length) return "Alguém";
  if (l.length <= 3) return l[0] + "•••";
  const k = l.length <= 6 ? 1 : 2;
  return l.slice(0, k).join("") + "•••" + l.slice(-k).join("");
}
async function nomesPublicos(lista) {   // lista: [{ id, nick }] -> { id: nome público }
  const ids = [...new Set(lista.map(x => String(x.id)).filter(id => idDiscordValido(id)))].slice(0, 80);
  const carteiras = ids.length ? await redis("MGET", ...ids.map(id => "carteira:discord:" + id)).catch(() => []) : [];
  const nomes = {};
  ids.forEach((id, i) => { nomes[id] = previaCarteira((carteiras || [])[i]); });
  lista.forEach(x => { const id = String(x.id); if (!nomes[id]) nomes[id] = nickEscondido(x.nick); });
  return nomes;
}

async function sorteioPublico(s, meuId) {
  const bil = await lerHash(K.bilhetes(s.id)), nicks = await lerHash(K.nicks(s.id));
  const lista = Object.entries(bil).map(([id, n]) => ({ id, n: Number(n) || 0 })).filter(x => x.n > 0).sort((a, b) => b.n - a.n);
  const total = lista.reduce((t, x) => t + x.n, 0);
  const p = s.premio || {};
  const nomes = await nomesPublicos([...lista.slice(0, 60).map(x => ({ id: x.id, nick: nicks[x.id] })), ...(s.vencedor ? [{ id: s.vencedor.discordId, nick: s.vencedor.nick }] : [])]);
  return {
    id: s.id, fase: fase(s), inicio: s.inicio, fim: s.fim, preco: s.preco, minimo: s.minimo || 0, prorrogado: !!s.prorrogado, motivoCancelado: s.motivoCancelado || "", maxPorPessoa: s.maxPorPessoa || 0, prazo: s.prazo || PRAZO_PADRAO,
    premio: { tipo: p.tipo, nome: p.nome, slug: p.slug || "", imagem: p.imagem || "", cubos: p.cubos || 0, valor: p.valor || "" },
    total, participantes: lista.slice(0, 60).map(x => ({ nick: nomes[x.id] || "Alguém", bilhetes: x.n, eu: x.id === meuId })),
    qtdParticipantes: lista.length, meus: meuId ? Number(bil[meuId]) || 0 : 0,
    vencedor: s.vencedor ? { nick: nomes[String(s.vencedor.discordId)] || nickEscondido(s.vencedor.nick), bilhetes: s.vencedor.bilhetes, eu: s.vencedor.discordId === meuId } : null,
    sorteadoEm: s.sorteadoEm || null
  };
}

export async function comprarBilhetes(sessao, sorteioId, qtdBruta) {
  const id = String(sessao.discordUserId), qtd = inteiro(qtdBruta, 1, 500);
  return comTrava(id, async () => {
    const s = await lerUm(K.sorteios, String(sorteioId || ""));
    if (!s || fase(s) !== "aberto") throw publico(s && fase(s) === "embreve" ? "Esse sorteio ainda não abriu." : "Esse sorteio já fechou.");
    const ja = Number(await redis("HGET", K.bilhetes(s.id), id)) || 0;
    if (s.maxPorPessoa && ja + qtd > s.maxPorPessoa) throw publico(ja >= s.maxPorPessoa ? `Você já tem o máximo de ${s.maxPorPessoa} bilhetes neste sorteio.` : `Você pode comprar só mais ${s.maxPorPessoa - ja} ${s.maxPorPessoa - ja === 1 ? "bilhete" : "bilhetes"} neste sorteio.`);
    const custo = qtd * s.preco, sp = await saldoParaGastar(id);
    const erro = semSaldo(sp, custo);
    if (erro) throw erro;
    await lancar(id, -custo, `${qtd} ${qtd === 1 ? "bilhete" : "bilhetes"} do sorteio: ${s.premio.nome}`, "bilhete", { sorteio: s.id, qtd });
    await redis("HINCRBY", K.bilhetes(s.id), id, qtd);
    await redis("HSET", K.nicks(s.id), id, JSON.stringify(sessao.habboName || ""));
    return { ok: true, saldo: sp.saldo - custo, meus: ja + qtd };
  });
}

/* -------------------------- CAIXAS MISTERIOSAS -------------------------- */
// A pessoa paga a caixa em Cubos; o site sorteia 3 prêmios (pelas chances cadastradas no admin) ANTES de
// ela escolher, guarda em recompensas:abertura:<id> e só devolve as cartas de costas. Ela escolhe uma:
// essa é o prêmio (Cubos caem na hora; NFT abre ticket) e as outras duas são reveladas como eram.
// O nível da pessoa aumenta a chance dos prêmios raros e lendários (SORTE_NIVEL).

export const SORTE_NIVEL = { curioso: 0, iniciante: 0.05, colecionador: 0.10, curador: 0.15, mestre: 0.20, lenda: 0.30 };
const CORES_CAIXA = ["azul", "rosa", "dourado", "neon", "roxo"];

// raridade pela chance do prêmio dentro da caixa (sem o bônus de nível): define a moldura da carta.
// pela parte do peso: 30% ou mais = comum; 15% a 30% = raro; 5% a 15% = épico; menos de 5% = lendário.
// (o admin repete esta conta em raridadeAdm, no catalogo.html: mudou aqui, mude lá)
function raridadePorChance(c) { return c >= 0.30 ? "comum" : c >= 0.15 ? "raro" : c >= 0.05 ? "epico" : "lendario"; }
function raridadesDa(caixa) {
  const total = caixa.premios.reduce((t, p) => t + (p.peso || 0), 0) || 1;
  const r = {};
  for (const p of caixa.premios) r[p.id] = raridadePorChance((p.peso || 0) / total);
  return r;
}

const premioPublico = (p, raridade) => ({ id: p.id, tipo: p.tipo, nome: p.nome, cubos: p.cubos || 0, slug: p.slug || "", imagem: p.imagem || "", raridade });

// sorteia 3 prêmios; cada carta é sorteada sozinha, pelas chances (podem sair cartas iguais).
// Assim a chance de cada prêmio é exatamente a do peso: a Lendária sai mesmo pouco.
function sortearCartas(caixa, saidos, sorte) {
  const rar = raridadesDa(caixa);
  const disp = caixa.premios.filter(p => p.peso > 0 && (p.tipo === "cubos" || (p.estoque || 0) > (Number(saidos[p.id]) || 0)));
  if (!disp.length) return null;
  const peso = p => p.peso * (rar[p.id] === "comum" ? 1 : 1 + sorte);
  const total = disp.reduce((t, p) => t + peso(p), 0);
  const cartas = [];
  for (let i = 0; i < 3; i++) {
    let r = crypto.randomInt(1e9) / 1e9 * total, escolhido = disp[disp.length - 1];
    for (const p of disp) { if (r < peso(p)) { escolhido = p; break; } r -= peso(p); }
    cartas.push(premioPublico(escolhido, rar[escolhido.id]));
  }
  return cartas;
}

// Chance de cada prêmio ser o da carta que a pessoa escolhe: as cartas saem sozinhas (podem repetir),
// com o bônus do nível nos não comuns, então é a parte do peso de cada prêmio.
function chancesDaCaixa(caixa, saidos, sorte) {
  const rar = raridadesDa(caixa);
  const disp = caixa.premios.filter(p => p.peso > 0 && (p.tipo === "cubos" || (p.estoque || 0) > (Number(saidos[p.id]) || 0)));
  const chance = {};
  if (!disp.length) return chance;
  const peso = p => p.peso * (rar[p.id] === "comum" ? 1 : 1 + sorte);
  const total = disp.reduce((t, p) => t + peso(p), 0);
  for (const p of disp) chance[p.id] = peso(p) / total;
  return chance;
}

// O que a página mostra de cada caixa: os prêmios em Cubos aparecem com o valor; os itens NFT ficam em segredo
// (sem nome, slug nem imagem), só com a faixa de raridade do item no catálogo (1 comum … 4 lendário) para a cor do "?".
function caixaPublica(c, saidos, nivelId, faixas = {}) {
  const rar = raridadesDa(c), sorte = nivelId ? SORTE_NIVEL[nivelId] || 0 : 0;
  const chances = chancesDaCaixa(c, saidos, sorte);
  return {
    id: c.id, nome: c.nome, preco: c.preco, cor: c.cor, descricao: c.descricao || "",
    premios: c.premios.filter(p => p.peso > 0).map(p => {
      const esgotado = p.tipo === "nft" && (p.estoque || 0) <= (Number(saidos[p.id]) || 0), chance = chances[p.id] || 0;
      return p.tipo === "nft"
        ? { id: p.id, tipo: "nft", raridade: rar[p.id], faixa: Math.max(1, Math.min(4, Number(faixas[p.slug]) || 1)), esgotado, chance }
        : { ...premioPublico(p, rar[p.id]), esgotado, chance };
    }),   // na ordem escolhida no admin (o site mostra os 5 primeiros)
    sorte
  };
}

export async function abrirCaixa(sessao, caixaId) {
  const id = String(sessao.discordUserId);
  return comTrava(id, async () => {
    // uma caixa aberta sem carta escolhida volta do mesmo jeito (sem cobrar de novo)
    const pendente = await redis("GET", K.abertura(id));
    if (pendente) { const a = JSON.parse(pendente); return { ok: true, pendente: true, abertura: { id: a.id, caixa: a.caixa, nome: a.nome, cor: a.cor } }; }
    const caixa = await lerUm(K.caixas, String(caixaId || ""));
    if (!caixa || !caixa.ativo) throw publico("Essa caixa não está disponível agora.");
    const s = await saldoParaGastar(id);
    const erro = semSaldo(s, caixa.preco);
    if (erro) throw erro;
    const cartas = sortearCartas(caixa, await lerHash(K.caixaSaidos), SORTE_NIVEL[s.conta.nivel && s.conta.nivel.id] || 0);
    if (!cartas) throw publico("Essa caixa está sem prêmios no momento. Tente outra!");
    const mov = await lancar(id, -caixa.preco, "Abriu: " + caixa.nome, "caixa", { caixa: caixa.id, cor: caixa.cor });   // a cor diz a raridade (missões)
    const a = { id: mov.id, t: mov.t, caixa: caixa.id, nome: caixa.nome, cor: caixa.cor, preco: caixa.preco, prazo: caixa.prazo || PRAZO_PADRAO, cartas };
    await redis("SET", K.abertura(id), JSON.stringify(a), "EX", 30 * 86400);
    return { ok: true, saldo: s.saldo - caixa.preco, abertura: { id: a.id, caixa: a.caixa, nome: a.nome, cor: a.cor } };
  });
}

export async function escolherCarta(sessao, aberturaId, idxBruto) {
  const id = String(sessao.discordUserId), idx = inteiro(idxBruto, 0, 2);
  return comTrava(id, async () => {
    const bruto = await redis("GET", K.abertura(id));
    const a = bruto ? JSON.parse(bruto) : null;
    if (!a || a.id !== String(aberturaId || "")) {
      // já escolheu (ex.: duas abas): devolve o resultado guardado
      const feito = await lerUm(K.caixaHist, String(aberturaId || ""));
      if (feito && feito.discordId === id) return { ok: true, escolhida: feito.escolhida, cartas: feito.cartas, ticket: feito.ticket || "", saldo: (await saldoParaGastar(id)).saldo };
      throw publico("Essa caixa não foi encontrada. Atualize a página.");
    }
    const premio = a.cartas[idx];
    let ticket = "", obs = "";
    if (premio.tipo === "nft") {
      const caixa = await lerUm(K.caixas, a.caixa);
      const def = caixa && caixa.premios.find(p => p.id === premio.id);
      const saiu = await redis("HINCRBY", K.caixaSaidos, premio.id, 1);
      if (!def || saiu > (def.estoque || 0)) {
        // esgotou entre a abertura e a escolha: devolve o valor da caixa
        await redis("HINCRBY", K.caixaSaidos, premio.id, -1);
        await lancar(id, a.preco, `${a.nome}: ${premio.nome} esgotou (Cubos devolvidos)`, "reembolso", { caixa: a.caixa });
        obs = "esgotado";
      } else {
        ticket = await ticketRecompensa(sessao, { tipo: "caixa", caixa: a.nome, nome: premio.nome, slug: premio.slug, prazo: a.prazo });
      }
    } else {
      await lancar(id, premio.cubos, `Prêmio da ${a.nome}: ${fmt(premio.cubos)} Cubos`, "premio", { caixa: a.caixa });
    }
    const feito = { id: a.id, t: a.t, escolhidaEm: Date.now(), discordId: id, nick: sessao.habboName || "", caixa: a.caixa, nomeCaixa: a.nome, preco: a.preco, cartas: a.cartas, escolhida: idx, premio, ticket, obs, entregue: premio.tipo !== "nft" || obs === "esgotado" };
    await gravar(K.caixaHist, feito);
    await redis("DEL", K.abertura(id));
    return { ok: true, escolhida: idx, cartas: a.cartas, ticket, obs, saldo: (await saldoParaGastar(id)).saldo };
  });
}

// caixas de exemplo (criadas na primeira vez que o admin abre a aba; começam desligadas)
function caixasExemplo() {
  const pr = (nome, cubos, peso) => ({ id: novoId() + Math.random().toString(36).slice(2, 5), tipo: "cubos", nome, cubos, slug: "", imagem: "", peso, estoque: 0 });
  return [
    // chances 55 / 28 / 13 / 4 = uma carta de cada raridade (comum, raro, épico, lendário)
    { id: "surpresa", nome: "Caixa Surpresa", preco: 600, cor: "azul", ordem: 1, prazo: PRAZO_PADRAO, ativo: false, premios: [pr("200 Cubos", 200, 55), pr("400 Cubos", 400, 28), pr("800 Cubos", 800, 13), pr("1.600 Cubos", 1600, 4)] },
    { id: "rara", nome: "Caixa Rara", preco: 1200, cor: "rosa", ordem: 2, prazo: PRAZO_PADRAO, ativo: false, premios: [pr("400 Cubos", 400, 55), pr("800 Cubos", 800, 28), pr("1.600 Cubos", 1600, 13), pr("3.200 Cubos", 3200, 4)] },
    { id: "lendaria", nome: "Caixa Lendária", preco: 2400, cor: "dourado", ordem: 3, prazo: PRAZO_PADRAO, ativo: false, premios: [pr("800 Cubos", 800, 55), pr("1.600 Cubos", 1600, 28), pr("3.200 Cubos", 3200, 13), pr("6.400 Cubos", 6400, 4)] }
  ];
}

function limparCaixa(e, antigo) {
  const nome = texto(e.nome, 60);
  if (!nome) return null;
  const premios = (Array.isArray(e.premios) ? e.premios : []).slice(0, 30).map(p => {
    const tipo = p.tipo === "nft" ? "nft" : "cubos", cubos = tipo === "cubos" ? inteiro(p.cubos, 1, 1e6) : 0;
    return {
      id: texto(p.id, 30).replace(/[^a-z0-9]/gi, "") || novoId(), tipo, cubos,
      nome: texto(p.nome, 80) || (tipo === "cubos" ? `${fmt(cubos)} Cubos` : ""),
      slug: tipo === "nft" ? texto(p.slug, 80).toLowerCase().replace(/[^a-z0-9-]/g, "") : "",
      imagem: /^(https:\/\/|\/)[^\s"'<>]+$/.test(String(p.imagem || "").trim()) ? String(p.imagem).trim().slice(0, 300) : "",
      peso: inteiro(p.peso, 0, 1e6), estoque: tipo === "nft" ? inteiro(p.estoque, 0, 1e5) : 0
    };
  }).filter(p => p.nome);
  return {
    id: antigo ? antigo.id : texto(e.id, 30).toLowerCase().replace(/[^a-z0-9-]/g, "") || novoId(),
    nome, preco: inteiro(e.preco, 1, 1e6), cor: CORES_CAIXA.includes(e.cor) ? e.cor : "neon", descricao: texto(e.descricao, 160),
    // o admin não manda a ordem ao salvar: mantém a que a caixa já tinha
    ordem: e.ordem == null && antigo ? (antigo.ordem || 0) : inteiro(e.ordem, -1000, 1000), prazo: inteiro(e.prazo, 1, 90) || PRAZO_PADRAO, ativo: e.ativo !== false, premios
  };
}

/* --------------------------- PÁGINA (site) --------------------------- */

export async function paginaRecompensas(sessao) {
  const meuId = sessao ? String(sessao.discordUserId) : "";
  const [itens, vendidos, esgotou, renova, sorteios] = await Promise.all([lerHash(K.itens), lerHash(K.vendidos), lerHash(K.esgotou), redis("GET", K.renova), todosSorteios()]);
  const todos = Object.values(itens).filter(it => it && it.ativo).sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.preco - b.preco).map(it => itemPublico(it, vendidos[it.id], esgotou[it.id]));
  // à venda primeiro; depois os esgotados da leva atual (os itens que ainda estão na loja), do mais recente ao mais antigo.
  // Ao trocar a leva, a equipe esconde ou apaga os itens antigos e eles saem daqui.
  const loja = [...todos.filter(x => x.restam > 0), ...todos.filter(x => x.restam <= 0).sort((a, b) => b.esgotouEm - a.esgotouEm)];
  const vivos = sorteios.filter(s => ["aberto", "embreve", "sorteando"].includes(fase(s))).sort((a, b) => a.fim - b.fim);
  const feitos = sorteios.filter(s => s.status === "sorteado").sort((a, b) => b.sorteadoEm - a.sorteadoEm);
  // em destaque: o sorteio aberto que acaba primeiro; sem nenhum, o último que terminou (por 7 dias),
  // incluindo o cancelado por falta de bilhetes (quem participou vê que recebeu os Cubos de volta)
  const quando = s => s.sorteadoEm || s.canceladoEm || 0;
  const ultimo = sorteios.filter(s => s.status === "sorteado" || s.motivoCancelado === "minimo").sort((a, b) => quando(b) - quando(a))[0];
  const destaque = vivos.find(s => fase(s) !== "embreve") || vivos[0] || (ultimo && Date.now() - quando(ultimo) < 7 * 864e5 ? ultimo : null);
  const ultimos = feitos.filter(s => s.vencedor).slice(0, 8);
  const nomesVenc = await nomesPublicos(ultimos.map(s => ({ id: s.vencedor.discordId, nick: s.vencedor.nick })));
  const resposta = {
    ok: true, loja,
    lojaRenova: Number(renova) > Date.now() ? Number(renova) : 0,
    sorteio: destaque ? await sorteioPublico(destaque, meuId) : null,
    proximo: vivos.find(s => s !== destaque && fase(s) === "embreve") ? (({ id, inicio, premio }) => ({ id, inicio, premio: { nome: premio.nome } }))(vivos.find(s => s !== destaque && fase(s) === "embreve")) : null,
    vencedores: ultimos.map(s => ({ nick: nomesVenc[String(s.vencedor.discordId)] || nickEscondido(s.vencedor.nick), premio: s.premio.nome, slug: s.premio.slug || "", imagem: s.premio.imagem || "", tipo: s.premio.tipo, cubos: s.premio.cubos || 0, quando: s.sorteadoEm, bilhetes: s.vencedor.bilhetes || 0, total: s.total || 0 })),
    agora: Date.now()
  };
  if (meuId) {
    const s = await saldoParaGastar(meuId);
    resposta.saldo = s.saldo; resposta.livre = s.livre; resposta.esperando = s.esperando; resposta.liberaEm = s.liberaEm;
    resposta.nivel = s.conta.nivel ? { id: s.conta.nivel.id, nome: s.conta.nivel.nome } : null;
    // se a leitura falhar, a página abre sem o check-in
    resposta.checkin = await estadoCheckin(meuId).catch(e => { console.error("[checkin] estado:", e); return null; });
    resposta.missoes = await estadoMissoes(meuId).catch(e => { console.error("[missoes] estado:", e); return null; });
    const pend = await redis("GET", K.abertura(meuId));
    if (pend) { const a = JSON.parse(pend); resposta.caixaPendente = { id: a.id, caixa: a.caixa, nome: a.nome, cor: a.cor }; }
  }
  const [caixas, saidos] = await Promise.all([lerHash(K.caixas), lerHash(K.caixaSaidos)]);
  const ativas = Object.values(caixas).filter(c => c && c.ativo).sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.preco - b.preco);
  // faixas de preço do catálogo (a mesma regra $–$$$$ das cartas): só lê se alguma caixa tiver item NFT
  let faixas = {};
  if (ativas.some(c => c.premios.some(p => p.tipo === "nft"))) faixas = await lerFaixasVivas();
  resposta.caixas = ativas.map(c => caixaPublica(c, saidos, resposta.nivel && resposta.nivel.id, faixas));
  resposta.sorteNivel = SORTE_NIVEL;
  return resposta;
}

/* ------------------------------- ADMIN ------------------------------- */

function limparItem(e, antigo) {
  const nome = texto(e.nome, 80);
  if (!nome) return null;
  return {
    id: antigo ? antigo.id : novoId(), criado: antigo ? antigo.criado : Date.now(),
    nome, slug: texto(e.slug, 80).toLowerCase().replace(/[^a-z0-9-]/g, ""), imagem: /^(https:\/\/|\/)[^\s"'<>]+$/.test(String(e.imagem || "").trim()) ? String(e.imagem).trim().slice(0, 300) : "",
    descricao: texto(e.descricao, 200), preco: inteiro(e.preco, 1, 1e6), estoque: inteiro(e.estoque, 0, 1e5), limite: inteiro(e.limite, 0, 1000),
    prazo: inteiro(e.prazo, 1, 90) || PRAZO_PADRAO, ordem: inteiro(e.ordem, -1000, 1000), ativo: e.ativo !== false
  };
}

function limparSorteio(e, antigo) {
  const premio = e.premio || {};
  const tipo = premio.tipo === "cubos" ? "cubos" : "nft";
  const nome = texto(premio.nome, 80) || (tipo === "cubos" ? `${fmt(inteiro(premio.cubos, 1, 1e6))} Cubos` : "");
  const inicio = Number(e.inicio) || Date.now(), fim = Number(e.fim) || 0;
  if (!nome || fim <= inicio) return null;
  const vendido = antigo && antigo.temBilhetes;
  return {
    ...(antigo || {}), id: antigo ? antigo.id : novoId(), criado: antigo ? antigo.criado : Date.now(), status: antigo ? antigo.status : "aberto",
    premio: { tipo, nome, slug: tipo === "nft" ? texto(premio.slug, 80).toLowerCase().replace(/[^a-z0-9-]/g, "") : "", imagem: /^(https:\/\/|\/)[^\s"'<>]+$/.test(String(premio.imagem || "").trim()) ? String(premio.imagem).trim().slice(0, 300) : "", cubos: tipo === "cubos" ? inteiro(premio.cubos, 1, 1e6) : 0, valor: texto(premio.valor, 30) },
    preco: vendido ? antigo.preco : inteiro(e.preco, 1, 1e6), maxPorPessoa: inteiro(e.maxPorPessoa, 0, 10000), minimo: inteiro(e.minimo, 0, 1e6), prazo: inteiro(e.prazo, 1, 90) || PRAZO_PADRAO,
    inicio, fim
  };
}

export async function adminRecompensas(corpo) {
  const acao = String(corpo.acao || "");
  if (acao === "recompensas") {
    const [itens, vendidos, codigos, trocas, sorteios] = await Promise.all([lerHash(K.itens), lerHash(K.vendidos), lerHash(K.codigos), lerHash(K.trocas), todosSorteios()]);
    const cods = [];
    for (const c of Object.values(codigos)) cods.push({ ...c, usos: Number(await redis("SCARD", K.usos(c.codigo))) || 0 });
    const sorts = [];
    for (const s of sorteios.sort((a, b) => b.criado - a.criado).slice(0, 30)) {
      const bil = await lerHash(K.bilhetes(s.id));
      const n = Object.values(bil).map(Number).filter(x => x > 0);
      sorts.push({ ...s, fase: fase(s), total: n.reduce((t, x) => t + x, 0), pessoas: n.length });
    }
    return {
      itens: Object.values(itens).sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.preco - b.preco).map(it => ({ ...it, vendidos: Number(vendidos[it.id]) || 0 })),
      codigos: cods.sort((a, b) => b.criado - a.criado),
      sorteios: sorts,
      trocas: Object.values(trocas).sort((a, b) => b.t - a.t).slice(0, 100),
      renova: Number(await redis("GET", K.renova)) || 0
    };
  }
  if (acao === "recompensas-renova") {
    // data das novas ofertas (só mostra a contagem); vazio tira a contagem
    const ms = Math.floor(Number(corpo.quando) || 0);
    if (!ms) { await redis("DEL", K.renova); return { ok: true, renova: 0 }; }
    const falta = ms - Date.now();
    if (!(falta > 60e3) || falta > 366 * 864e5) throw publico("Escolha uma data no futuro, em até um ano.");
    await redis("SET", K.renova, String(ms), "EX", String(Math.ceil(falta / 1000) + 86400));
    return { ok: true, renova: ms };
  }
  if (acao === "recompensas-item-salvar") {
    const antigo = corpo.item && corpo.item.id ? await lerUm(K.itens, String(corpo.item.id)) : null;
    const it = limparItem(corpo.item || {}, antigo);
    if (!it) throw publico("Coloque o nome do item.");
    await gravar(K.itens, it);
    return { ok: true, item: it };
  }
  if (acao === "recompensas-caixas") {
    if (!(await redis("HLEN", K.caixas))) for (const c of caixasExemplo()) await gravar(K.caixas, c);
    const [caixas, saidos, hist] = await Promise.all([lerHash(K.caixas), lerHash(K.caixaSaidos), lerHash(K.caixaHist)]);
    return {
      caixas: Object.values(caixas).sort((a, b) => (a.ordem || 0) - (b.ordem || 0)).map(c => ({ ...c, premios: c.premios.map(p => ({ ...p, saiu: Number(saidos[p.id]) || 0 })) })),
      abertas: Object.values(hist).sort((a, b) => b.escolhidaEm - a.escolhidaEm).slice(0, 100),
      sorteNivel: SORTE_NIVEL
    };
  }
  if (acao === "recompensas-caixa-salvar") {
    const antigo = corpo.caixa && corpo.caixa.id ? await lerUm(K.caixas, String(corpo.caixa.id)) : null;
    const c = limparCaixa(corpo.caixa || {}, antigo);
    if (!c) throw publico("Coloque o nome da caixa.");
    if (c.ativo && !c.premios.some(p => p.peso > 0)) throw publico("Cadastre pelo menos um prêmio com chance antes de ligar a caixa.");
    await gravar(K.caixas, c);
    return { ok: true, caixa: c };
  }
  // caixa nova: começa desligada, com 4 prêmios de exemplo (um de cada raridade), no fim da lista
  if (acao === "recompensas-caixa-nova") {
    const caixas = Object.values(await lerHash(K.caixas));
    if (caixas.length >= 20) throw publico("Já tem 20 caixas. Apague alguma antes de criar outra.");
    const ordem = Math.min(1000, caixas.reduce((m, c) => Math.max(m, c.ordem || 0), 0) + 1);
    const pr = (cubos, peso) => ({ id: novoId() + Math.random().toString(36).slice(2, 5), tipo: "cubos", nome: `${fmt(cubos)} Cubos`, cubos, slug: "", imagem: "", peso, estoque: 0 });
    const c = { id: novoId(), nome: "Nova caixa", preco: 600, cor: "neon", descricao: "", ordem, prazo: PRAZO_PADRAO, ativo: false,
      premios: [pr(200, 55), pr(400, 28), pr(800, 13), pr(1600, 4)] };
    await gravar(K.caixas, c);
    return { ok: true, caixa: c };
  }
  // apagar caixa: as aberturas já feitas continuam no histórico; precisa sobrar pelo menos uma (senão as de exemplo voltariam)
  if (acao === "recompensas-caixa-apagar") {
    const cid = String(corpo.id || "");
    if (!/^[a-z0-9-]{1,30}$/.test(cid) || !(await lerUm(K.caixas, cid))) throw publico("Caixa não encontrada.");
    if ((await redis("HLEN", K.caixas)) <= 1) throw publico("Precisa ficar pelo menos uma caixa. Para esconder do site, desmarque Mostrar no site.");
    await redis("HDEL", K.caixas, cid);
    return { ok: true };
  }
  if (acao === "recompensas-caixa-entregue") {
    const t = await lerUm(K.caixaHist, String(corpo.id || ""));
    if (!t) throw publico("Caixa não encontrada.");
    t.entregue = !!corpo.entregue; await gravar(K.caixaHist, t);
    return { ok: true };
  }
  if (acao === "recompensas-item-apagar") { await redis("HDEL", K.itens, String(corpo.id || "")); await redis("HDEL", K.esgotou, String(corpo.id || "")); return { ok: true }; }
  if (acao === "recompensas-troca-entregue") {
    const t = await lerUm(K.trocas, String(corpo.id || ""));
    if (!t) throw publico("Troca não encontrada.");
    t.entregue = !!corpo.entregue; await gravar(K.trocas, t);
    return { ok: true };
  }
  if (acao === "recompensas-codigo-salvar") {
    const cod = limparCodigo(corpo.codigo);
    if (cod.length < 3) throw publico("O código precisa ter pelo menos 3 letras ou números.");
    const antigo = await lerUm(K.codigos, cod);
    const c = { codigo: cod, cubos: inteiro(corpo.cubos, 1, 1e6), maxUsos: inteiro(corpo.maxUsos, 0, 1e6), validade: Number(corpo.validade) || 0, motivo: texto(corpo.motivo, 80), desligado: !!corpo.desligado, criado: antigo ? antigo.criado : Date.now() };
    await gravar(K.codigos, c, cod);
    return { ok: true, codigo: c };
  }
  if (acao === "recompensas-codigo-apagar") { const cod = limparCodigo(corpo.codigo); await redis("HDEL", K.codigos, cod); return { ok: true }; }
  if (acao === "recompensas-sorteio-salvar") {
    const e = corpo.sorteio || {};
    let antigo = e.id ? await lerUm(K.sorteios, String(e.id)) : null;
    if (antigo && antigo.status !== "aberto") throw publico("Esse sorteio já terminou e não pode mais ser mudado.");
    if (antigo) antigo.temBilhetes = (await redis("HLEN", K.bilhetes(antigo.id))) > 0;
    const s = limparSorteio(e, antigo);
    if (!s) throw publico("Confira o prêmio e as datas (o fim precisa ser depois do início).");
    delete s.temBilhetes;
    await gravar(K.sorteios, s);
    return { ok: true, sorteio: s };
  }
  if (acao === "recompensas-sorteio-sortear") {
    const s = await lerUm(K.sorteios, String(corpo.id || ""));
    if (!s || s.status !== "aberto") throw publico("Esse sorteio não está aberto.");
    s.fim = Math.min(s.fim, Date.now()); s.inicio = Math.min(s.inicio, s.fim - 1);
    await gravar(K.sorteios, s);
    return { ok: true, sorteio: await sortear(s, true) };
  }
  if (acao === "recompensas-sorteio-cancelar") {
    // devolve os Cubos de todos os bilhetes e encerra o sorteio sem vencedor
    const s = await lerUm(K.sorteios, String(corpo.id || ""));
    if (!s || s.status !== "aberto") throw publico("Só dá para cancelar um sorteio aberto.");
    return { ok: true, devolvidos: await cancelarSorteio(s, "admin") };
  }
  throw publico("Ação inválida.");
}
