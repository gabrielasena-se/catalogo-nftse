// COBRANÇA PIX PELO MERCADO PAGO (API de Orders / Checkout Transparente)
//
// Usado por api/sacola.js. Só fala com o Mercado Pago; quem guarda o pedido é a sacola.
//
// Variáveis de ambiente (Vercel → Settings → Environment Variables):
//   MP_ACCESS_TOKEN   Access Token da aplicação "Site NFT-SE" (de teste ou de produção)
//   MP_PRODUCAO       só quando for cobrar de verdade: "1". Sem ela, é MODO TESTE:
//                     o Pix é de mentira, aprovado sozinho pelo Mercado Pago (payer "APRO"),
//                     e o botão só aparece para quem tem o cargo de Administrador.
//
// Documentação: https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/pix

import { createHmac, timingSafeEqual } from "node:crypto";

const API = "https://api.mercadopago.com/v1/orders";

export const PIX_ATIVO = () => Boolean(process.env.MP_ACCESS_TOKEN);
export const PIX_TESTE = () => process.env.MP_PRODUCAO !== "1";

async function mp(caminho, { method = "GET", corpo, idempotencia } = {}) {
  const headers = { Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN}` };
  if (corpo !== undefined) headers["Content-Type"] = "application/json";
  if (idempotencia) headers["X-Idempotency-Key"] = idempotencia;
  const r = await fetch(API + caminho, {
    method, headers,
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    signal: AbortSignal.timeout(15000)
  });
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) {
    const det = (dados.errors && dados.errors[0] && (dados.errors[0].code || dados.errors[0].message)) || dados.message || "";
    const erro = new Error(`Mercado Pago HTTP ${r.status}${det ? ": " + det : ""}`);
    erro.resposta = JSON.stringify(dados).slice(0, 1500);   // a resposta do Mercado Pago (não tem o token)
    throw erro;
  }
  return dados;
}

const reais = v => (Math.round(v * 100) / 100).toFixed(2);

// Cria a cobrança. Devolve { mpId, qr, qrImagem, link, status, detalhe }.
export async function criarPix({ pedidoId, total, discordUserId, minutos = 30 }) {
  const payer = PIX_TESTE()
    ? { email: "test_payer@example.com", first_name: "APRO" }      // regra do Mercado Pago para aprovar o teste sozinho
    : { email: `cliente-${discordUserId}@nft-se.com` };           // ainda não pedimos o e-mail de quem compra
  const o = await mp("", {
    method: "POST",
    idempotencia: pedidoId,
    corpo: {
      type: "online",
      processing_mode: "automatic",
      external_reference: pedidoId,
      total_amount: reais(total),
      payer,
      transactions: { payments: [{
        amount: reais(total),
        payment_method: { id: "pix", type: "bank_transfer" },
        expiration_time: `PT${minutos}M`
      }] }
    }
  });
  const pg = (o.transactions && o.transactions.payments && o.transactions.payments[0]) || {};
  const pm = pg.payment_method || {};
  return {
    mpId: o.id,
    qr: pm.qr_code || "",
    qrImagem: pm.qr_code_base64 || "",
    link: pm.ticket_url || "",
    status: o.status || "",
    detalhe: o.status_detail || ""
  };
}

// Situação da cobrança no Mercado Pago, traduzida: "pago" | "aguardando" | "expirado" | "devolvido" | "falhou"
export async function situacaoPix(mpId) {
  const o = await mp("/" + encodeURIComponent(mpId));
  const s = o.status, d = o.status_detail;
  let situacao = "aguardando";
  if (s === "processed" && d === "accredited") situacao = "pago";
  else if (s === "refunded" || d === "refunded" || d === "partially_refunded") situacao = "devolvido";
  else if (s === "canceled" || d === "expired") situacao = "expirado";
  else if (s === "failed") situacao = "falhou";
  return { situacao, status: s, detalhe: d, valorPago: Number(o.total_paid_amount || 0), pedidoId: o.external_reference || "", mpId: o.id || mpId };
}

// CARTÃO: Checkout Pro pela API de Orders. A pessoa vai para a página do Mercado Pago, paga com
// cartão de crédito (parcelado com juros pagos por ela) e volta para o site.
// https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-pro/create-order/post
// Devolve { mpId, url }.
const SO_CARTAO = ["ticket", "bank_transfer", "atm", "debit_card", "prepaid_card", "account_money", "digital_currency", "digital_wallet"];
export async function criarCheckoutCartao({ pedidoId, itens, total, voltarPara, parcelas = 12 }) {
  const corpo = tipos => ({
    type: "online",
    processing_mode: "manual",
    external_reference: pedidoId,
    total_amount: reais(total),
    expiration_time: "PT2H",
    description: "Itens NFT-SE",
    items: itens.map(i => ({ external_code: i.slug.slice(0, 60), title: String(i.nome).slice(0, 120), quantity: 1, unit_price: reais(i.valor) })),
    config: {
      statement_descriptor: "NFTSE",
      online: { success_url: voltarPara, failure_url: voltarPara, pending_url: voltarPara, auto_return: "approved" },
      payment_method: { max_installments: parcelas, not_allowed_types: tipos }
    }
  });
  let o;
  try {
    o = await mp("", { method: "POST", idempotencia: pedidoId, corpo: corpo(SO_CARTAO) });
  } catch (e) {
    // se o Mercado Pago recusar algum tipo da lista, tenta só com os tipos mais comuns
    if (!/HTTP 400/.test(e.message)) throw e;
    console.error("[cartao] lista de tipos recusada, tentando a curta:", e.message);
    o = await mp("", { method: "POST", idempotencia: pedidoId + "b", corpo: corpo(["ticket", "bank_transfer", "debit_card"]) });
  }
  return { mpId: o.id, url: o.checkout_url || "" };
}

// ASSINATURA DO AVISO (webhook) DO MERCADO PAGO
// Com MP_WEBHOOK_SECRET (painel do Mercado Pago → Webhooks → "Assinatura secreta"), só aceita
// avisos assinados: HMAC-SHA256 de "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" com a chave.
// https://www.mercadopago.com.br/developers/pt/docs/your-integrations/notifications/webhooks
// Devolve true | false | null (null = chave não configurada; quem chama decide).
export function assinaturaWebhookValida(req) {
  const segredo = (process.env.MP_WEBHOOK_SECRET || "").trim();
  if (!segredo) return null;
  const h = req.headers || {};
  const cabecalho = String(h["x-signature"] || "");
  const pedido = String(h["x-request-id"] || "");
  const partes = Object.fromEntries(cabecalho.split(",").map(p => p.split("=").map(s => s.trim())).filter(p => p.length === 2));
  const ts = partes.ts, v1 = partes.v1;
  if (!ts || !v1 || !/^[0-9a-f]{64}$/i.test(v1)) return false;
  let id = String((req.query && req.query["data.id"]) || "");
  if (/^[0-9a-zA-Z]+$/.test(id)) id = id.toLowerCase();   // regra do Mercado Pago para ids alfanuméricos
  let modelo = "";
  if (id) modelo += `id:${id};`;
  if (pedido) modelo += `request-id:${pedido};`;
  modelo += `ts:${ts};`;
  const esperado = createHmac("sha256", segredo).update(modelo).digest();
  return timingSafeEqual(esperado, Buffer.from(v1, "hex"));
}

// Cancela um Pix ainda não pago (quando a pessoa desiste ou gera outro). Erro aqui não é grave.
export async function cancelarPix(mpId) {
  try { await mp("/" + encodeURIComponent(mpId) + "/cancel", { method: "POST", idempotencia: "cancel-" + mpId }); return true; }
  catch { return false; }
}
