#!/usr/bin/env node
// VERIFICAÇÃO DE SEGURANÇA E PROTEÇÃO DE DADOS — o "portão" de entrega do projeto.
//
//   npm run seguranca            tudo (inclui npm audit, que usa a internet)
//   npm run seguranca -- --rapido   sem o npm audit (usado pelo gancho do Claude quando
//                                   package.json/package-lock.json não mudaram)
//
// Sai com código 1 se algum item OBRIGATÓRIO falhar (✖). Avisos (⚠) não bloqueiam.
// Quem usa: o skill .claude/skills/seguranca, o gancho Stop do Claude (.claude/hooks) e o
// GitHub Actions (.github/workflows/seguranca.yml). Explicação de cada regra: docs/seguranca.md.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const RAPIDO = process.argv.includes("--rapido");
const falhas = [], avisos = [], oks = [];
const falha = (m) => falhas.push(m), aviso = (m) => avisos.push(m), ok = (m) => oks.push(m);
const ler = (p) => readFileSync(join(RAIZ, p), "utf8");
const rel = (p) => relative(RAIZ, p).split(sep).join("/");

function arquivos(dir, filtro) {
  const base = join(RAIZ, dir);
  if (!existsSync(base)) return [];
  const saida = [];
  for (const nome of readdirSync(base)) {
    const p = join(base, nome);
    if (statSync(p).isDirectory()) saida.push(...arquivos(rel(p), filtro));
    else if (filtro.test(nome)) saida.push(rel(p));
  }
  return saida;
}

// ---------------------------------------------------------------- 1. Cabeçalhos e CSP
function cabecalhos() {
  let cfg;
  try { cfg = JSON.parse(ler("vercel.json")); } catch (e) { return falha("vercel.json ilegível: " + e.message); }
  const regra = (cfg.headers || []).find((h) => h.source === "/(.*)");
  if (!regra) return falha('vercel.json sem bloco "headers" para "/(.*)" (CSP e cabeçalhos de segurança).');
  const h = Object.fromEntries(regra.headers.map((x) => [x.key.toLowerCase(), x.value]));
  const csp = h["content-security-policy"];
  if (!csp) falha("CSP ausente em vercel.json.");
  else {
    const diretivas = Object.fromEntries(csp.split(";").map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([k, ...v]) => [k, v]));
    for (const [d, esperado] of [["object-src", "'none'"], ["frame-ancestors", "'none'"], ["base-uri", "'self'"], ["default-src", "'self'"]]) {
      if (!(diretivas[d] || []).includes(esperado)) falha(`CSP: ${d} precisa ser ${esperado}.`);
    }
    for (const d of ["script-src", "connect-src", "default-src", "frame-src", "form-action"]) {
      const v = diretivas[d] || [];
      if (v.includes("*") || v.includes("https:") || v.includes("http:") || v.includes("data:")) falha(`CSP: ${d} não pode liberar "*", "https:", "http:" ou "data:".`);
    }
    if ((diretivas["script-src"] || []).includes("'unsafe-eval'")) falha("CSP: 'unsafe-eval' é proibido.");
    if ((diretivas["script-src"] || []).includes("'unsafe-inline'")) aviso("CSP: script-src ainda usa 'unsafe-inline' (dívida conhecida; plano em docs/seguranca.md).");
    ok("CSP com object-src, frame-ancestors, base-uri e origens explícitas.");
  }
  const exigidos = {
    "strict-transport-security": /max-age=\d{7,}/,
    "x-content-type-options": /^nosniff$/,
    "referrer-policy": /strict-origin|same-origin|no-referrer/,
    "permissions-policy": /camera=\(\)/,
    "x-frame-options": /^DENY$/i
  };
  for (const [k, re] of Object.entries(exigidos)) if (!re.test(h[k] || "")) falha(`Cabeçalho ${k} ausente ou fraco em vercel.json.`);
}

// ---------------------------------------------------------------- 2. Dependências (CVE)
function dependencias() {
  if (RAPIDO) return aviso("npm audit pulado (--rapido).");
  const r = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["audit", "--json", "--omit=dev"], { cwd: RAIZ, encoding: "utf8", shell: process.platform === "win32", timeout: 120000 });
  let rel;
  try { rel = JSON.parse(r.stdout); } catch { return aviso("npm audit não rodou (sem internet?). Rode manualmente: npm audit"); }
  const v = (rel.metadata && rel.metadata.vulnerabilities) || {};
  const graves = (v.high || 0) + (v.critical || 0);
  if (graves) falha(`npm audit: ${v.critical || 0} crítica(s) e ${v.high || 0} alta(s) em dependências de produção. Rode "npm audit" e "npm audit fix".`);
  else if ((v.moderate || 0) + (v.low || 0)) aviso(`npm audit: ${v.moderate || 0} moderada(s), ${v.low || 0} baixa(s).`);
  else ok("npm audit: nenhuma vulnerabilidade conhecida (CVE/GHSA) em produção.");
}

// ---------------------------------------------------------------- 3. Segredos
const PADROES_SEGREDO = [
  [/APP_USR-\d{6,}-\d{6}-[0-9a-f]{20,}/, "Access Token de produção do Mercado Pago"],
  [/TEST-\d{10,}-\d{6}-[0-9a-f]{20,}/, "Access Token de teste do Mercado Pago"],
  [/[MN][A-Za-z\d_-]{23,27}\.[\w-]{6}\.[\w-]{27,}/, "token de bot do Discord"],
  [/-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/, "chave privada"],
  [/discord(app)?\.com\/api\/webhooks\/\d+\/[\w-]{30,}/, "URL de webhook do Discord"],
  [/https:\/\/(?!exemplo\.|example\.)[a-z0-9-]+\.upstash\.io/, "URL do Upstash (use variável de ambiente)"]
];
function segredos() {
  let lista;
  try {
    lista = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: RAIZ, encoding: "utf8" }).split("\n").filter(Boolean);
  } catch { return aviso("git indisponível: varredura de segredos pulada."); }
  const envs = lista.filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !/\.example$/.test(f));
  if (envs.length) falha("Arquivo .env versionado ou fora do .gitignore: " + envs.join(", "));
  let achados = 0;
  for (const f of lista) {
    if (/\.(png|jpe?g|gif|webp|ico|swf|woff2?|ttf|zip|gz)$/i.test(f) || f.startsWith("node_modules/") || f === "package-lock.json") continue;
    let txt; try { txt = ler(f); } catch { continue; }
    if (txt.length > 5e6) continue;
    for (const [re, nome] of PADROES_SEGREDO) if (re.test(txt)) { falha(`Possível segredo (${nome}) em ${f}.`); achados++; }
  }
  if (!achados && !envs.length) ok("Nenhum segredo aparente nos arquivos do repositório.");
}

// ---------------------------------------------------------------- 4. Rotas e autenticação
function rotas() {
  const inventario = JSON.parse(ler("scripts/seguranca/rotas-publicas.json"));
  const publicos = inventario.arquivosSemSessao || {};
  for (const f of arquivos("api", /\.js$/)) {
    if (/\/_[^/]+\.js$/.test(f)) continue;   // _arquivo.js não vira rota na Vercel
    const txt = ler(f);
    if (/exigirSessao|exigirAdmin|verifyKey/.test(txt)) continue;
    if (publicos[f]) continue;
    falha(`${f} não exige sessão/assinatura e não está em scripts/seguranca/rotas-publicas.json.`);
  }
  const funcoes = arquivos("api", /\.js$/).filter((f) => !/\/_[^/]+\.js$/.test(f)).length;
  if (funcoes > 12) falha(`api/ tem ${funcoes} funções; o plano da Vercel aceita 12.`);
  ok(`Rotas da API conferidas (${funcoes} funções).`);
}

// ---------------------------------------------------------------- 5. Padrões perigosos (XSS, injeção)
function padroes() {
  const servidor = [...arquivos("api", /\.js$/), ...arquivos("lib", /\.js$/)];
  const cliente = [...arquivos("public", /\.(js|html)$/), ...arquivos("privado", /\.html$/)];
  const regras = [
    [servidor.concat(cliente), /\beval\s*\(|new\s+Function\s*\(|set(Timeout|Interval)\s*\(\s*["'`]/, "eval/new Function/setTimeout com texto"],
    [servidor, /require\(["']child_process["']\)|from\s+["']node:child_process["']|from\s+["']child_process["']/, "child_process no servidor"],
    [servidor, /redis\([^)]*\$\{\s*(req\.|corpo\.|body\.)/, "chave do Redis montada direto com dado da requisição (valide antes)"],
    [servidor, /res\.(send|end)\([^)]*req\.(query|body)/, "dado da requisição devolvido cru na resposta (XSS refletido)"],
    [cliente, /\son[a-z]+="[^"]*\$\{/, "handler inline (on...=) com ${} interpolado: use data-* + this.dataset"],
    [cliente, /href="\$\{(?!esc\(|[A-Z][A-Z0-9_]*\})/, "href montado com ${} sem esc() (constantes MAIÚSCULAS são permitidas)"]
  ];
  let n = 0;
  for (const [lista, re, nome] of regras) {
    for (const f of lista) {
      const linhas = ler(f).split("\n");
      linhas.forEach((l, i) => { if (re.test(l)) { falha(`${nome}: ${f}:${i + 1}`); n++; } });
    }
  }
  for (const f of cliente) {
    if (f === "public/index.html") continue;   // troca a página de entrada pelo catálogo (document.write controlado)
    if (/document\.write\s*\(/.test(ler(f))) { falha(`document.write fora de public/index.html: ${f}`); n++; }
  }
  if (!n) ok("Nenhum padrão perigoso (eval, handler inline com dado, chave Redis crua, document.write).");
}

// ---------------------------------------------------------------- 6. Pagamento (Mercado Pago)
function pagamento() {
  const sacola = ler("api/sacola.js"), pix = ler("lib/pix.js");
  if (!/assinaturaWebhookValida\(/.test(sacola) || !/timingSafeEqual/.test(pix)) falha("Webhook do Mercado Pago sem conferência de assinatura (assinaturaWebhookValida).");
  else ok("Webhook do Mercado Pago confere a assinatura HMAC.");
  if (!/nunca vem do navegador|lerPrecos\(\)/.test(sacola)) falha("api/sacola.js: o preço precisa ser calculado no servidor (lerPrecos).");
  if (/card_?number|security_?code|cvv/i.test(sacola + pix)) falha("Dados de cartão no nosso servidor: o cartão só pode ser digitado no Mercado Pago.");
}

// ---------------------------------------------------------------- 7. LGPD (cookies e políticas)
function lgpd() {
  for (const f of ["public/privacidade.html", "public/cookies.html", "public/consentimento.js"]) if (!existsSync(join(RAIZ, f))) falha(`Falta ${f}.`);
  if (existsSync(join(RAIZ, "privado/catalogo.html"))) {
    const cat = ler("privado/catalogo.html");
    if (!/consentimento\.js/.test(cat)) falha("privado/catalogo.html não carrega /consentimento.js (aviso de cookies).");
    if (!/privacidade\.html/.test(cat) || !/cookies\.html/.test(cat)) falha("Rodapé do catálogo sem links para as políticas.");
    if (/localStorage\.setItem\("nftse_visitante"/.test(cat) && !/permitido\("estatisticas"\)/.test(cat)) falha("ID de visitante gravado sem checar o consentimento de estatísticas.");
  }
  if (existsSync(join(RAIZ, "public/privacidade.html")) && /\[PREENCHER/.test(ler("public/privacidade.html"))) aviso("Política de Privacidade ainda tem campos [PREENCHER] (controlador, CNPJ, encarregado).");
  // armazenamento novo no navegador precisa estar listado na Política de Cookies
  if (existsSync(join(RAIZ, "public/cookies.html")) && existsSync(join(RAIZ, "privado/catalogo.html"))) {
    const politica = ler("public/cookies.html");
    const usados = new Set([...ler("privado/catalogo.html").matchAll(/(?:local|session)Storage\.setItem\(\s*"(nftse_[a-z_0-9]+)"/g)].map((m) => m[1]));
    const faltando = [...usados].filter((k) => !politica.includes(k));
    if (faltando.length) aviso("Chaves de armazenamento não citadas na Política de Cookies: " + faltando.join(", "));
  }
  ok("Aviso de cookies e políticas presentes.");
}

// ---------------------------------------------------------------- 8. Testes de segurança
function testes() {
  if (!existsSync(join(RAIZ, "tests/seguranca.test.js"))) return falha("Falta tests/seguranca.test.js.");
  const r = spawnSync(process.execPath, ["--experimental-test-module-mocks", "--test", "tests/seguranca.test.js"], { cwd: RAIZ, encoding: "utf8", timeout: 120000 });
  if (r.status !== 0) falha("tests/seguranca.test.js falhou:\n" + (r.stdout || "").split("\n").filter((l) => /✖|not ok|Error|expected|actual/.test(l)).slice(0, 15).join("\n"));
  else ok("tests/seguranca.test.js passou.");
}

for (const etapa of [cabecalhos, dependencias, segredos, rotas, padroes, pagamento, lgpd, testes]) {
  try { etapa(); } catch (e) { falha(`${etapa.name}: erro ao verificar: ${e.message}`); }
}

console.log("\n=== Verificação de segurança e proteção de dados ===");
oks.forEach((m) => console.log("✔ " + m));
avisos.forEach((m) => console.log("⚠ " + m));
falhas.forEach((m) => console.log("✖ " + m));
console.log(falhas.length ? `\nREPROVADO: ${falhas.length} item(ns) obrigatório(s).` : "\nAPROVADO" + (avisos.length ? ` (com ${avisos.length} aviso(s))` : "") + ".");
process.exit(falhas.length ? 1 : 0);
