// Peças que o gerador de imagens do Habbo (avatarimage) não desenha na versão feminina, mas desenha na masculina
// (a peça é a mesma). Sem a troca, quem está com o Vestido Biscoito Natalino aparece sem roupa nas imagens.
// A mesma troca existe no navegador: TROCA_NA_IMAGEM em privado/catalogo.html.
const TROCAS = [[/(^|\.)ch-6625(?=[-.]|$)/g, "$1ch-6626"]];
export const trocarPecasSemDesenho = (figura) => TROCAS.reduce((f, [de, para]) => f.replace(de, para), String(figura || ""));

const DEZ_MINUTOS = 10 * 60e3;
let memoria = { chave: "", em: 0, mapa: {} };

/** Dos nicks recebidos, devolve { nick: figura } só de quem está com uma peça trocada (os outros seguem pelo nick). */
export async function figurasTrocadas(nicks) {
  const lista = [...new Set(nicks.map(n => String(n || "").trim()).filter(Boolean))].slice(0, 30);
  const chave = lista.join("|");
  if (memoria.em && memoria.chave === chave && Date.now() - memoria.em < DEZ_MINUTOS) return memoria.mapa;
  const achadas = await Promise.all(lista.map(async (nick) => {
    try {
      const r = await fetch("https://www.habbo.com.br/api/public/users?name=" + encodeURIComponent(nick),
        { headers: { "User-Agent": "catalogo-nft" }, signal: AbortSignal.timeout(1500) });
      if (!r.ok) return null;
      const figura = String((await r.json()).figureString || "");
      const trocada = trocarPecasSemDesenho(figura);
      return trocada !== figura && /^[a-z0-9.-]{5,500}$/.test(trocada) ? [nick, trocada] : null;
    } catch { return null; }   // o Habbo não respondeu: a página usa a imagem pelo nick, como sempre
  }));
  memoria = { chave, em: Date.now(), mapa: Object.fromEntries(achadas.filter(Boolean)) };
  return memoria.mapa;
}
