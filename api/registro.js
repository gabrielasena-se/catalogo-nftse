// REGISTRO DE ACESSOS + AVISO NO DISCORD
//
// POST /api/registro  { pagina, titulo }          (sessão do Discord)
//   Guarda "quem abriu qual página e quando" e avisa no canal do Discord pelo
//   webhook: entrada:true = a pessoa acabou de abrir o site; senão, abriu outra página.
// POST /api/registro  { acao:"listar" }  (sessão + cargo Administrador, veja _admin.js)
//   Devolve os acessos mais recentes, para o painel de admin.
// POST /api/registro  { acao:"previa", evento, id }   (SEM sessão: visitante da prévia)
//   Conta um passo do funil da prévia (lib/funil.js): previa, convite, servidor ou login.
//
// POST /api/registro  { acao:"avaliacao", texto }   (sessão do Discord)
//   Avaliação da pessoa para a página inicial; espera a aprovação do admin (lib/avaliacoes.js).
//
// Variáveis de ambiente: UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN,
// ADMIN_SECRET e DISCORD_WEBHOOK_URL (endereço do webhook do canal de avisos;
// sem ele, o site só registra e não avisa).

import { exigirSessao } from "./_sessao.js";
import { ehAdmin } from "./_admin.js";
import { registrarFunil, EVENTOS_PREVIA } from "../lib/funil.js";
import { dentroDoLimite } from "../lib/limite.js";
import { enviarAvaliacao } from "../lib/avaliacoes.js";

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const WEBHOOK = process.env.DISCORD_WEBHOOK_URL || "";

const CHAVE_LOG = "acessos:log";      // lista, o mais novo primeiro
const MAX_REGISTROS = 5000;           // guarda só os mais recentes
const DIAS_GUARDADOS = 30;

async function redis(...args) {
  const r = await fetch(REDIS_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
    body: JSON.stringify(args)
  });
  const dados = await r.json();
  return dados.result;
}

const limpar = (t, max) => String(t || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);

// entrada: a pessoa acabou de abrir o site; senão, só abriu outra página dentro dele.
async function avisarDiscord(sessao, titulo, entrada) {
  if (!WEBHOOK) return;
  const nick = (limpar(sessao.habboName, 40) || "Alguém").replace(/[*_`~|>]/g, "");
  const pagina = titulo.replace(/[*_`~|>]/g, "");
  const texto = entrada
    ? `🟣 **${nick}** (<@${sessao.discordUserId}>) acabou de entrar no catálogo — ${pagina}`
    : `📄 **${nick}** abriu: ${pagina}`;
  await mandarNoDiscord(texto);
}

async function mandarNoDiscord(texto) {
  if (!WEBHOOK) return;
  try {
    await fetch(WEBHOOK, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "Catálogo NFT-SE",
        content: texto,
        // mostra a menção sem notificar a pessoa
        allowed_mentions: { parse: [] }
      })
    });
  } catch {
    // Se o Discord falhar, o acesso continua registrado normalmente.
  }
}

export default async function handler(req, res) {
  // Funil da prévia (visitantes sem login): { acao:"previa", evento, id } — não exige sessão
  const corpoPrevia = req.body || {};
  if (req.method === "POST" && corpoPrevia.acao === "previa") {
    const evento = String(corpoPrevia.evento || "");
    const id = String(corpoPrevia.id || "");
    if (!EVENTOS_PREVIA.includes(evento) || !/^[a-z0-9]{8,32}$/.test(id)) return res.status(400).json({ erro: "Evento inválido." });
    if (!(await dentroDoLimite(req, "previa", { max: 30, segundos: 60 }))) return res.status(429).json({ erro: "Muitas requisições." });
    try { await registrarFunil(evento, id); } catch (erro) { console.error("[registro] funil:", erro); }
    return res.status(204).end();
  }

  const sessao = await exigirSessao(req, res);
  if (!sessao) return;
  if (req.method !== "POST") return res.status(405).json({ erro: "Método não permitido." });

  const corpo = req.body || {};

  // Avaliação enviada pela pessoa (página inicial): fica esperando aprovação no admin
  if (corpo.acao === "avaliacao") {
    if (!(await dentroDoLimite(req, "avaliacao", { max: 5, segundos: 3600 }))) return res.status(429).json({ erro: "Você já enviou algumas vezes agora há pouco. Tente de novo mais tarde." });
    try {
      const { nova, trocou } = await enviarAvaliacao(sessao, corpo.texto);
      if (!trocou) await mandarNoDiscord(`💬 **${nova.nick.replace(/[*_`~|>]/g, "")}** (<@${nova.de}>) enviou uma avaliação. Ela espera a sua aprovação no admin, aba Depoimentos.`);
      return res.status(200).json({ ok: true, trocou });
    } catch (e) {
      if (e.publico) return res.status(400).json({ erro: e.message });
      console.error("[registro] avaliação:", e);
      return res.status(500).json({ erro: "Não consegui enviar agora. Tente de novo em instantes." });
    }
  }

  // Lista para o painel de admin
  if (corpo.acao === "listar") {
    if (!(await ehAdmin(sessao, corpo.adminSecret))) {
      return res.status(403).json({ erro: "Só quem tem o cargo Administrador no Discord pode ver isto." });
    }
    const brutos = await redis("LRANGE", CHAVE_LOG, 0, 999);
    const limite = Date.now() - DIAS_GUARDADOS * 864e5;
    const acessos = (Array.isArray(brutos) ? brutos : [])
      .map(b => { try { return JSON.parse(b); } catch { return null; } })
      .filter(a => a && a.t >= limite);
    return res.status(200).json({ acessos });
  }

  // Apaga uma visita do registro (ex.: a própria dona testando): os acessos daquela pessoa
  // entre "de" e "ate" (ms). Some da lista de Acessos e dos números do Painel.
  if (corpo.acao === "apagar") {
    if (!(await ehAdmin(sessao, corpo.adminSecret))) {
      return res.status(403).json({ erro: "Só quem tem o cargo Administrador no Discord pode fazer isto." });
    }
    // uma visita ({ id, de, ate }) ou várias de uma vez ({ visitas: [{ id, de, ate }, ...] })
    const lista = (Array.isArray(corpo.visitas) ? corpo.visitas : [corpo]).slice(0, 300)
      .map(v => ({ id: String(v.id || ""), de: Number(v.de), ate: Number(v.ate) }));
    if (!lista.length || lista.some(v => !/^\d{5,25}$/.test(v.id) || !isFinite(v.de) || !isFinite(v.ate) || v.ate < v.de))
      return res.status(400).json({ erro: "Visita inválida." });
    const brutos = await redis("LRANGE", CHAVE_LOG, 0, MAX_REGISTROS - 1);
    let apagados = 0;
    for (const b of Array.isArray(brutos) ? brutos : []) {
      let a; try { a = JSON.parse(b); } catch { continue; }
      if (a && lista.some(v => String(a.id) === v.id && a.t >= v.de && a.t <= v.ate)) apagados += (await redis("LREM", CHAVE_LOG, 1, b)) || 0;
    }
    return res.status(200).json({ ok: true, apagados });
  }

  // Registro de uma página aberta
  const pagina = limpar(corpo.pagina, 120) || "catálogo";
  const titulo = limpar(corpo.titulo, 120) || pagina;
  const registro = {
    t: Date.now(),
    id: String(sessao.discordUserId),
    nick: limpar(sessao.habboName, 40),
    pagina, titulo
  };
  await redis("LPUSH", CHAVE_LOG, JSON.stringify(registro));
  await redis("LTRIM", CHAVE_LOG, 0, MAX_REGISTROS - 1);

  // Aviso em tempo real: a entrada no site e cada página aberta depois dela.
  await avisarDiscord(sessao, titulo, corpo.entrada === true);

  return res.status(200).json({ ok: true });
}
