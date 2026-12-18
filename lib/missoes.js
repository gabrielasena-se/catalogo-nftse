// MISSÕES — tarefas simples que valem Cubos uma vez só por conta (bloco "Missões" de Recompensas).
//
// Decidido em 17/12/2026: conectar a carteira 20, salvar 1 visual 10, ter 5 favoritos 10 e as oito do passeio pelo site, 5 cada.
// Depois (17/12): depoimento aprovado 10, primeira compra 30, primeiro bilhete de sorteio 5 e abrir uma Caixa Misteriosa de
// cada raridade (Comum 5, Rara 10, Épica 15, Lendária 20). As de caixa e bilhete pagam menos do que custam: não viram lucro.
// As de check-in contam dias SEGUIDOS: pular um dia recomeça a contagem, mas quem já alcançou a meta não a perde.
// O navegador só diz QUAL missão quer receber: se ela foi cumprida, quem confere é o servidor, no banco.
// Exceção: as de passeio ("passeio: true") só o navegador sabe que a pessoa viu. Ele avisa (marcarPasseio) e o servidor anota
// uma vez por conta. Dá para avisar sem ter olhado, por isso valem pouco e nunca devem valer mais do que isto.
//
// "Uma vez só" fica no mesmo hash dos bônus automáticos (cubinhos:auto:<discordId>, HSETNX): desfazer a missão
// (tirar a carteira, apagar o visual) e refazer não paga de novo, e um lançamento apagado pelo admin não volta.
// Cada carteira também vale uma vez só, mesmo usada em várias contas (guardada como código embaralhado, por 400 dias).

import crypto from "node:crypto";
import { redis } from "./redis.js";
import { chaveMov, idDiscordValido, lerVendas, lerVinculos, vendasDaPessoa } from "./cubinhos.js";

export const MISSOES = [
  { id: "site", cubos: 5, meta: 1, motivo: "Missão: acessar o site" },
  { id: "servidor", cubos: 5, meta: 1, motivo: "Missão: entrar no servidor do Discord" },
  { id: "checkin1", cubos: 5, meta: 1, dias: true, motivo: "Missão: primeiro check-in" },
  { id: "verificacao", cubos: 5, meta: 1, motivo: "Missão: verificar o nick do Habbo" },
  { id: "visuais", cubos: 5, meta: 1, passeio: true, motivo: "Missão: explorar os Visuais" },
  { id: "quarto", cubos: 5, meta: 1, passeio: true, motivo: "Missão: experimentar o Simulador de Quarto" },
  { id: "efeitos", cubos: 5, meta: 1, passeio: true, motivo: "Missão: testar um efeito" },
  { id: "baloes", cubos: 5, meta: 1, passeio: true, motivo: "Missão: testar um balão de fala" },
  { id: "sacola", cubos: 5, meta: 1, motivo: "Missão: adicionar um item à sacola" },
  { id: "carteira", cubos: 20, meta: 1, motivo: "Missão: conectar a carteira" },
  { id: "visual", cubos: 10, meta: 1, motivo: "Missão: salvar um visual" },
  { id: "favoritos", cubos: 10, meta: 5, motivo: "Missão: favoritar 5 itens" },
  { id: "depoimento", cubos: 10, meta: 1, motivo: "Missão: deixar um depoimento" },
  { id: "compra", cubos: 30, meta: 1, motivo: "Missão: primeira compra" },
  { id: "bilhete", cubos: 5, meta: 1, motivo: "Missão: comprar um bilhete de sorteio" },
  { id: "caixacomum", cubos: 5, meta: 1, caixa: "comum", motivo: "Missão: abrir uma Caixa Comum" },
  { id: "caixarara", cubos: 10, meta: 1, caixa: "rara", motivo: "Missão: abrir uma Caixa Rara" },
  { id: "caixaepica", cubos: 15, meta: 1, caixa: "epica", motivo: "Missão: abrir uma Caixa Épica" },
  { id: "caixalendaria", cubos: 20, meta: 1, caixa: "lendaria", motivo: "Missão: abrir uma Caixa Lendária" },
  { id: "checkin5", cubos: 5, meta: 5, dias: true, motivo: "Missão: 5 dias seguidos de check-in" },
  { id: "checkin10", cubos: 10, meta: 10, dias: true, motivo: "Missão: 10 dias seguidos de check-in" },
  { id: "checkin20", cubos: 20, meta: 20, dias: true, motivo: "Missão: 20 dias seguidos de check-in" },
  { id: "checkin30", cubos: 30, meta: 30, dias: true, motivo: "Missão: 30 dias seguidos de check-in" }
];
const K = {
  feitos: id => "cubinhos:auto:" + id,
  carteira: id => "carteira:discord:" + id,
  carteiraUsada: c => "missao:carteira:" + crypto.createHash("sha256").update(c.toLowerCase()).digest("hex")
};
const CARTEIRA_USADA_S = 400 * 86400;
const publico = msg => Object.assign(new Error(msg), { publico: true });
const lerCarteiraSalva = async id => { const c = await redis("GET", K.carteira(id)); return /^0x[0-9a-fA-F]{40}$/.test(String(c || "")) ? c : ""; };

const PROGRESSO = {
  site: () => 1,       // só quem entrou com o Discord chega aqui
  servidor: () => 1,   // o login só abre para quem está no servidor (api/login-discord.js), e _sessao.js confere todo dia
  verificacao: async id => (await redis("HGET", K.feitos(id), "verificado")) ? 1 : 0,   // anotado por bonus-auto.js, que lê o cargo no Discord
  sacola: id => redis("SCARD", "sacola:discord:" + id),
  carteira: async id => (await lerCarteiraSalva(id)) ? 1 : 0,
  visual: id => redis("HLEN", "visuais:discord:" + id),
  favoritos: id => redis("SCARD", "favoritos:discord:" + id),
  // depoimento: marcado quando o admin aprova (api/admin.js); os aprovados antes disso, pela lista da página
  depoimento: async id => (await redis("HGET", K.feitos(id), "depoimento")) ? 1
    : (lerJSON(await redis("GET", "site:depoimentos")) || []).some(d => d && String(d.de) === id) ? 1 : 0,
  compra: async id => vendasDaPessoa(id, await lerVendas(), await lerVinculos()).length ? 1 : 0,
  bilhete: async (id, ctx) => (await movimentos(id, ctx)).some(m => m.tipo === "bilhete" && m.cubinhos < 0) ? 1 : 0
};
const lerJSON = t => { try { return JSON.parse(t); } catch { return null; } };
// extrato de Cubos, lido uma vez por consulta (bilhete e as quatro caixas usam o mesmo)
function movimentos(id, ctx = {}) {
  if (!ctx.movs) ctx.movs = redis("HVALS", chaveMov(id)).then(l => (l || []).map(lerJSON).filter(m => m && typeof m === "object"));
  return ctx.movs;
}
// Caixa Misteriosa: a raridade vem da cor da caixa (a mesma conta da página: neon/roxo = Comum, azul = Rara, rosa = Épica,
// dourado = Lendária). A abertura guarda a cor; as antigas, sem ela, procuram a caixa no cadastro.
const KIT_DA_COR = { neon: "comum", roxo: "comum", azul: "rara", rosa: "epica", dourado: "lendaria" };
async function caixasAbertas(id, ctx = {}) {
  if (!ctx.kits) ctx.kits = (async () => {
    const aberturas = (await movimentos(id, ctx)).filter(m => m.tipo === "caixa" && m.cubinhos < 0);
    const semCor = [...new Set(aberturas.filter(m => !m.cor && typeof m.caixa === "string").map(m => m.caixa))].slice(0, 20);
    const cadastro = semCor.length ? await redis("HMGET", "recompensas:caixas", ...semCor) : [];
    const corDe = Object.fromEntries(semCor.map((c, i) => [c, (lerJSON(cadastro[i]) || {}).cor]));
    return new Set(aberturas.map(m => KIT_DA_COR[m.cor || corDe[m.caixa]] || "comum"));
  })();
  return ctx.kits;
}
// Dias seguidos de check-in: { agora: a sequência em andamento (ainda vale se o último foi ontem), melhor: a maior que a pessoa já fez }.
// Cada check-in é um movimento com id ck-AAAA-MM-DD, um por dia, com a data do servidor no horário de Brasília (lib/checkin.js).
const DIA_MS = 864e5, FUSO_MS = 3 * 3600e3;
async function sequencias(id) {
  const dias = ((await redis("HKEYS", chaveMov(id))) || []).filter(c => /^ck-\d{4}-\d{2}-\d{2}$/.test(c))
    .map(c => Date.parse(c.slice(3)) / DIA_MS).filter(Number.isInteger).sort((a, b) => a - b);
  let seguidos = 0, melhor = 0;
  dias.forEach((d, i) => { seguidos = i && d === dias[i - 1] + 1 ? seguidos + 1 : 1; melhor = Math.max(melhor, seguidos); });
  const hoje = Math.floor((Date.now() - FUSO_MS) / DIA_MS);
  return { agora: dias.length && dias[dias.length - 1] >= hoje - 1 ? seguidos : 0, melhor };
}
const diasDaMissao = (s, meta) => s.melhor >= meta ? meta : s.agora;

// ctx: o que já foi lido nesta consulta (sequências, extrato), para não ler de novo a cada missão
async function progresso(id, missao, ctx = {}) {
  const n = missao.dias ? diasDaMissao(ctx.seq || (ctx.seq = await sequencias(id)), missao.meta)
    : missao.passeio ? ((await redis("HGET", K.feitos(id), "passeio-" + missao.id)) ? 1 : 0)
    : missao.caixa ? ((await caixasAbertas(id, ctx)).has(missao.caixa) ? 1 : 0)
    : await PROGRESSO[missao.id](id, ctx);
  return Math.min(missao.meta, Number(n) || 0);
}

/** Passeios que a pessoa ainda não fez: o navegador só avisa destes. */
export async function passeiosQueFaltam(discordId) {
  const id = String(discordId), ms = MISSOES.filter(m => m.passeio);
  if (!idDiscordValido(id)) return [];
  const feitos = await redis("HMGET", K.feitos(id), ...ms.map(m => "passeio-" + m.id));
  return ms.filter((m, i) => !feitos[i]).map(m => m.id);
}

/** Anota que a pessoa viu aquela parte do site. Não paga nada: os Cubos saem no Receber. */
export async function marcarPasseio(discordId, qual) {
  const id = String(discordId), m = MISSOES.find(x => x.passeio && x.id === qual);
  if (!idDiscordValido(id)) throw publico("Entre de novo com o Discord para fazer as missões.");
  if (!m) throw publico("Missão não encontrada.");
  const nova = Number(await redis("HSETNX", K.feitos(id), "passeio-" + m.id, String(Date.now()))) === 1;
  return { concluida: nova, cubos: m.cubos };
}

/** [{ id, cubos, meta, feito: quanto já fez, recebida }] na ordem da tela. */
export async function estadoMissoes(discordId) {
  const id = String(discordId);
  if (!idDiscordValido(id)) return null;
  const pagas = await redis("HMGET", K.feitos(id), ...MISSOES.map(m => "missao-" + m.id));
  const ctx = { seq: await sequencias(id) };
  return Promise.all(MISSOES.map(async (m, i) => {
    const recebida = !!pagas[i];
    return { id: m.id, cubos: m.cubos, meta: m.meta, feito: recebida ? m.meta : await progresso(id, m, ctx), recebida };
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
