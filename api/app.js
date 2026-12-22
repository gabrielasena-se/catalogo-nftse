// GET /api/app — entrega o catálogo inteiro (privado/catalogo.html), só para
// quem tem sessão ativa do Discord vinda do IP original. Sem sessão, não sai
// nenhum byte do catálogo: a página pública (public/index.html) mostra a tela
// de sessão expirada.
//
// A pasta  privado  não é servida pela Vercel como arquivo estático (o site
// público é só a pasta  public , veja vercel.json). Para editar o catálogo,
// edite privado/catalogo.html normalmente.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { exigirSessao } from "./_sessao.js";
import { ehAdmin, temCargoTestador } from "./_admin.js";
import { redis } from "../lib/redis.js";
import { contaCubinhos, lerVendas, lerVinculos, nivelDe, normalizarNome } from "../lib/cubinhos.js";
import { lerFaixasVivas } from "../lib/precos.js";
import { posicaoNoRanking } from "../lib/colecao.js";
import { figurasTrocadas } from "../lib/figura.js";

// Marca no script do catálogo que recebe a pessoa logada.
const MARCA_SESSAO = "/*SESSAO*/null";
// Marca que recebe o quarto da página inicial montado pela admin (site:sala, veja api/admin.js).
const MARCA_SALA = "/*SALA*/null";
// Os 3 itens de "Toda a coleção" na página inicial, escolhidos em #admin > 📦 Itens (site:vitrine)
const MARCA_VITRINE = "/*VITRINE*/null";
// Os "Destaques da loja" da página inicial, escolhidos na mesma tela (site:destaques)
const MARCA_DESTAQUES = "/*DESTAQUES*/null";
// Depoimentos da página inicial (cadastrados em #admin > 💬 Depoimentos; só os visíveis vêm para a página)
const MARCA_DEPOIMENTOS = "/*DEPOIMENTOS*/null";
// Quantos visuais as pessoas salvaram no editor (soma de todas as contas). Guardado 10 min na memória.
const MARCA_VISUAIS = "/*VISUAIS_SALVOS*/0";
let visuaisSalvos = { n: 0, em: 0 };
async function contarVisuaisSalvos() {
  if (visuaisSalvos.em && Date.now() - visuaisSalvos.em < 10 * 60e3) return visuaisSalvos.n;
  try {
    let cursor = "0", total = 0;
    do {
      const [proximo, chaves] = await redis("SCAN", cursor, "MATCH", "visuais:discord:*", "COUNT", "500");
      cursor = String(proximo);
      for (const chave of chaves || []) total += Number(await redis("HLEN", chave)) || 0;
    } while (cursor !== "0");
    visuaisSalvos = { n: total, em: Date.now() };
  } catch (erro) { console.error("[api/app] contando visuais:", erro); }
  return visuaisSalvos.n;
}

// Nível dos Cubos de quem deu o depoimento. Se o nick estiver ligado a uma conta do Discord (aba Cubos do admin),
// usa a conta inteira; senão, soma as vendas do Finanças com esse nome de comprador. Guardado 10 min na memória.
let niveisDepo = { mapa: {}, em: 0, chave: "" };
async function niveisDosDepoimentos(nicks) {
  const chave = nicks.map(normalizarNome).sort().join("|");
  if (niveisDepo.em && niveisDepo.chave === chave && Date.now() - niveisDepo.em < 10 * 60e3) return niveisDepo.mapa;
  const mapa = {};
  try {
    const [vendas, vinculos] = await Promise.all([lerVendas(), lerVinculos()]);
    for (const nick of nicks) {
      const n = normalizarNome(nick);
      const v = vinculos[n] || Object.values(vinculos).find(x => x && normalizarNome(x.nick) === n);
      let nivel = null, posicao = null;
      if (v && v.id) {
        nivel = (await contaCubinhos(v.id, vendas, vinculos)).nivel;
        // posição no ranking de colecionadores (só para quem está ligado a uma conta e já abriu o perfil com carteira)
        try { posicao = await posicaoNoRanking(v.id); } catch (erro) { console.error("[api/app] ranking do depoimento:", erro); }
      }
      else {
        const minhas = vendas.filter(x => normalizarNome(x.comprador) === n);
        if (minhas.length) nivel = nivelDe(minhas.reduce((t, x) => t + (Number(x.valor) || 0), 0));
      }
      if (nivel || posicao) mapa[n] = { nivel: nivel ? { id: nivel.id, nome: nivel.nome } : null, posicao };
    }
    niveisDepo = { mapa, em: Date.now(), chave };
  } catch (erro) { console.error("[api/app] níveis dos depoimentos:", erro); }
  return mapa;
}

async function comSala(html) {
  await contarVisuaisSalvos();
  html = html.replace(MARCA_VISUAIS, () => String(visuaisSalvos.n));
  let sala = null;
  try { sala = await redis("GET", "site:sala"); } catch (erro) { console.error("[api/app] quarto:", erro); }
  html = html.replace(MARCA_SALA, () => (sala || "null").replace(/</g, "\\u003c"));
  let vitrine = null;
  try { vitrine = JSON.parse((await redis("GET", "site:vitrine")) || "null"); } catch (erro) { console.error("[api/app] vitrine:", erro); }
  html = html.replace(MARCA_VITRINE, () => JSON.stringify(Array.isArray(vitrine) ? vitrine : null).replace(/</g, "\\u003c"));
  let destaques = null;
  try { destaques = JSON.parse((await redis("GET", "site:destaques")) || "null"); } catch (erro) { console.error("[api/app] destaques:", erro); }
  html = html.replace(MARCA_DESTAQUES, () => JSON.stringify(Array.isArray(destaques) ? destaques : null).replace(/</g, "\\u003c"));
  let depoimentos = [];
  try {
    depoimentos = (JSON.parse((await redis("GET", "site:depoimentos")) || "[]") || [])
      .filter(d => d && d.ativo !== false).map(d => ({ nick: d.nick, texto: d.texto, item: d.item || "" }));
    const nicks = depoimentos.map(d => d.nick);
    const [niveis, figuras] = await Promise.all([niveisDosDepoimentos(nicks), figurasTrocadas(nicks)]);
    depoimentos.forEach(d => { const f = figuras[String(d.nick || "").trim()]; if (f) d.figura = f; });   // peça que o Habbo não desenha
    depoimentos.forEach(d => { const nv = niveis[normalizarNome(d.nick)]; if (nv && nv.nivel) d.nivel = nv.nivel; if (nv && nv.posicao) d.posicao = nv.posicao; });
  } catch (erro) { console.error("[api/app] depoimentos:", erro); }
  return html.replace(MARCA_DEPOIMENTOS, () => JSON.stringify(depoimentos).replace(/</g, "\\u003c"));
}

// GET /api/app?salaimg=slug.dir.estado — imagem de um mobi do quarto (pública; muda de endereço a cada salvamento)
async function enviarImagemSala(req, res) {
  const chave = String(req.query.salaimg || "");
  if (!/^[a-z0-9-]{1,80}\.[0-7]\.\d{1,3}$/.test(chave)) return res.status(400).end();
  let b64 = null;
  try { b64 = await redis("HGET", "sala:img", chave); } catch (erro) { console.error("[api/app] imagem do quarto:", erro); }
  if (!b64) return res.status(404).end();
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  return res.status(200).send(Buffer.from(b64, "base64"));
}

let paginaEmMemoria = null;
function lerPagina() {
  if (!paginaEmMemoria) {
    paginaEmMemoria = readFileSync(join(process.cwd(), "privado", "catalogo.html"), "utf8");
  }
  return paginaEmMemoria;
}

// ---------- Visitantes (sem login) ----------
// GET /api/app?visitante=1 entrega o catálogo inteiro para quem não entrou, já com os itens
// extras, as faixas de preço e as tags (lidos do Redis). Os preços o navegador busca à parte, em
// /api/catalogo?publico=1 (mudam a cada 15 min). Favoritos, sacola, visuais etc. continuam pedindo login.
const MINUTOS_CACHE_VISITANTE = 5;   // faixas, tags e itens mudam pelo admin: refaz de vez em quando
let visitanteEmMemoria = null, visitanteFeitoEm = 0;

async function lerJson(chave, vazio) {
  try {
    const v = JSON.parse((await redis("GET", chave)) || "null");
    return v && typeof v === "object" ? v : vazio;
  } catch (erro) {
    console.error("[api/app] lendo " + chave + ":", erro);
    return vazio;
  }
}

async function paginaVisitante() {
  if (visitanteEmMemoria && Date.now() - visitanteFeitoEm < MINUTOS_CACHE_VISITANTE * 60e3) return visitanteEmMemoria;
  const [itensExtra, faixas, tags] = await Promise.all([
    lerJson("catalogo:extra", []), lerFaixasVivas(), lerJson("catalogo:tags", {})
  ]);
  const dados = { visitante: true, itensExtra: Array.isArray(itensExtra) ? itensExtra : [], faixas, tags };
  visitanteEmMemoria = lerPagina().replace(MARCA_SESSAO, () => JSON.stringify(dados).replace(/</g, "\\u003c"));
  visitanteFeitoEm = Date.now();
  return visitanteEmMemoria;
}


// ---------- Modo manutenção ----------
// Com a chave  site:manutencao  = "1" no Redis, só quem tem o cargo Administrador no Discord
// recebe o catálogo; todo o resto (visitantes e membros) vê PAGINA_MANUTENCAO. Quem liga e
// desliga é o admin, pelo botão que aparece no canto da tela (veja BARRA_ADMIN).
const CHAVE_MANUTENCAO = "site:manutencao";
async function emManutencao() {
  try { return (await redis("GET", CHAVE_MANUTENCAO)) === "1"; }
  catch (erro) { console.error("[api/app] manutenção:", erro); return false; }
}

const PAGINA_MANUTENCAO = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>NFT-SE · Em manutenção</title>
<link rel="icon" href="/favicon.png?v=3">
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#fff;
background:radial-gradient(ellipse 60% 45% at 50% 38%,rgba(190,40,220,.28),transparent 70%),linear-gradient(180deg,#120720,#1d0b33 55%,#0d0518);text-align:center}
.caixa{max-width:820px;transform:translateY(-9vh)}
@media (min-width:760px){h1,p{white-space:nowrap}}
.palco{width:150px;height:150px;margin:0 auto;display:grid;place-items:center;perspective:600px;position:relative}
.palco::after{content:"";position:absolute;left:50%;bottom:4px;width:110px;height:26px;translate:-50% 0;border-radius:50%;
background:radial-gradient(closest-side,rgba(255,60,220,.45),transparent);animation:sombra 2.6s ease-in-out infinite alternate}
.cubo{--l:72px;width:var(--l);height:var(--l);position:relative;transform-style:preserve-3d;animation:gira 8s linear infinite,flutua 2.6s ease-in-out infinite alternate}
.cubo i{position:absolute;inset:0;border:3px solid #ff5cf0;
background:linear-gradient(150deg,rgba(190,120,255,.9),rgba(120,40,230,.88) 50%,rgba(70,15,170,.92));
box-shadow:inset 0 0 14px rgba(255,92,240,.85),0 0 18px rgba(255,46,224,.6)}
.cubo i::before{content:"";position:absolute;left:10%;top:8%;width:18%;height:55%;background:linear-gradient(rgba(255,255,255,.6),rgba(255,255,255,.15));transform:skewX(-12deg);box-shadow:14px 4px 0 -4px rgba(255,255,255,.3)}
.cubo i::after{content:"";position:absolute;right:12%;bottom:12%;width:14%;height:14%;background:#2a0560;box-shadow:-10px 0 0 #2a0560,0 -10px 0 #ff5cf0,-10px -20px 0 #2a0560,-20px -10px 0 #3c0a85}
.cubo i:nth-child(5){background:linear-gradient(135deg,rgba(240,200,255,.9),rgba(185,120,255,.88));box-shadow:inset 0 0 14px rgba(255,92,240,.85),0 0 20px rgba(255,46,224,.6)}
.cubo i:nth-child(5)::after{display:none}
.cubo i:nth-child(1){transform:translateZ(calc(var(--l)/2))}
.cubo i:nth-child(2){transform:rotateY(180deg) translateZ(calc(var(--l)/2))}
.cubo i:nth-child(3){transform:rotateY(90deg) translateZ(calc(var(--l)/2))}
.cubo i:nth-child(4){transform:rotateY(-90deg) translateZ(calc(var(--l)/2))}
.cubo i:nth-child(5){transform:rotateX(90deg) translateZ(calc(var(--l)/2))}
.cubo i:nth-child(6){transform:rotateX(-90deg) translateZ(calc(var(--l)/2))}
.palco b{position:absolute;width:6px;height:6px;background:#ffb3f7;box-shadow:0 0 8px #ff2ee0;animation:brilha 2s ease-in-out infinite}
.palco b:nth-of-type(1){left:14px;top:26px}.palco b:nth-of-type(2){right:12px;top:52px;animation-delay:.7s}.palco b:nth-of-type(3){left:26px;bottom:36px;animation-delay:1.3s;width:4px;height:4px}
@keyframes gira{from{rotate:x -22deg;transform:rotateY(0)}to{rotate:x -22deg;transform:rotateY(360deg)}}
@keyframes flutua{to{translate:0 -10px}}@keyframes sombra{to{scale:.8;opacity:.6}}@keyframes brilha{50%{opacity:.15;scale:.6}}
h1{font-size:34px;letter-spacing:-.02em;margin:18px 0 10px}
p{color:#d9c8ee;line-height:1.55;margin:0 0 10px}
.cta{display:inline-flex;gap:8px;align-items:center;margin-top:18px;background:#5865f2;color:#fff;text-decoration:none;font-weight:700;padding:13px 20px;border-radius:12px}
.adm{display:block;margin-top:26px;color:#a58cc4;font-size:13px}
.estrelas i{position:fixed;width:2px;height:2px;background:#fff;opacity:.6;animation:p 3s infinite}@keyframes p{50%{opacity:.1}}
</style></head><body>
<div class="estrelas">${Array.from({ length: 60 }, (_, i) => `<i style="left:${(i * 37) % 100}%;top:${(i * 53) % 100}%;animation-delay:${(i % 7) * .4}s"></i>`).join("")}</div>
<div class="caixa">
  <div class="palco" role="img" aria-label="NFT-SE"><div class="cubo"><i></i><i></i><i></i><i></i><i></i><i></i></div><b></b><b></b><b></b></div>
  <h1>🔧 Estamos arrumando a casa</h1>
  <p>O catálogo da NFT-SE está em manutenção para ganhar um visual novo.</p>
  <p>Volte daqui a pouco! Enquanto isso, a gente segue no Discord.</p>
  <a class="cta" href="https://discord.gg/A2DhpT2kh" target="_blank" rel="noopener">Ir para o Discord</a>
  <a class="adm" href="/api/login-discord">Sou da equipe · entrar</a>
</div></body></html>`;

function enviarManutencao(res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.status(200).send(PAGINA_MANUTENCAO);
}

// Botãozinho só para admins: mostra se o site está trancado e liga/desliga a manutenção.
function barraAdmin(ligada) {
  return `<div id="barraManutencao" style="position:fixed;left:14px;bottom:14px;z-index:99999;display:flex;gap:10px;align-items:center;
padding:9px 12px;border-radius:12px;font:600 13px system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35);
background:${ligada ? "#ffc93c" : "#1b2c5a"};color:${ligada ? "#1a0f00" : "#fff"}">
<span>${ligada ? "🔒 Site trancado: só admins veem" : "🔓 Site aberto"}</span>
<button type="button" style="font:700 12px system-ui,sans-serif;border:0;border-radius:8px;padding:7px 10px;cursor:pointer;background:#fff;color:#14213d">${ligada ? "Destrancar" : "Trancar"}</button>
<script>(function(){var b=document.querySelector("#barraManutencao button");b.onclick=function(){
if(!confirm(${ligada ? "\"Abrir o site para todo mundo de novo?\"" : "\"Trancar o site? Só quem é admin vai conseguir entrar.\""}))return;
b.disabled=true;fetch("/api/admin",{method:"POST",headers:{"Content-Type":"application/json","x-sessao-token":localStorage.getItem("nftse_token")||""},
body:JSON.stringify({acao:"manutencao",ligar:${ligada ? "false" : "true"}})}).then(function(r){if(!r.ok)throw 0;location.reload();})
.catch(function(){b.disabled=false;alert("Não deu certo. Tente de novo.");});};})();<\/script></div>`;
}

export default async function handler(req, res) {
  if (req.query && req.query.salaimg) return enviarImagemSala(req, res);
  const manutencao = await emManutencao();

  if (req.query && req.query.visitante) {
    if (manutencao) return enviarManutencao(res);
    const pagina = lerPagina();
    if (!pagina.includes(MARCA_SESSAO)) return res.status(500).json({ ok: false, estado: "INDISPONIVEL" });
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(await comSala(await paginaVisitante()));
  }

  const sessao = await exigirSessao(req, res);
  if (!sessao) return;
  const admin = await ehAdmin(sessao);
  if (manutencao && !admin && !(await temCargoTestador(sessao.discordUserId))) return enviarManutencao(res);

  const pagina = lerPagina();
  if (!pagina.includes(MARCA_SESSAO)) {
    // Acontece quando privado/catalogo.html é substituído por uma versão sem a
    // linha "const SESSAO_INICIAL = /*SESSAO*/null;". Aparece nos logs da Vercel.
    console.error(`[api/app] privado/catalogo.html sem a marca ${MARCA_SESSAO}; catálogo não entregue.`);
    return res.status(500).json({ ok: false, estado: "INDISPONIVEL" });
  }

  // JSON com "<" escapado para não fechar o <script> se o nick tiver algo estranho.
  const dados = JSON.stringify({ habboName: sessao.habboName, discordUserId: sessao.discordUserId })
    .replace(/</g, "\\u003c");

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  let html = await comSala(pagina.replace(MARCA_SESSAO, dados));
  if (admin) html = html.replace(/<\/body>(?![\s\S]*<\/body>)/, () => barraAdmin(manutencao) + "</body>");
  return res.status(200).send(html);
}
