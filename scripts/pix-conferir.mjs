// Rede de segurança dos pagamentos (Pix e cartão): roda junto com o robô dos preços, a cada ~15 minutos.
// Procura pedidos que ainda estão "aguardando" e pede ao site para reconsultar cada um no Mercado Pago,
// do mesmo jeito que o aviso automático do Mercado Pago faria (POST /api/sacola?webhook=mp).
// Assim, se algum aviso do Mercado Pago se perder e a pessoa tiver fechado a aba, o pagamento entra mesmo assim.
// Não precisa do token do Mercado Pago: quem consulta é o próprio site; aqui só lemos a lista de pedidos no Redis.
// Com MP_WEBHOOK_SECRET ligada, o site recusa aviso sem assinatura. Por isso cada chamada leva um passe de uso
// único, gravado no Redis por 60 s e preso àquele pedido (veja passeDoRobo em api/sacola.js).
//
// Variáveis: UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN, SITE (opcional), SO_TESTE=1 (só lista, não chama o site)
import { randomBytes } from "node:crypto";

const SITE = process.env.SITE || "https://nft-se.com";
const OLHAR = 60;                  // quantos pedidos mais recentes olhar
const IDADE_MIN = 3 * 60e3;        // pedido com menos de 3 min: a janela do site ainda deve estar cuidando dele
const IDADE_MAX = 26 * 3600e3;     // depois de um dia o Pix/cartão já expirou há muito; não insiste

const redis = async (...args) => {
  const r = await fetch(process.env.UPSTASH_REDIS_REST_URL, { method: "POST",
    headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error("Redis " + r.status);
  return (await r.json()).result;
};

const ids = (await redis("LRANGE", "pedidos:pix", 0, OLHAR - 1)) || [];
if (!ids.length) { console.log("[pix] nenhum pedido"); process.exit(0); }
const brutos = (await redis("MGET", ...ids.map(id => "pedido:" + id))) || [];
const agora = Date.now();
const pendentes = brutos.map(t => { try { return JSON.parse(t); } catch { return null; } })
  .filter(p => p && p.situacao === "aguardando" && /^ORD[0-9A-Za-z]{6,60}$/.test(String(p.mpId || ""))
    && agora - p.criado > IDADE_MIN && agora - p.criado < IDADE_MAX);

console.log(`[pix] ${ids.length} pedidos olhados, ${pendentes.length} aguardando`);
for (const p of pendentes) {
  if (process.env.SO_TESTE === "1") { console.log("  (teste) conferiria", p.id); continue; }
  try {
    const passe = randomBytes(32).toString("hex");
    await redis("SET", "mp:passe:" + passe, String(p.mpId), "EX", 60);
    const r = await fetch(`${SITE}/api/sacola?webhook=mp`, { method: "POST", headers: { "Content-Type": "application/json", "x-passe-conferencia": passe },
      body: JSON.stringify({ type: "order", action: "conferencia.robo", data: { id: p.mpId } }) });
    const depois = JSON.parse((await redis("GET", "pedido:" + p.id)) || "null");
    console.log(`  ${p.id}: HTTP ${r.status}, agora ${depois ? depois.situacao : "?"}`);
    if (!r.ok) console.log(`::error::Conferência dos pagamentos: o site recusou o robô (HTTP ${r.status}). Pagamento perdido não seria recuperado.`);
  } catch (e) {
    console.log(`  ${p.id}: falhou (${e && e.message || e})`);
  }
  await new Promise(r => setTimeout(r, 1000));
}
