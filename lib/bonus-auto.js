// BÔNUS AUTOMÁTICOS DE CUBOS
//
// Quando a pessoa logada abre os Cubos ou as Recompensas, o site confere (no máximo a cada
// 10 min por pessoa) o que ela tem no Discord e dá, UMA vez só, cada bônus que ainda não ganhou:
//   - entrou no site com o Discord ............ +40
//   - tem o cargo de verificado (VERIFY_ROLE_IDS) +40
//   - tem o cargo "convidado" .................. +20
//   - impulsiona o servidor .................... +40 por mês de impulso (no início e a cada mês fechado)
//
// "Uma vez só" fica no hash cubinhos:auto:<discordId> (HSETNX): se o admin desfizer um bônus,
// ele não volta sozinho. O lançamento vai para o mesmo extrato dos outros bônus.

import crypto from "node:crypto";
import { redis } from "./redis.js";
import { chaveMov, idDiscordValido } from "./cubinhos.js";

const API = "https://discord.com/api/v10";
export const BONUS_AUTO = { login: 40, verificado: 40, convidado: 20, impulso: 40 };
const NOME_CONVIDADO = "convidado";
const MES_MS = 30 * 24 * 3600e3;
// Meses de impulso só contam a partir do lançamento dos bônus (sem pagar meses antigos de uma vez).
const INICIO_IMPULSO = Date.parse("2026-12-08T00:00:00-03:00");
const K = {
  feitos: id => "cubinhos:auto:" + id,              // chave do bônus -> quando foi dado
  checado: id => "cubinhos:auto-checado:" + id,     // trava de 10 min por pessoa
  cargoConvidado: "cubinhos:auto:cargo-convidado"   // id do cargo "convidado" (guardado 1 h)
};

const novoId = () => Date.now().toString(36) + crypto.randomBytes(3).toString("hex");
const listaEnv = n => String(process.env[n] || "").split(",").map(s => s.trim()).filter(Boolean);

async function discord(caminho) {
  const token = process.env.DISCORD_TOKEN;
  if (!token) return null;
  const r = await fetch(API + caminho, { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  return r.json();
}

// Acha o cargo pelo nome (sem ligar para maiúsculas/acentos). Guarda por 1 h para não perguntar sempre.
async function idCargoConvidado(guildId) {
  const guardado = await redis("GET", K.cargoConvidado);
  if (guardado) return guardado === "-" ? null : guardado;
  const cargos = await discord(`/guilds/${guildId}/roles`);
  if (!Array.isArray(cargos)) return null;
  const limpa = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
  const achado = cargos.find(c => limpa(c.name) === NOME_CONVIDADO);
  await redis("SET", K.cargoConvidado, achado ? achado.id : "-", "EX", 3600);
  return achado ? achado.id : null;
}

// Lista do que a pessoa merece hoje: [{ chave, cubinhos, motivo }]
export function bonusDevidos(membro, idsVerificado, idConvidado, agora = Date.now()) {
  const devidos = [{ chave: "login", cubinhos: BONUS_AUTO.login, motivo: "Boas-vindas: entrou com o Discord" }];
  if (!membro) return devidos;
  const cargos = new Set(membro.roles || []);
  if (idsVerificado.some(r => cargos.has(r)))
    devidos.push({ chave: "verificado", cubinhos: BONUS_AUTO.verificado, motivo: "Verificação no Discord" });
  if (idConvidado && cargos.has(idConvidado))
    devidos.push({ chave: "convidado", cubinhos: BONUS_AUTO.convidado, motivo: "Membro convidado" });
  const desde = Date.parse(membro.premium_since || "");
  if (desde && desde <= agora) {
    const inicio = Math.max(desde, INICIO_IMPULSO);
    const meses = Math.max(0, Math.floor((agora - inicio) / MES_MS));   // 0 = acabou de impulsionar
    const marca = Math.floor(desde / 1000).toString(36);  // um impulso novo começa a contagem de novo
    for (let n = 0; n <= meses; n++)
      devidos.push({ chave: `imp${marca}m${n}`, cubinhos: BONUS_AUTO.impulso, motivo: `Impulso no servidor (${n + 1}º mês)` });
  }
  return devidos;
}

/** Dá os bônus que faltam. Nunca derruba a página: qualquer falha só vai para o log. */
export async function bonusAutomaticos(discordId, { forcar = false } = {}) {
  try {
    const id = String(discordId || "");
    if (!idDiscordValido(id)) return [];
    if (!forcar) {
      const livre = await redis("SET", K.checado(id), "1", "NX", "EX", 600);
      if (livre !== "OK") return [];
    }
    const guildId = process.env.DISCORD_GUILD_ID;
    let membro = null, idConvidado = null;
    if (guildId) {
      membro = await discord(`/guilds/${guildId}/members/${id}`);
      if (membro) idConvidado = await idCargoConvidado(guildId);
    }
    const dados = [];
    for (const b of bonusDevidos(membro, listaEnv("VERIFY_ROLE_IDS"), idConvidado)) {
      const ganhou = await redis("HSETNX", K.feitos(id), b.chave, String(Date.now()));
      if (Number(ganhou) !== 1) continue;
      // t diferente para cada um: o extrato e o aviso de "Cubos ganhos" identificam o lançamento pelo t
      const mov = { id: novoId(), t: Date.now() + dados.length, cubinhos: b.cubinhos, dourados: 0, motivo: b.motivo, auto: b.chave };
      await redis("HSET", chaveMov(id), mov.id, JSON.stringify(mov));
      dados.push(mov);
    }
    return dados;
  } catch (e) {
    console.error("[bonus-auto]", e);
    return [];
  }
}
