// CHECK-IN DIÁRIO — um toque por dia em Recompensas, e cada dia seguido vale Cubos (Dia 1 a Dia 7).
//
// Decidido em 17/12/2026: a sequência começa no dia em que a pessoa quiser; se ela pular um dia, volta para o
// Dia 1 (o que já ganhou continua dela); depois do Dia 7, começa outra. A sequência inteira soma 20 Cubos.
// O dia é sempre o do servidor, no horário de Brasília: o navegador não manda data nenhuma.
//
// Nada é guardado à parte: cada check-in é um movimento em cubinhos:mov:<discordId> com id fixo (ck-AAAA-MM-DD)
// e o "dia" da sequência dentro. Gravado com HSETNX, existe um por dia, mesmo com dois toques ao mesmo tempo.

import { redis } from "./redis.js";
import { chaveMov, idDiscordValido } from "./cubinhos.js";

export const CUBOS_POR_DIA = [1, 2, 2, 3, 3, 4, 5];
const DIA_MS = 864e5, FUSO_MS = 3 * 3600e3;
const idDoDia = ms => "ck-" + new Date(ms - FUSO_MS).toISOString().slice(0, 10);

async function diaFeito(id, ms) {
  const v = await redis("HGET", chaveMov(id), idDoDia(ms));
  if (!v) return 0;
  try { const d = Number(JSON.parse(v).dia); return d >= 1 && d <= 7 ? d : 0; } catch { return 0; }
}

// dia = posição de hoje na sequência (1 a 7); feito = o de hoje já foi marcado; hoje = AAAA-MM-DD em Brasília
// (o site usa para abrir o pop-up uma vez só por dia)
async function ler(id, agora) {
  const hoje = await diaFeito(id, agora);
  const dia = hoje || (await diaFeito(id, agora - DIA_MS)) % 7 + 1;
  return { dia, feito: !!hoje, cubos: CUBOS_POR_DIA, hoje: idDoDia(agora).slice(3) };
}

export async function estadoCheckin(discordId) {
  const id = String(discordId);
  return idDiscordValido(id) ? ler(id, Date.now()) : null;
}

/** Marca hoje e já credita os Cubos do dia. Repetir no mesmo dia não faz nada. */
export async function fazerCheckin(discordId) {
  const id = String(discordId);
  if (!idDiscordValido(id)) throw Object.assign(new Error("Entre de novo com o Discord para fazer o check-in."), { publico: true });
  const agora = Date.now(), e = await ler(id, agora);
  if (e.feito) return { checkin: e, ganhou: 0 };
  const mov = { id: idDoDia(agora), t: agora, cubinhos: CUBOS_POR_DIA[e.dia - 1], dourados: 0, motivo: `Check-in diário: Dia ${e.dia}`, tipo: "checkin", dia: e.dia };
  const novo = await redis("HSETNX", chaveMov(id), mov.id, JSON.stringify(mov));
  return { checkin: { ...e, feito: true }, ganhou: Number(novo) === 1 ? mov.cubinhos : 0 };
}
