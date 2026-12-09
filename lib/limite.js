// LIMITE DE REQUISIÇÕES POR IP (proteção contra abuso das rotas abertas, sem login)
//
// Janela fixa no Redis: no máximo `max` chamadas por IP a cada `segundos`, por rota.
// Uma só ida ao Upstash por chamada (MULTI/EXEC). Se o Redis falhar, deixa passar:
// o limite protege custo e banco, não pode derrubar o site.
//
// É a segunda linha de defesa. A primeira é o Firewall da Vercel (regras de rate limit
// por IP), descrito em docs/seguranca.md — ele barra antes de a função rodar.

import { transacao } from "./redis.js";

// Na Vercel, x-real-ip e o primeiro valor de x-forwarded-for são gravados pela própria
// plataforma (o visitante não consegue forjar).
export function ipDaRequisicao(req) {
  const h = req.headers || {};
  const real = Array.isArray(h["x-real-ip"]) ? h["x-real-ip"][0] : h["x-real-ip"];
  if (real) return String(real).trim();
  const bruto = Array.isArray(h["x-forwarded-for"]) ? h["x-forwarded-for"][0] : h["x-forwarded-for"];
  return String(bruto || "").split(",")[0].trim();
}

/** true = pode seguir; false = passou do limite (responda 429). */
export async function dentroDoLimite(req, rota, { max, segundos }) {
  const ip = ipDaRequisicao(req) || "sem-ip";
  const chave = `limite:${rota}:${ip}`;
  try {
    const [, contagem] = await transacao([
      ["SET", chave, "0", "EX", segundos, "NX"],
      ["INCR", chave]
    ]);
    return Number(contagem) <= max;
  } catch (erro) {
    console.error("[limite] Redis indisponível, deixando passar:", erro);
    return true;
  }
}
