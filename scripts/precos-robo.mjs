// Robô dos preços: lê os anúncios dos NFTs do Habbo na API pública da Immutable e grava no Redis
// o menor preço (US$, já com as taxas do anúncio) de cada item do catálogo, mais o dólar do dia.
// Roda sozinho no GitHub Actions (.github/workflows/precos.yml), a cada ~15 minutos.
//
// Primeira vez: lê todos os anúncios (~5 min) e descobre a qual item pertence cada token (~10 min).
// Depois: lê só o que mudou desde a última vez (segundos). O estado fica num arquivo (ESTADO),
// guardado entre uma execução e outra pelo cache do GitHub Actions.
//
// Grava no Redis:
//   catalogo:precos-vivo  { atualizado, dolar, eth, imx, usd: { slug: US$ }, anuncios: { slug: qtd }, proximos: { slug: [6 menores US$] } }
//   catalogo:precos       { data, usd: { slug: US$ } }   (o mesmo formato que o Estoque já usa)
//
// Variáveis: UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN, ESTADO (opcional), SO_TESTE=1 (não grava no Redis)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const API = "https://api.immutable.com/v1/chains/imtbl-zkevm-mainnet";
const COLECOES = {
  furni: "0x33976ee1477c75171b2b34814d75ebc37413e589",
  roupa: "0xdbf185750d135ea5581f9853db9f9657fb843a62",
  balao: "0x2da5094f8c6cd42f5b3b24803f998a28b40a398f",   // "Add Ons": balões, emblemas e efeitos
  pet: "0xb7727da90019d072a5f8fdd58ff4522f796a20c5"
};
// tipo do item no catálogo -> coleção onde ele é vendido
const COLECAO_DO_TIPO = { furni: "furni", roupa: "roupa", balao: "balao", emblema: "balao", efeito: "balao", pet: "pet" };
const PROXIMOS = 6;   // quantos dos menores preços guardar de cada item (o menor + os 5 seguintes)
const WETH = "0x52a6c53869ce09a731cd772f245b97a4401d3348";
const USDC = "0x6de8acc0d406837030ce4dd28e7c08c5a96a30d2";
const ESTADO = process.env.ESTADO || ".estado/precos.json";
const CATALOGO = new URL("../privado/catalogo.html", import.meta.url);
const LIMITE_MS = 25 * 60e3;   // o GitHub Actions tem tempo; mesmo assim, para antes e continua na próxima
const inicio = Date.now();
const dorme = ms => new Promise(r => setTimeout(r, ms));
const norm = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, " ").trim();

// GET com até 6 tentativas (a API às vezes devolve erro passageiro) e no máximo ~4 pedidos por segundo
let ultimoPedido = 0;
async function pegar(url) {
  for (let t = 0; t < 6; t++) {
    const espera = 260 - (Date.now() - ultimoPedido); if (espera > 0) await dorme(espera);
    ultimoPedido = Date.now();
    const r = await fetch(url).catch(() => null);
    if (r && r.ok) return r.json();
    await dorme(1000 * 2 ** t);
  }
  throw new Error("API não respondeu: " + url.slice(0, 120));
}

const estado = existsSync(ESTADO) ? JSON.parse(readFileSync(ESTADO, "utf8"))
  : { lidoAte: null, anuncios: {}, tokens: {} };   // anuncios: id -> [colecao, token, moeda, valor+taxas, fimISO]
const salvar = () => { mkdirSync(dirname(ESTADO), { recursive: true }); writeFileSync(ESTADO, JSON.stringify(estado)); };

// 1) Anúncios: tudo na primeira vez; depois, só os que mudaram desde a última leitura (com folga de 5 min)
const desde = estado.lidoAte ? new Date(new Date(estado.lidoAte).getTime() - 5 * 60e3).toISOString() : null;
const comecouEm = new Date().toISOString();
let lidos = 0, removidos = 0, completo = true;
for (const [col, end] of Object.entries(COLECOES)) {
  for (const status of desde ? ["ACTIVE", "FILLED", "CANCELLED", "EXPIRED", "INACTIVE"] : ["ACTIVE"]) {
    let cursor = "";
    do {
      if (Date.now() - inicio > LIMITE_MS) { completo = false; break; }
      const j = await pegar(`${API}/orders/listings?sell_item_contract_address=${end}&status=${status}&page_size=200`
        + (desde ? `&from_updated_at=${encodeURIComponent(desde)}` : "") + (cursor ? `&page_cursor=${cursor}` : ""));
      for (const a of j.result) {
        if (status === "ACTIVE") {
          const b = a.buy[0], taxas = a.fees.reduce((s, f) => s + BigInt(f.amount), 0n);
          estado.anuncios[a.id] = [col, a.sell[0].token_id, b.contract_address || "IMX", (BigInt(b.amount) + taxas).toString(), a.end_at];
          lidos++;
        } else if (estado.anuncios[a.id]) { delete estado.anuncios[a.id]; removidos++; }
      }
      cursor = j.page.next_cursor;
    } while (cursor);
  }
}
if (completo) estado.lidoAte = comecouEm;   // se parou no meio, a próxima execução relê desde a última leitura completa

// 2) Anúncios vencidos saem
const agora = Date.now();
for (const [id, a] of Object.entries(estado.anuncios)) if (a[4] && new Date(a[4]).getTime() < agora) { delete estado.anuncios[id]; removidos++; }

// 3) A qual item pertence cada token (lotes de 30; o token nunca muda de item, então fica guardado)
const faltam = {};
for (const a of Object.values(estado.anuncios)) if (!estado.tokens[a[1]]) (faltam[a[0]] ||= new Set()).add(a[1]);
let identificados = 0;
for (const [col, set] of Object.entries(faltam)) {
  const lista = [...set];
  for (let i = 0; i < lista.length; i += 30) {
    if (Date.now() - inicio > LIMITE_MS) break;
    const j = await pegar(`${API}/collections/${COLECOES[col]}/nfts?${lista.slice(i, i + 30).map(t => "token_id=" + t).join("&")}&page_size=30`);
    for (const n of j.result) {
      estado.tokens[n.token_id] = [n.name || "", (n.attributes || []).find(x => x.trait_type === "blueprint")?.value || ""];
      identificados++;
    }
    if (i % 3000 === 0) salvar();
  }
}
salvar();

// 4) Cotações: ETH e IMX em dólar (CoinGecko) e o dólar em reais (AwesomeAPI)
const cg = await (await fetch("https://api.coingecko.com/api/v3/simple/price?ids=ethereum,immutable-x&vs_currencies=usd")).json();
const eth = cg.ethereum?.usd, imx = cg["immutable-x"]?.usd;
const aw = await (await fetch("https://economia.awesomeapi.com.br/json/last/USD-BRL")).json();
const dolar = Math.round(parseFloat(aw.USDBRL.ask) * 100) / 100;
if (!(eth > 0) || !(imx > 0) || !(dolar > 3 && dolar < 9)) throw new Error(`cotação estranha: eth ${eth} imx ${imx} dólar ${dolar}`);
const emDolar = (v, moeda) => moeda === WETH ? Number(v) / 1e18 * eth : moeda === USDC ? Number(v) / 1e6 : moeda === "IMX" ? Number(v) / 1e18 * imx : null;

// 5) Menor preço por item (pelo nome em inglês e pelo código do item)
const porNome = {}, porCodigo = {};
for (const a of Object.values(estado.anuncios)) {
  const t = estado.tokens[a[1]]; if (!t) continue;
  const usd = emDolar(a[3], a[2]); if (!(usd > 0)) continue;
  for (const [mapa, chave] of [[porNome, a[0] + ":" + norm(t[0])], [porCodigo, a[0] + ":" + t[1]]]) {
    if (!chave.endsWith(":")) { const x = mapa[chave] ||= { usd: Infinity, qtd: 0, todos: [] }; x.qtd++; x.todos.push(usd); if (usd < x.usd) x.usd = usd; }
  }
}

// 6) Itens do catálogo -> preço (nome em inglês primeiro; senão, o código tirado da imagem)
const html = readFileSync(CATALOGO, "utf8");
const itens = [...html.matchAll(/\{\s*slug:\s*"([^"]+)",\s*tipo:\s*"(\w+)",\s*pt:\s*"[^"]*",\s*(?:ptAntigo:\s*"[^"]*",\s*)?en:\s*"([^"]*)",\s*img:\s*"([^"]+)"/g)]
  .map(m => ({ slug: m[1], tipo: m[2], en: m[3], cn: m[4].split("/").pop().replace(/\.(png|gif)$/, "") }));
const usd = {}, anuncios = {}, proximos = {};
for (const it of itens) {
  const col = COLECAO_DO_TIPO[it.tipo] || it.tipo;
  const x = porNome[col + ":" + norm(it.en)] || porCodigo[col + ":" + it.cn];
  if (!x || !isFinite(x.usd)) continue;
  usd[it.slug] = Math.round(x.usd * 100) / 100; anuncios[it.slug] = x.qtd;
  proximos[it.slug] = x.todos.sort((a, b) => a - b).slice(0, PROXIMOS).map(v => Math.round(v * 100) / 100);
}

const resumo = `anúncios ${Object.keys(estado.anuncios).length} (lidos ${lidos}, saíram ${removidos}) | tokens novos ${identificados} | `
  + `itens com preço ${Object.keys(usd).length} de ${itens.length} | dólar ${dolar} | ${((Date.now() - inicio) / 1000).toFixed(0)} s` + (completo ? "" : " | INCOMPLETO");
console.log(resumo);
if (!completo || Object.keys(usd).length < itens.length * 0.8) { console.log("Leitura incompleta: não grava preços desta vez."); process.exit(0); }
if (process.env.SO_TESTE) { writeFileSync(dirname(ESTADO) + "/precos-vivo-teste.json", JSON.stringify({ usd, anuncios, proximos, dolar, eth, imx })); process.exit(0); }

// 7) Grava no Redis
const redis = async (...args) => {
  const r = await fetch(process.env.UPSTASH_REDIS_REST_URL, { method: "POST",
    headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error("Redis " + r.status);
  return (await r.json()).result;
};
const atualizado = new Date().toISOString();
await redis("SET", "catalogo:precos-vivo", JSON.stringify({ atualizado, dolar, eth, imx, usd, anuncios, proximos }));
// Estoque: mantém o preço antigo dos itens que não estão anunciados agora
const antigo = JSON.parse((await redis("GET", "catalogo:precos")) || "{}");
await redis("SET", "catalogo:precos", JSON.stringify({ data: atualizado.slice(0, 10), usd: { ...(antigo.usd || {}), ...usd } }));
console.log("gravado:", atualizado);
