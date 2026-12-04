// Gera public/mobis/swf.json = { slug: [classname, revision, parede?] } para o visualizador do quarto.
// 1) classname = nome da imagem do item no catálogo (quando bate com o furnidata oficial);
// 2) senão, procura pelo nome em inglês (furnidata do habbo.com) e em português (habbo.com.br),
//    e desempata pelo classname mais parecido com o nome da imagem.
// Uso: node scripts/mobis/mapa-swf.cjs furnidata-br.json furnidata-us.json
//   (baixe com: curl -L -A "Mozilla/5.0 ... Chrome/130.0.0.0 Safari/537.36" https://www.habbo.com.br/gamedata/furnidata_json/1
//    e o mesmo em https://www.habbo.com/gamedata/furnidata_json/1)
const fs = require("fs");
const raiz = __dirname + "/../../";
const ler = f => JSON.parse(fs.readFileSync(f, "utf8"));
const lista = fd => [...fd.roomitemtypes.furnitype, ...fd.wallitemtypes.furnitype.map(t => ({ ...t, parede: true }))];
const br = lista(ler(process.argv[2])), us = lista(ler(process.argv[3]));
const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const porClasse = new Map(), porNome = new Map();
const addNome = (k, t) => { if (!k) return; if (!porNome.has(k)) porNome.set(k, new Set()); porNome.get(k).add(t.classname); };
for (const t of br) {
  porClasse.set(t.classname, t);
  if (t.classname.includes("*")) { const [b, n] = t.classname.split("*"); for (const k of [b + "_" + n, b + n]) if (!porClasse.has(k)) porClasse.set(k, t); }
  addNome(norm(t.name), t);
}
for (const t of us) addNome(norm(t.name), t);
// parecido: letras e números em comum entre o nome da imagem e o classname
const pedacos = s => new Set(s.toLowerCase().split(/[^a-z0-9]+|(?<=[a-z])(?=\d)|(?<=\d)(?=[a-z])/).filter(Boolean));
const pontos = (a, b) => { const A = pedacos(a), B = pedacos(b); let n = 0; for (const x of A) if (B.has(x)) n += x.length; return n - 0.01 * b.length; };

const html = fs.readFileSync(raiz + "privado/catalogo.html", "utf8");
const re = /\{ slug:"([^"]+)", tipo:"furni", pt:"([^"]*)",(?: ptAntigo:"([^"]*)",)? en:"([^"]*)",[^}]*?img:"([^"]+)"/g;
const saida = {}, faltando = [], porNomeUsados = [];
let m;
while ((m = re.exec(html))) {
  const [, slug, pt, pa, en, img] = m;
  const base = decodeURIComponent(img.split("/").pop().replace(/\.(png|gif)$/i, ""));
  let t = porClasse.get(base) || porClasse.get(base.toLowerCase());
  if (!t) {
    const cands = new Set();
    for (const n of [en, pt, pa]) for (const c of porNome.get(norm(n)) || []) cands.add(c);
    let melhor = null, mp = -1;
    for (const c of cands) { const tt = porClasse.get(c); if (!tt) continue; const p = pontos(base, c) + (/nft|imx/i.test(c) ? 1 : 0); if (p > mp) { mp = p; melhor = tt; } }
    if (melhor) { t = melhor; porNomeUsados.push(`${slug}: ${base} -> ${t.classname}`); }
  }
  if (t) saida[slug] = t.parede ? [t.classname, t.revision, 1] : [t.classname, t.revision];
  else faltando.push(slug + " (" + base + " | " + en + ")");
}
fs.writeFileSync(raiz + "public/mobis/swf.json", JSON.stringify(saida));
console.log("achados:", Object.keys(saida).length, "pelo nome:", porNomeUsados.length, "faltando:", faltando.length);
if (process.env.VER) console.log(porNomeUsados.join("\n"));
console.log(faltando.join("\n"));
