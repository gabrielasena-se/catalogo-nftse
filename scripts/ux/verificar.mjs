#!/usr/bin/env node
// VERIFICAÇÃO DE EXPERIÊNCIA DO USUÁRIO E ACESSIBILIDADE DA V2 — o "portão" do design system.
//
//   npm run ux          confere os arquivos da v2 contra o design system (sai com 1 se algo ✖ falhar)
//   npm run ux:doc      regenera a parte automática de /v2/design-system.html (tokens, contraste e
//                       componentes, lidos de public/v2/ds.css) e depois confere tudo
//
// Avisos (⚠) não bloqueiam. Quem usa: o skill .claude/skills/ux-acessibilidade, o gancho Stop do
// Claude (.claude/hooks/portao-ux.mjs) e o GitHub Actions (.github/workflows/ux.yml).
// Explicação de cada regra: .claude/skills/ux-acessibilidade/SKILL.md. Achados e pendências: docs/ux.md.

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
const GERAR_DOC = process.argv.includes("--doc");
const falhas = [], avisos = [], oks = [];
const falha = (m) => falhas.push(m), aviso = (m) => avisos.push(m), ok = (m) => oks.push(m);
const caminho = (p) => join(RAIZ, p);
const ler = (p) => readFileSync(caminho(p), "utf8").replace(/\r\n/g, "\n");

const DIR = "public/v2";
const DS = `${DIR}/ds.css`, DOC = `${DIR}/design-system.html`;
const arquivosV2 = readdirSync(caminho(DIR)).filter((n) => /\.(css|js|html)$/.test(n)).map((n) => `${DIR}/${n}`);
const css = arquivosV2.filter((f) => f.endsWith(".css"));
const js = arquivosV2.filter((f) => f.endsWith(".js"));

// ------------------------------------------------------------------ leitura do ds.css
const textoDS = ler(DS);
const linhaDe = (texto, i) => texto.slice(0, i).split("\n").length;
const inicioTokens = textoDS.indexOf("html.v2{");
const fimTokens = textoDS.indexOf("\n}", inicioTokens) + 2;
const blocoTokens = textoDS.slice(inicioTokens, fimTokens);

// tokens: --ds-nome:valor;  /* comentário */   (o grupo vem do último comentário sozinho na linha)
const tokens = [];
let grupo = "";
for (const linha of blocoTokens.split("\n")) {
  const g = linha.match(/^\s*\/\*\s*(.+?)\s*\*\/\s*$/);
  if (g) { grupo = g[1]; continue; }
  for (const m of linha.matchAll(/--ds-([a-z0-9-]+)\s*:\s*([^;]+);(?:\s*\/\*\s*(.+?)\s*\*\/)?/g)) {
    tokens.push({ nome: m[1], valor: m[2].trim(), uso: (m[3] || "").trim(), grupo });
  }
}
const valorToken = Object.fromEntries(tokens.map((t) => [t.nome, t.valor]));

// componentes: cabeçalhos "/* C<n>. Nome: descrição ... */" do ds.css
const componentes = [...textoDS.matchAll(/\/\*\s*(C\d+[a-z0-9]*)\.\s*([\s\S]*?)\*\//g)].map((m) => {
  const texto = m[2].replace(/\s+/g, " ").trim();
  const ponto = texto.search(/[.:(—]\s|\s—\s/);
  return { id: m[1], titulo: (ponto > 0 ? texto.slice(0, ponto) : texto).trim(), texto };
});

// ordem natural (C2 < C2b < C2b2 < C3 < C10)
componentes.sort((a, b) => a.id.localeCompare(b.id, "pt", { numeric: true }));

// ------------------------------------------------------------------ contraste (WCAG 2.x)
function hexParaRgb(h) {
  h = h.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}
function luminancia(rgb) {
  const c = rgb.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function resolver(nome, n = 0) {
  const v = valorToken[nome];
  if (!v || n > 5) return null;
  const ref = v.match(/^var\(--ds-([a-z0-9-]+)\)$/);
  return ref ? resolver(ref[1], n + 1) : v;
}
function contraste(a, b) {
  const x = hexParaRgb(resolver(a) || ""), y = hexParaRgb(resolver(b) || "");
  if (!x || !y) return null;
  const [l1, l2] = [luminancia(x), luminancia(y)].sort((p, q) => q - p);
  return (l1 + 0.05) / (l2 + 0.05);
}
// texto pequeno precisa de 4,5:1 (AA). Pares que o design system promete:
const TEXTOS = ["texto", "texto-2", "texto-3", "primaria"];
const SUPERFICIES = ["fundo", "sup-0", "sup-1", "sup-2"];
const PARES_EXTRA = [
  ["primaria-texto", "primaria"], ["destaque-texto", "destaque"], ["sucesso-texto", "sucesso"],
  ["papel-texto", "papel"], ["papel-link", "papel"], ["papel-link-hover", "papel"],
  ["neve-texto", "neve"], ["neve-texto-2", "neve"], ["neve-link", "neve"], ["neve-link", "neve-suave"], ["neve-link", "neve-branco"], ["neve-texto", "neve-suave"],
  ["primaria-texto", "gradiente-azul"], ["primaria-texto", "gradiente-rosa"], ["primaria-texto", "gradiente-amarelo"],
  ["destaque-texto", "gradiente-azul"], ["destaque-texto", "gradiente-rosa"], ["destaque-texto", "gradiente-amarelo"],
  ["favorito", "sup-0"], ["favorito", "sup-1"], ["favorito", "sup-2"],
  ["ouro-texto", "ouro"], ["ouro-texto", "gradiente-azul"], ["ouro-texto", "gradiente-rosa"], ["ouro-texto", "gradiente-amarelo"],
];
const paresContraste = [
  ...TEXTOS.flatMap((t) => SUPERFICIES.map((s) => [t, s])),
  ...PARES_EXTRA,
].map(([t, s]) => ({ texto: t, fundo: s, razao: contraste(t, s) }));

function conferirContraste() {
  let n = 0;
  for (const p of paresContraste) {
    if (p.razao === null) { if (valorToken[p.texto] && valorToken[p.fundo]) aviso(`Contraste: não deu para calcular --ds-${p.texto} sobre --ds-${p.fundo} (use hex nos tokens de cor).`); else falha(`Contraste: o token --ds-${p.texto} ou --ds-${p.fundo} não existe.`); continue; }
    if (p.razao < 4.5) falha(`Contraste: --ds-${p.texto} sobre --ds-${p.fundo} dá ${p.razao.toFixed(2)}:1 (mínimo 4,5:1 para texto). Ajuste o token em ${DS}.`);
    else n++;
  }
  if (n === paresContraste.length) ok(`Contraste AA (4,5:1) em todos os ${n} pares de texto × superfície do design system.`);
}

// ------------------------------------------------------------------ regras do CSS
// devolve as regras "seletor{declarações}" mais internas, com a linha onde começam
function regras(texto) {
  const semComentario = texto.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  return [...semComentario.matchAll(/([^{}]*)\{([^{}]*)\}/g)].map((m) => ({
    seletor: m[1].trim().replace(/\s+/g, " "),
    decls: m[2],
    inicio: m.index + m[1].length,   // posição da chave "{"
    linha: linhaDe(semComentario, m.index + m[1].length - m[1].trimStart().length),
  }));
}
const declaracoes = (decls) => [...decls.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)].map((m) => ({ prop: m[1], valor: m[2].replace(/!important/g, "").trim() }));

function conferirCSS() {
  const achados = { cor: [], raio: [], espaco: [], fonte: [], sombra: [], foco: [] };
  for (const f of css) {
    const texto = ler(f);
    const ehDS = f === DS;
    const iniAchat = texto.indexOf("/* >>> achatamento"), fimAchat = texto.indexOf("/* <<< achatamento");
    for (const r of regras(texto)) {
      if (ehDS && r.inicio >= inicioTokens && r.inicio < fimTokens) continue;          // a camada de tokens pode ter valores crus
      const noAchatamento = ehDS && iniAchat >= 0 && r.inicio > iniAchat && r.inicio < fimAchat;
      const onde = `${f}:${r.linha} (${r.seletor.slice(0, 70)})`;
      for (const { prop, valor } of declaracoes(r.decls)) {
        const semUrl = valor.replace(/url\([^)]*\)/g, "");
        if (!noAchatamento && /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/.test(semUrl)) achados.cor.push(`${onde}: ${prop}:${valor}`);
        if (prop === "border-radius" || /^border-(top|bottom)-(left|right)-radius$/.test(prop)) {
          const partes = valor.replace(/\//g, " ").split(/\s+(?![^(]*\))/).filter(Boolean);
          if (!partes.every((p) => /^(0|0px|50%|[0-4](\.\d+)?px|var\(--ds-raio-[a-z]+\))$/.test(p))) achados.raio.push(`${onde}: border-radius:${valor}`);
        }
        if (prop === "letter-spacing") {
          const m = valor.match(/^(-?[\d.]+)(em|px)?$/);
          const n = m ? parseFloat(m[1]) : NaN;
          const passou = !m ? valor !== "normal" && valor !== "0" : m[2] === "px" ? n > 0.5 || n < -0.5 : n > 0.04 || n < -0.02;
          if (passou) achados.espaco.push(`${onde}: letter-spacing:${valor}`);
        }
        if (prop === "font-family" && !/^(var\(--ds-fonte-[a-z]+\)|inherit)$/.test(valor)) achados.fonte.push(`${onde}: font-family:${valor}`);
        if (prop === "font" && !/var\(--ds-fonte-[a-z]+\)|^inherit$/.test(valor)) achados.fonte.push(`${onde}: font:${valor}`);
        if (!noAchatamento && prop === "box-shadow" && !/^(none|var\(--ds-sombra-flutuante\)|0 0 0 \d+(\.\d+)?px var\(--ds-[a-z0-9-]+\))$/.test(valor)) achados.sombra.push(`${onde}: box-shadow:${valor}`);
        if (!noAchatamento && prop === "text-shadow" && valor !== "none") achados.sombra.push(`${onde}: text-shadow:${valor}`);
        if (prop === "outline" && /^(none|0)$/.test(valor) && !/:focus|focus-within|input|select|textarea/.test(r.seletor)) achados.foco.push(onde);
      }
    }
    // movimento: animação sem "reduzir movimento" no mesmo arquivo
    const temAnimacao = /@keyframes|animation(-name)?\s*:\s*(?!none)[a-z]/i.test(texto.replace(/\/\*[\s\S]*?\*\//g, ""));
    if (temAnimacao && !/prefers-reduced-motion/.test(texto)) falha(`${f}: tem animação mas não tem @media(prefers-reduced-motion:reduce) para desligá-la.`);
  }
  const relatar = (lista, regra, rotulo) => {
    if (!lista.length) return ok(rotulo);
    falha(`${regra}\n      ` + lista.slice(0, 12).join("\n      ") + (lista.length > 12 ? `\n      … e mais ${lista.length - 12}` : ""));
  };
  relatar(achados.cor, "Cor crua fora dos tokens (use var(--ds-…); token novo vai no bloco html.v2{} do ds.css):", "Cores só por token.");
  relatar(achados.raio, "Raio fora da regra \"uma forma só\" (use --ds-raio-p/m/g, 50% só para foto, --ds-raio-capsula só para contador):", "Raios só por token (forma única).");
  relatar(achados.espaco, "Espaço entre letras acima do permitido (máx. .04em, ou .5px; overline usa .04em):", "Espaçamento entre letras dentro do limite.");
  relatar(achados.fonte, "Fonte fora dos tokens (use var(--ds-fonte-titulo|texto|marca|rotulo)):", "Fontes só por token.");
  relatar(achados.sombra, "Sombra fora da regra (só var(--ds-sombra-flutuante) em camadas que flutuam, ou anel 0 0 0 Npx em estado):", "Sombras só em camadas que flutuam.");
  if (achados.foco.length) aviso("outline:none fora de campo ou de :focus — confira se o foco continua visível:\n      " + achados.foco.slice(0, 8).join("\n      "));
}

// ------------------------------------------------------------------ tokens usados existem?
function conferirTokensUsados() {
  const definidos = new Set(tokens.map((t) => t.nome));
  const faltando = new Set(), usados = new Set();
  for (const f of arquivosV2) {
    for (const m of ler(f).matchAll(/var\(--ds-([a-z0-9-]+)/g)) { usados.add(m[1]); if (!definidos.has(m[1])) faltando.add(`--ds-${m[1]} (em ${f})`); }
  }
  if (faltando.size) falha("Token usado e não definido no ds.css: " + [...faltando].join(", "));
  else ok(`Todos os tokens usados existem (${definidos.size} definidos).`);
  const sobrando = [...definidos].filter((n) => !usados.has(n) && !(textoDS.slice(inicioTokens, fimTokens).match(new RegExp(`var\\(--ds-${n}\\)`))));
  if (sobrando.length) aviso("Token definido e não usado: " + sobrando.map((n) => "--ds-" + n).join(", "));
}

// ------------------------------------------------------------------ JavaScript da v2
function conferirJS() {
  const problemas = [];
  for (const f of js) {
    const linhas = ler(f).split("\n");
    linhas.forEach((l, i) => {
      const janela = linhas.slice(i, i + 9).join("\n");
      // botão criado no script precisa de nome acessível: texto ou aria-label
      if (/criar\("button"|createElement\("button"\)/.test(l) && !/aria-label|textContent|appendChild\(t\)|linkComIcone/.test(janela)) problemas.push(`${f}:${i + 1}: botão sem texto nem aria-label.`);
      // div/span clicável não chega pelo teclado: use <button> ou <a>
      if (/criar\("(div|span)"|createElement\("(div|span)"\)/.test(l)) {
        const v = (l.match(/var\s+(\w+)\s*=/) || [])[1];
        if (v && new RegExp(`${v}\\.addEventListener\\("click"`).test(janela) && !new RegExp(`${v}\\.(tabIndex|setAttribute\\("role")`).test(janela)) problemas.push(`${f}:${i + 1}: elemento "${v}" com clique e sem ser botão/link (teclado não alcança).`);
      }
    });
    if (/localStorage|sessionStorage/.test(linhas.join("\n"))) aviso(`${f}: usa armazenamento do navegador — registre em public/cookies.html (skill seguranca, seção 6).`);
  }
  if (problemas.length) falha("Acessibilidade no JavaScript da v2:\n      " + problemas.join("\n      "));
  else ok("Botões criados pelo script têm nome acessível; nada clicável fora de botão/link.");
}

// ------------------------------------------------------------------ documentação gerada
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ehCor = (v) => /^#[0-9a-fA-F]{3,8}$|^rgba?\(/.test(v);
function htmlGerado() {
  const linhasTokens = tokens.map((t) => {
    const v = resolver(t.nome) || t.valor;
    const amostra = ehCor(v) ? `<span style="display:inline-block;width:14px;height:14px;border-radius:4px;vertical-align:-2px;margin-right:6px;background:${esc(v)};box-shadow:inset 0 0 0 1px rgba(255,255,255,.18)"></span>` : "";
    return `      <tr><td><code>--ds-${esc(t.nome)}</code></td><td>${amostra}<code>${esc(t.valor)}</code></td><td>${esc(t.uso || t.grupo)}</td></tr>`;
  }).join("\n");
  const linhasContraste = paresContraste.filter((p) => p.razao !== null).map((p) =>
    `      <tr><td><code>--ds-${p.texto}</code> sobre <code>--ds-${p.fundo}</code></td><td>${p.razao.toFixed(2).replace(".", ",")}:1</td><td>${p.razao >= 7 ? "AAA" : p.razao >= 4.5 ? "AA" : "reprova"}</td></tr>`).join("\n");
  const listaComp = componentes.map((c) => `      <li><b>${esc(c.id)}. ${esc(c.titulo)}</b> — ${esc(c.texto.slice(c.titulo.length).replace(/^[\s.:—-]+/, ""))}</li>`).join("\n");
  return `<!-- >>> gerado por "npm run ux:doc" a partir de public/v2/ds.css — não edite à mão -->
  <h2 id="referencia">Referência gerada</h2>
  <p class="nota">Esta parte é montada a partir do próprio <code>ds.css</code>. Token ou componente novo aparece aqui ao rodar <code>npm run ux:doc</code>; o <code>npm run ux</code> reprova se ela estiver desatualizada.</p>
  <h3>Todos os tokens</h3>
  <table class="tabela">
    <thead><tr><th>Token</th><th>Valor</th><th>Uso</th></tr></thead>
    <tbody>
${linhasTokens}
    </tbody>
  </table>
  <h3>Contraste dos pares de texto</h3>
  <p class="nota">WCAG 2.2: texto comum precisa de 4,5:1 (AA); 7:1 é AAA. Calculado dos tokens.</p>
  <table class="tabela">
    <thead><tr><th>Par</th><th>Razão</th><th>Nível</th></tr></thead>
    <tbody>
${linhasContraste}
    </tbody>
  </table>
  <h3>Componentes</h3>
  <ul class="lista-componentes">
${listaComp}
  </ul>
  <!-- <<< gerado -->`;
}
function conferirDoc() {
  let doc = ler(DOC);
  const ini = doc.indexOf("<!-- >>> gerado"), fim = doc.indexOf("<!-- <<< gerado -->");
  const novo = htmlGerado();
  const atual = ini >= 0 && fim > ini ? doc.slice(ini, fim + "<!-- <<< gerado -->".length) : null;
  if (GERAR_DOC) {
    doc = atual ? doc.replace(atual, () => novo) : doc.replace("</main>", () => novo + "\n</main>");
    writeFileSync(caminho(DOC), doc.replace(/\n/g, "\r\n"));
    ok(`${DOC}: referência gerada (${tokens.length} tokens, ${paresContraste.length} pares de contraste, ${componentes.length} componentes).`);
  } else if (atual !== novo) {
    falha(`${DOC}: a referência gerada está desatualizada em relação ao ds.css. Rode "npm run ux:doc".`);
  } else ok(`Documentação do design system em dia (${tokens.length} tokens, ${componentes.length} componentes).`);
  doc = ler(DOC);
  if (!/<html[^>]*lang="pt-BR"/.test(doc)) falha(`${DOC}: falta lang="pt-BR" no <html>.`);
  if (!/name="viewport"/.test(doc)) falha(`${DOC}: falta a meta viewport.`);
  if (!/href="\/v2\/ds\.css/.test(doc)) falha(`${DOC}: precisa carregar /v2/ds.css (a referência mostra os componentes reais).`);
}

// ------------------------------------------------------------------ execução
conferirTokensUsados();
conferirContraste();
conferirCSS();
conferirJS();
conferirDoc();
const semDescricao = componentes.filter((c) => c.texto.length <= c.titulo.length + 2).map((c) => c.id);
if (semDescricao.length) aviso("Componente sem descrição no cabeçalho do ds.css (aparece vazio na documentação): " + semDescricao.join(", "));
if (!existsSync(caminho("docs/ux.md"))) aviso("docs/ux.md não existe (achados e pendências de UX).");

for (const m of oks) console.log("✔ " + m);
for (const m of avisos) console.log("⚠ " + m);
for (const m of falhas) console.log("✖ " + m);
console.log(falhas.length ? `\nREPROVADO (${falhas.length} item(ns)).` : `\nAPROVADO${avisos.length ? ` (com ${avisos.length} aviso(s))` : ""}.`);
process.exit(falhas.length ? 1 : 0);
