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
//
// VALIDADE (decidida em 17/12/2026): cada ganho de Cubos vale 365 dias, contados da data em que foi recebido,
// e os gastos descontam sempre os mais antigos primeiro. Nada disso é gravado: aplicarValidade() refaz a conta
// a cada leitura, do mesmo jeito que o saldo. O texto para quem usa está em public/regras-cubos.html.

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

export const VALIDADE_DIAS = 365;
// Cubos recebidos antes deste dia (compras antigas) contam a partir dele, para ninguém começar com Cubos vencidos.
export const INICIO_VALIDADE = Date.parse("2026-12-17T00:00:00-03:00");
const DIA_MS = 864e5, FUSO_MS = 3 * 3600e3;
const diaISO = ms => new Date(ms - FUSO_MS).toISOString().slice(0, 10);
// Vale até o fim do 365º dia, no horário de Brasília: devolve o instante em que os Cubos saem do saldo.
const venceEm = t => {
  const base = Math.max(t || 0, INICIO_VALIDADE);
  return Math.floor((base - FUSO_MS) / DIA_MS) * DIA_MS + FUSO_MS + (VALIDADE_DIAS + 1) * DIA_MS;
};

/**
 * Percorre o extrato do mais antigo para o mais novo, gasta os Cubos mais antigos primeiro e separa o que venceu.
 * Devolve { expirados: linhas negativas para o extrato, vencimentos: [{ dia, cubinhos }] do que ainda está no saldo }.
 * "dia" é o último dia em que dá para usar. Um gasto maior que o disponível (venda apagada, ajuste do admin)
 * fica como dívida e é pago pelos próximos ganhos, então o saldo continua sendo a soma do extrato.
 */
export function aplicarValidade(extrato, agora = Date.now()) {
  // no mesmo instante, o ganho entra antes do gasto
  const linhas = extrato.filter(x => x.cubinhos).sort((a, b) => a.t - b.t || b.cubinhos - a.cubinhos);
  const expirados = [];
  let lotes = [], divida = 0;
  const vencer = ate => {
    for (const l of lotes) if (l.fim <= ate && l.resta > 0) expirados.push({ fim: l.fim, cubinhos: l.resta });
    lotes = lotes.filter(l => l.fim > ate);
  };
  for (const x of linhas) {
    vencer(Math.min(x.t, agora));
    if (x.cubinhos > 0) {
      const paga = Math.min(divida, x.cubinhos);
      divida -= paga;
      if (x.cubinhos > paga) { lotes.push({ fim: venceEm(x.t), resta: x.cubinhos - paga }); lotes.sort((a, b) => a.fim - b.fim); }
    } else {
      let falta = -x.cubinhos;
      for (const l of lotes) { const usa = Math.min(l.resta, falta); l.resta -= usa; falta -= usa; if (!falta) break; }
      lotes = lotes.filter(l => l.resta > 0);
      divida += falta;
    }
  }
  vencer(agora);
  const somar = (lista, chave) => {
    const m = new Map();
    for (const l of lista) m.set(l.fim, (m.get(l.fim) || 0) + l[chave]);
    return [...m].sort((a, b) => a[0] - b[0]);
  };
  return {
    expirados: somar(expirados, "cubinhos").map(([fim, n]) => ({ tipo: "expirado", chave: "x" + fim, data: diaISO(fim - 1), t: fim, descricao: "Cubos expirados", cubinhos: -n, dourados: 0 })),
    vencimentos: somar(lotes, "resta").map(([fim, n]) => ({ dia: diaISO(fim - 1), cubinhos: n }))
  };
}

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

// Compras de uma pessoa: a venda paga no site já vem com o Discord de quem comprou; as do Finanças à mão, pelo nome ligado
export function vendasDaPessoa(id, vendas, vinculos) {
  const nomes = new Set(Object.entries(vinculos || {}).filter(([, v]) => v && String(v.id) === String(id)).map(([n]) => n));
  return (vendas || []).filter(v => v && (v.discordId ? String(v.discordId) === String(id) : nomes.has(normalizarNome(v.comprador))));
}

export async function lerMovimentos(id) {
  return (await lerHash(chaveMov(id))).sort((a, b) => (b.t || 0) - (a.t || 0));
}

// Conta de uma pessoa: saldo, Cubinhos Dourados, total comprado, nível e extrato (mais novo primeiro).
// vendas/vinculos podem vir prontos (o admin calcula várias contas de uma vez).
export async function contaCubinhos(id, vendas, vinculos) {
  vendas = vendas || await lerVendas();
  vinculos = vinculos || await lerVinculos();
  const minhas = vendasDaPessoa(id, vendas, vinculos);
  const movs = await lerMovimentos(id);
  const totalGasto = Math.round(minhas.reduce((s, v) => s + (Number(v.valor) || 0), 0) * 100) / 100;
  const extrato = [
    ...minhas.map(v => ({ tipo: "compra", chave: "c" + (v.id || v.pedido || v.data + "-" + v.valor), data: v.data, t: Number(v.criadoEm) || Date.parse(v.data + "T12:00:00-03:00") || 0, descricao: v.descricao || "Compra", valor: Number(v.valor) || 0, cubinhos: cubinhosDaVenda(v.valor), dourados: 0 })),
    ...movs.map(m => ({ tipo: m.tipo || "bonus", chave: "b" + (m.t || 0), data: new Date((m.t || 0) - 3 * 3600e3).toISOString().slice(0, 10), t: m.t || 0, descricao: m.motivo || "Bônus", cubinhos: m.cubinhos || 0, dourados: m.dourados || 0, id: m.id }))
  ];
  const { expirados, vencimentos } = aplicarValidade(extrato);
  extrato.push(...expirados);
  extrato.sort((a, b) => b.t - a.t);
  const saldo = extrato.reduce((s, x) => s + x.cubinhos, 0);
  const dourados = extrato.reduce((s, x) => s + x.dourados, 0);
  return { saldo, dourados, totalGasto, compras: minhas.length, nivel: nivelDe(totalGasto), extrato, vencimentos, niveis: NIVEIS };
}
