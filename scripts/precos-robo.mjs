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
//   catalogo:vendas       hash  slug -> [[quando (ms), US$ por unidade, dólar do dia], ...]  vendas dos últimos 7 dias
//                         e, se forem menos de ULTIMAS_POR_ITEM, as mais antigas até completar (para a lista da página do item)
//   catalogo:vendas-ultimas  [[slug, quando (ms)], ...]  as 40 vendas mais recentes (para os avisos do site)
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

// GET com até 6 tentativas (a API às vezes devolve erro passageiro) e no máximo ~4 pedidos por segundo.
// Se não responder mesmo assim, devolve null: quem chamou para ali e a próxima execução continua de onde parou.
let ultimoPedido = 0, falhas = [];
async function pegar(url) {
  let motivo = "";
  for (let t = 0; t < 6; t++) {
    const espera = 260 - (Date.now() - ultimoPedido); if (espera > 0) await dorme(espera);
    ultimoPedido = Date.now();
    const r = await fetch(url).catch(e => { motivo = String(e && e.message || e); return null; });
    if (r && r.ok) { try { return await r.json(); } catch (e) { motivo = "resposta cortada"; } }
    else if (r) motivo = "HTTP " + r.status;
    await dorme(1000 * 2 ** t);
  }
  const msg = `API não respondeu (${motivo}): ${url.replace(API, "").slice(0, 90)}`;
  console.log(msg); falhas.push(msg);
  return null;
}

// Redis (REST do Upstash) e o resumo de cada execução em catalogo:robo-status (para conferir de fora)
const redis = async (...args) => {
  const r = await fetch(process.env.UPSTASH_REDIS_REST_URL, { method: "POST",
    headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}` }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error("Redis " + r.status);
  return (await r.json()).result;
};
async function anotarStatus(ok, texto){
  if (process.env.SO_TESTE || !process.env.UPSTASH_REDIS_REST_URL) return;
  try { await redis("SET", "catalogo:robo-status", JSON.stringify({ quando: new Date().toISOString(), ok, texto, falhas: falhas.slice(0, 5) })); } catch (e) {}
}
// Erro inesperado: guarda o que já leu (o cache do GitHub só é salvo se a execução terminar bem) e anota o motivo
async function sairComErro(e){
  console.log("ERRO:", e && e.stack || e);
  try { salvar(); } catch (x) {}
  await anotarStatus(false, "erro: " + String(e && e.message || e).slice(0, 300));
  process.exit(0);
}
process.on("unhandledRejection", sairComErro);
process.on("uncaughtException", sairComErro);

const estado = existsSync(ESTADO) ? JSON.parse(readFileSync(ESTADO, "utf8"))
  : { lidoAte: null, anuncios: {}, tokens: {} };   // anuncios: id -> [colecao, token, moeda, valor+taxas, fimISO]
estado.vendas ||= {};   // vendas: id -> [colecao, token, moeda, valor+taxas, quantidade, quando (ms), US$/un., dólar]
const COLECAO_DO_CONTRATO = Object.fromEntries(Object.entries(COLECOES).map(([c, e]) => [e.toLowerCase(), c]));
const SETE_DIAS_MS = 7 * 24 * 60 * 60e3;
const ULTIMAS_POR_ITEM = 10;               // a lista da página do item mostra pelo menos as 10 últimas vendas (14/12)
const GUARDA_MAX_MS = 365 * 24 * 60 * 60e3; // venda com mais de 1 ano sai de vez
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
      if (!j) { completo = false; break; }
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

// 1b) Vendas (trades) da rede toda, das mais novas para as mais antigas, até onde já foi lido
//     (na primeira vez, até 7 dias atrás). A API não filtra por coleção: o filtro é feito aqui.
const vendasComecou = new Date().toISOString();
const vendasDesde = estado.vendasAte ? new Date(estado.vendasAte).getTime() - 10 * 60e3 : Date.now() - SETE_DIAS_MS;
let vendasNovas = 0, vendasCompleto = true;
{
  let cursor = "", chegou = false;
  do {
    if (Date.now() - inicio > LIMITE_MS) { vendasCompleto = false; break; }
    const j = await pegar(`${API}/trades?page_size=200` + (cursor ? `&page_cursor=${cursor}` : ""));
    if (!j) { vendasCompleto = false; break; }
    for (const t of j.result) {
      const quando = new Date(t.indexed_at).getTime();
      if (quando < vendasDesde) { chegou = true; break; }
      const lados = [...t.buy, ...t.sell];
      const nft = lados.find(x => x.type === "ERC721" || x.type === "ERC1155");
      const pag = lados.find(x => x.type === "ERC20" || x.type === "NATIVE");
      const col = nft && COLECAO_DO_CONTRATO[(nft.contract_address || "").toLowerCase()];
      if (!col || !pag || estado.vendas[t.id]) continue;
      const total = BigInt(pag.amount) + (t.fees || []).reduce((s, f) => s + BigInt(f.amount), 0n);
      estado.vendas[t.id] = [col, nft.token_id, pag.type === "NATIVE" ? "IMX" : pag.contract_address.toLowerCase(), total.toString(), Number(nft.amount || 1) || 1, quando];
      vendasNovas++;
    }
    cursor = j.page.next_cursor;
  } while (cursor && !chegou);
}
if (vendasCompleto) estado.vendasAte = vendasComecou;
// as com mais de 7 dias só ficam se estiverem entre as 10 últimas do item (conferido no passo 6, que sabe o item)
for (const [id, v] of Object.entries(estado.vendas)) if (v[5] < Date.now() - GUARDA_MAX_MS) delete estado.vendas[id];

// 2) Anúncios vencidos saem
const agora = Date.now();
for (const [id, a] of Object.entries(estado.anuncios)) if (a[4] && new Date(a[4]).getTime() < agora) { delete estado.anuncios[id]; removidos++; }

// 3) A qual item pertence cada token (lotes de 30; o token nunca muda de item, então fica guardado)
const faltam = {};
for (const a of [...Object.values(estado.anuncios), ...Object.values(estado.vendas)]) if (!estado.tokens[a[1]]) (faltam[a[0]] ||= new Set()).add(a[1]);
let identificados = 0;
for (const [col, set] of Object.entries(faltam)) {
  const lista = [...set];
  for (let i = 0; i < lista.length; i += 30) {
    if (Date.now() - inicio > LIMITE_MS) break;
    const j = await pegar(`${API}/collections/${COLECOES[col]}/nfts?${lista.slice(i, i + 30).map(t => "token_id=" + t).join("&")}&page_size=30`);
    if (!j) break;
    for (const n of j.result) {
      estado.tokens[n.token_id] = [n.name || "", (n.attributes || []).find(x => x.trait_type === "blueprint")?.value || ""];
      identificados++;
    }
    if (i % 3000 === 0) salvar();
  }
}
// a Immutable registrou parte das almofadas vermelhas como "A Snow Drift" (Monte de Neve): vale o código
for (const t of Object.values(estado.tokens)) if (t[1] === "nft_a4_pillow") t[0] = "Festive Red Pillow";
salvar();

// 4) Cotações: ETH e IMX em dólar (CoinGecko) e o dólar em reais (AwesomeAPI; se não responder, open.er-api.com)
//    Se algum site não responder, usa a última cotação boa (guardada no estado) por até 12 horas;
//    sem nenhuma, o dólar da última gravação no Redis (a AwesomeAPI às vezes não responde para o GitHub).
const lerJson = async url => { for (let t = 0; t < 3; t++) { try { const r = await fetch(url); if (r.ok) return await r.json(); } catch (e) {} await dorme(3000 * (t + 1)); } return null; };
const cg = await lerJson("https://api.coingecko.com/api/v3/simple/price?ids=ethereum,immutable-x&vs_currencies=usd");
const aw = await lerJson("https://economia.awesomeapi.com.br/json/last/USD-BRL");
const ant = estado.cotacao || {}, antValida = ant.quando && Date.now() - new Date(ant.quando).getTime() < 12 * 60 * 60e3;
let eth = cg?.ethereum?.usd, imx = cg?.["immutable-x"]?.usd, dolar = Math.round(parseFloat(aw?.USDBRL?.ask) * 100) / 100;
let dolarNovo = dolar > 3 && dolar < 9;
if (!dolarNovo) {
  const er = await lerJson("https://open.er-api.com/v6/latest/USD");
  const d2 = Math.round(parseFloat(er?.rates?.BRL) * 100) / 100;
  if (d2 > 3 && d2 < 9) { dolar = d2; dolarNovo = true; falhas.push("AwesomeAPI não respondeu: dólar do open.er-api.com"); }
}
if (!(eth > 0 && imx > 0) && antValida) { eth = ant.eth; imx = ant.imx; falhas.push("CoinGecko não respondeu: usei a cotação anterior"); }
if (!(dolar > 3 && dolar < 9) && antValida) { dolar = ant.dolar; falhas.push("Sem cotação do dólar: usei o dólar anterior"); }
if (!(dolar > 3 && dolar < 9) && !process.env.SO_TESTE) {
  try { const v = JSON.parse(await redis("GET", "catalogo:precos-vivo") || "{}"); if (v.dolar > 3 && v.dolar < 9) { dolar = v.dolar; falhas.push("Sem cotação do dólar: usei o da última gravação"); } } catch (e) {}
}
if (!(eth > 0) || !(imx > 0) || !(dolar > 3 && dolar < 9)) {
  salvar();
  await anotarStatus(false, `sem cotação (eth ${eth} imx ${imx} dólar ${dolar}); leitura guardada, tenta de novo na próxima`);
  console.log("Sem cotação: não grava desta vez."); process.exit(0);
}
if (cg?.ethereum?.usd && dolarNovo) { estado.cotacao = { quando: new Date().toISOString(), eth, imx, dolar }; }
const emDolar = (v, moeda) => moeda === WETH ? Number(v) / 1e18 * eth : moeda === USDC ? Number(v) / 1e6 : moeda === "IMX" ? Number(v) / 1e18 * imx : null;
// venda nova: converte já, com a cotação de agora (o robô roda a cada 15 min, então é a cotação do dia da venda)
for (const v of Object.values(estado.vendas)) if (v[6] == null) { const u = emDolar(v[3], v[2]); v[6] = u > 0 ? Math.round(u / v[4] * 100) / 100 : 0; v[7] = dolar; }
salvar();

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
const slugDe = {};   // "colecao:nome" e "colecao:codigo" -> slug (para as vendas)
for (const it of itens) {
  const col = COLECAO_DO_TIPO[it.tipo] || it.tipo;
  slugDe[col + ":" + norm(it.en)] ||= it.slug;
  slugDe[col + ":" + it.cn] ||= it.slug;
}
for (const it of itens) {
  const col = COLECAO_DO_TIPO[it.tipo] || it.tipo;
  const x = porNome[col + ":" + norm(it.en)] || porCodigo[col + ":" + it.cn];
  if (!x || !isFinite(x.usd)) continue;
  usd[it.slug] = Math.round(x.usd * 100) / 100; anuncios[it.slug] = x.qtd;
  proximos[it.slug] = x.todos.sort((a, b) => a - b).slice(0, PROXIMOS).map(v => Math.round(v * 100) / 100);
}

// vendas de cada item (mais novas primeiro): todas dos últimos 7 dias e, se forem poucas, as mais antigas até
// completar ULTIMAS_POR_ITEM; as que passaram disso saem do estado. E as mais recentes da rede (para o sininho).
const vendas = {}, ultimas = [], semanaAtras = Date.now() - SETE_DIAS_MS;
for (const [id, v] of Object.entries(estado.vendas).sort((a, b) => b[1][5] - a[1][5])) {
  const antiga = v[5] < semanaAtras;
  const t = estado.tokens[v[1]];
  const slug = t && (slugDe[v[0] + ":" + norm(t[0])] || (t[1] && slugDe[v[0] + ":" + t[1]]));
  if (!slug || !(v[6] > 0)) { if (antiga) delete estado.vendas[id]; continue; }
  const lista = vendas[slug] ||= [];
  if (antiga && lista.length >= ULTIMAS_POR_ITEM) { delete estado.vendas[id]; continue; }
  lista.push([v[5], v[6], v[7]]);
  if (ultimas.length < 40) ultimas.push([slug, v[5]]);
}
salvar();

const resumo = `vendas 7 dias ${Object.values(vendas).reduce((s, l) => s + l.filter(x => x[0] >= semanaAtras).length, 0)} (novas ${vendasNovas}${vendasCompleto ? "" : ", INCOMPLETO"}) em ${Object.keys(vendas).length} itens | anúncios ${Object.keys(estado.anuncios).length} (lidos ${lidos}, saíram ${removidos}) | tokens novos ${identificados} | `
  + `itens com preço ${Object.keys(usd).length} de ${itens.length} | dólar ${dolar} | ${((Date.now() - inicio) / 1000).toFixed(0)} s` + (completo ? "" : " | INCOMPLETO");
console.log(resumo);
const gravarPrecos = completo && Object.keys(usd).length >= itens.length * 0.8;
if (!gravarPrecos) console.log("Leitura incompleta: não grava preços desta vez.");
if (process.env.SO_TESTE) { writeFileSync(dirname(ESTADO) + "/precos-vivo-teste.json", JSON.stringify({ usd, anuncios, proximos, dolar, eth, imx, vendas, ultimas })); process.exit(0); }

// 7) Grava no Redis
const atualizado = new Date().toISOString();
if (gravarPrecos) {
  await redis("SET", "catalogo:precos-vivo", JSON.stringify({ atualizado, dolar, eth, imx, usd, anuncios, proximos }));
  // Estoque: mantém o preço antigo dos itens que não estão anunciados agora
  const antigo = JSON.parse((await redis("GET", "catalogo:precos")) || "{}");
  await redis("SET", "catalogo:precos", JSON.stringify({ data: atualizado.slice(0, 10), usd: { ...(antigo.usd || {}), ...usd } }));
}
// Vendas: monta a lista nova ao lado e troca de uma vez (quem estiver olhando nunca vê pela metade)
if (vendasCompleto && Object.keys(vendas).length) {
  await redis("DEL", "catalogo:vendas:novo");
  const pares = Object.entries(vendas).flatMap(([slug, l]) => [slug, JSON.stringify(l)]);
  for (let i = 0; i < pares.length; i += 400) await redis("HSET", "catalogo:vendas:novo", ...pares.slice(i, i + 400));
  await redis("RENAME", "catalogo:vendas:novo", "catalogo:vendas");
  await redis("SET", "catalogo:vendas-ultimas", JSON.stringify({ atualizado, ultimas }));
}
await anotarStatus(gravarPrecos, resumo);
console.log("gravado:", atualizado);
