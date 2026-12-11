// CUBINHOS — programa de fidelidade da NFT-SE (fase 1: saldo, nível e extrato)
//
// Regra: cada R$ 1 de compra vira 1 Cubinho (arredonda para baixo, por venda).
// Os Cubinhos das compras NÃO ficam gravados à parte: saem na hora das vendas do Finanças
// (financas:registros). Assim, se uma venda for editada ou apagada, o saldo acompanha sozinho.
//
// Como uma venda chega a uma pessoa: no Finanças o comprador é só um nome escrito.
// O admin liga cada nome a uma conta do Discord uma vez só (cubinhos:vinculos), e daí em diante
// toda venda com aquele nome (antigas e novas) conta para essa conta.
//
// Bônus e ajustes feitos pelo admin (ex.: Cubinho Dourado de boas-vindas) ficam em
// cubinhos:mov:<discordId>, um hash id -> { id, t, cubinhos, dourados, motivo }.
// As Recompensas (lib/recompensas.js) também lançam aqui, com um "tipo": troca e bilhete (negativos),
// codigo, premio e reembolso (positivos). Sem tipo = bônus do admin.

import { redis } from "./redis.js";

// Nível = total já comprado (em R$), desde sempre. Só sobe: gastar Cubinhos não baixa o nível.
export const NIVEIS = [
  // 08/12/2026: trocou os metais (Ferro…Holográfico, depois Bronze…Diamante) por títulos de colecionador.
  // 11/12/2026: nomes trocados (os ids continuam os mesmos, para não mexer em nada salvo):
  // Explorador(a) = ainda não comprou; Entusiasta = a partir da 1ª compra (qualquer valor).
  { id: "curioso", nome: "Explorador(a)", min: 0 },
  { id: "iniciante", nome: "Entusiasta", min: 0.01 },
  { id: "colecionador", nome: "Colecionador(a)", min: 500 },
  { id: "curador", nome: "Especialista", min: 1000 },
  { id: "mestre", nome: "Referência", min: 1500 },
  { id: "lenda", nome: "Lenda", min: 2000 }
];

export const CHAVE_VINCULOS = "cubinhos:vinculos";   // hash nome normalizado -> { id, nick }
export const chaveMov = id => "cubinhos:mov:" + id;
const CHAVE_FINANCAS = "financas:registros";

export const normalizarNome = n => String(n || "").normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");
export const idDiscordValido = id => /^\d{5,25}$/.test(String(id || ""));
const cubinhosDaVenda = valor => Math.max(0, Math.floor(Number(valor) || 0));

export function nivelDe(total) {
  let i = 0;
  NIVEIS.forEach((n, j) => { if (total >= n.min) i = j; });
  const atual = NIVEIS[i], proximo = NIVEIS[i + 1] || null;
  return { ...atual, indice: i, proximo: proximo ? { ...proximo, falta: Math.max(0, Math.round((proximo.min - total) * 100) / 100) } : null };
}

async function lerHash(chave) {
  const bruto = (await redis("HGETALL", chave)) || [];
  const lista = [];
  for (let i = 1; i < bruto.length; i += 2) { try { lista.push(JSON.parse(bruto[i])); } catch {} }
  return lista;
}

export async function lerVendas() {
  return (await lerHash(CHAVE_FINANCAS)).filter(r => r && r.tipo === "venda");
}

export async function lerVinculos() {
  const bruto = (await redis("HGETALL", CHAVE_VINCULOS)) || [];
  const mapa = {};
  for (let i = 0; i < bruto.length; i += 2) { try { mapa[bruto[i]] = JSON.parse(bruto[i + 1]); } catch {} }
  return mapa;
}

export async function lerMovimentos(id) {
  return (await lerHash(chaveMov(id))).sort((a, b) => (b.t || 0) - (a.t || 0));
}

// Conta de uma pessoa: saldo, Cubinhos Dourados, total comprado, nível e extrato (mais novo primeiro).
// vendas/vinculos podem vir prontos (o admin calcula várias contas de uma vez).
export async function contaCubinhos(id, vendas, vinculos) {
  vendas = vendas || await lerVendas();
  vinculos = vinculos || await lerVinculos();
  const nomes = new Set(Object.entries(vinculos).filter(([, v]) => v && String(v.id) === String(id)).map(([n]) => n));
  // venda paga no site já vem com o Discord de quem comprou; as do Finanças à mão, pelo nome ligado
  const minhas = vendas.filter(v => v.discordId ? String(v.discordId) === String(id) : nomes.has(normalizarNome(v.comprador)));
  const movs = await lerMovimentos(id);
  const totalGasto = Math.round(minhas.reduce((s, v) => s + (Number(v.valor) || 0), 0) * 100) / 100;
  const extrato = [
    ...minhas.map(v => ({ tipo: "compra", chave: "c" + (v.id || v.pedido || v.data + "-" + v.valor), data: v.data, t: Number(v.criadoEm) || Date.parse(v.data + "T12:00:00-03:00") || 0, descricao: v.descricao || "Compra", valor: Number(v.valor) || 0, cubinhos: cubinhosDaVenda(v.valor), dourados: 0 })),
    ...movs.map(m => ({ tipo: m.tipo || "bonus", chave: "b" + (m.t || 0), data: new Date((m.t || 0) - 3 * 3600e3).toISOString().slice(0, 10), t: m.t || 0, descricao: m.motivo || "Bônus", cubinhos: m.cubinhos || 0, dourados: m.dourados || 0, id: m.id }))
  ].sort((a, b) => b.t - a.t);
  const saldo = extrato.reduce((s, x) => s + x.cubinhos, 0);
  const dourados = extrato.reduce((s, x) => s + x.dourados, 0);
  return { saldo, dourados, totalGasto, compras: minhas.length, nivel: nivelDe(totalGasto), extrato, niveis: NIVEIS };
}
