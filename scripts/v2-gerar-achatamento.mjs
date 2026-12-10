// Gera o bloco "achatamento" de public/v2/ds.css a partir do CSS do catálogo:
// lista os seletores que desenham sombra (box-shadow/text-shadow/drop-shadow em hover) ou borda
// de cor fixa, tirando as ilustrações (cubo da marca, Caixas Misteriosas, cartas, confete).
// Uma lista explícita custa bem menos para o navegador do que "*:not(...)".
// Uso: node scripts/v2-gerar-achatamento.mjs   (rode de novo quando o catálogo mudar)
import { readFileSync, writeFileSync } from "node:fs";

const RAIZ = new URL("../", import.meta.url);
const html = readFileSync(new URL("privado/catalogo.html", RAIZ), "utf8");
const css = (html.match(/<style[^>]*>([\s\S]*?)<\/style>/) || [, ""])[1].replace(/\/\*[\s\S]*?\*\//g, "");

const ILUSTRACAO = /cubo3d|cubo-logo|\.mesa|rec-vitrine|rec-caixa|cx-magica|costas|festa|carta-premio|\.palco|carta-leque|\.voo|caixa|confete|estrela|ceu|brilho|holo/;
const ESTADO = /:hover|:focus|:active|\[aria-|\.ativ|\.presa|\.sel|\.pode|\.feito|\.tem\b|:checked/;

const sombra = new Set(), borda = new Set();
for (const m of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
  const corpo = m[2];
  for (let sel of m[1].split(",")) {
    sel = sel.trim().replace(/\s+/g, " ");
    if (!sel || /^(\d+%|from|to)$/.test(sel) || ILUSTRACAO.test(sel) || /::-webkit|:has\(|-webkit-autofill/.test(sel)) continue;
    // anel de seleção/foco ("0 0 0 2px") num estado é informação, não enfeite: fica
    const anel = ESTADO.test(sel) && (/box-shadow:\s*0 0 0 \d|box-shadow:[^;]*[\s,]0 0 0 \d/.test(corpo) || !/box-shadow:(?!\s*none)/.test(corpo));
    if (/(box-shadow|text-shadow):(?!\s*none)/.test(corpo) && !anel) sombra.add(sel);
    if (/border(-(top|bottom|left|right))?:[^;]*(rgba\(|#[0-9a-f]{3,6}|var\(--(linha|topo-linha|ouro)\))/i.test(corpo) && !ESTADO.test(sel) && !sel.includes("::")) borda.add(sel);
  }
}

// Sombra: lista simples com !important (some em qualquer estado).
// Borda: dentro de :where(), com peso de "html.v2 + 1 classe": ganha da regra base do catálogo
// e perde para os estados (selecionado, hover), que continuam aparecendo.
const bloco = [
  "/* >>> achatamento (gerado por scripts/v2-gerar-achatamento.mjs; não edite à mão) */",
  [...sombra].map((x) => "html.v2 " + x).join(",\n") + "{box-shadow:none!important;text-shadow:none!important}",
  "html.v2 :where(" + [...borda].join(",\n") + "){border-color:var(--ds-fio)}",
  "/* <<< achatamento */"
].join("\n");

const alvo = new URL("public/v2/ds.css", RAIZ);
const ds = readFileSync(alvo, "utf8");
const novo = ds.replace(/\/\* >>> achatamento[\s\S]*?\/\* <<< achatamento \*\//, bloco);
if (novo === ds && !ds.includes(bloco)) throw new Error("marcadores do achatamento não encontrados em ds.css");
writeFileSync(alvo, novo);
console.log(`achatamento: ${sombra.size} seletores com sombra, ${borda.size} com borda`);
