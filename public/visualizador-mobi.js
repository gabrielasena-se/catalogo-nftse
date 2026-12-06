// Visualizador de mobis: lê o arquivo oficial do mobi no Habbo (.swf) direto no navegador
// e desenha o mobi em qualquer direção, estado e quadro de animação, igual ao jogo.
// Uso: const m = await MobiHabbo.carregar(classname, revision); m.desenhar(ctx, x, y, {dir, estado, quadro});
(function () {
  const BASE = "https://images.habbo.com/dcr/hof_furni/";
  const cache = new Map();

  async function inflar(bytes) {
    const ds = new DecompressionStream("deflate");
    const s = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(s).arrayBuffer());
  }

  // Lê as "etiquetas" do SWF: imagens (DefineBitsLossless2), textos XML (DefineBinaryData) e nomes (SymbolClass)
  async function lerSwf(buf) {
    let b = new Uint8Array(buf);
    const assinatura = String.fromCharCode(b[0], b[1], b[2]);
    if (assinatura === "CWS") b = await inflar(b.subarray(8));
    else if (assinatura === "FWS") b = b.subarray(8);
    else throw new Error("SWF desconhecido");
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    // cabeçalho: retângulo (bits), fps, quadros
    const nbits = b[0] >> 3;
    let p = Math.ceil((5 + nbits * 4) / 8) + 4;
    const imagens = {}, binarios = {}, nomes = {};
    while (p < b.length) {
      const cab = dv.getUint16(p, true); p += 2;
      const tipo = cab >> 6;
      let tam = cab & 63;
      if (tam === 63) { tam = dv.getUint32(p, true); p += 4; }
      const ini = p;
      if (tipo === 0) break;
      if (tipo === 36 || tipo === 20) { // DefineBitsLossless(2)
        const id = dv.getUint16(p, true), fmt = b[p + 2], w = dv.getUint16(p + 3, true), h = dv.getUint16(p + 5, true);
        imagens[id] = { fmt, w, h, alfa: tipo === 36, dados: b.subarray(p + 7, ini + tam) };
      } else if (tipo === 87) {
        binarios[dv.getUint16(p, true)] = b.subarray(p + 6, ini + tam);
      } else if (tipo === 76) {
        let q = p; const n = dv.getUint16(q, true); q += 2;
        for (let i = 0; i < n; i++) {
          const id = dv.getUint16(q, true); q += 2;
          let fim = q; while (b[fim]) fim++;
          // a mesma imagem pode ter vários nomes (quadros repetidos): guarda nome -> id para não perder nenhum
          nomes[new TextDecoder().decode(b.subarray(q, fim))] = id; q = fim + 1;
        }
      }
      p = ini + tam;
    }
    return { imagens, binarios, nomes };
  }

  async function paraCanvas(im) {
    const px = await inflar(im.dados);
    const c = document.createElement("canvas"); c.width = im.w; c.height = im.h;
    const ctx = c.getContext("2d"), out = ctx.createImageData(im.w, im.h), o = out.data;
    if (im.fmt === 5) {
      for (let i = 0, j = 0; i < im.w * im.h; i++, j += 4) {
        const a = im.alfa ? px[j] : 255;
        const f = a ? 255 / a : 0;
        o[i * 4] = im.alfa ? Math.min(255, px[j + 1] * f) : px[j + 1];
        o[i * 4 + 1] = im.alfa ? Math.min(255, px[j + 2] * f) : px[j + 2];
        o[i * 4 + 2] = im.alfa ? Math.min(255, px[j + 3] * f) : px[j + 3];
        o[i * 4 + 3] = a;
      }
    } else if (im.fmt === 3) {
      const nCores = im.dados[0] + 1; // o primeiro byte (tamanho da paleta) veio junto dos dados
      const pal = await inflar(im.dados.subarray(1));
      const passo = im.alfa ? 4 : 3, linha = (im.w + 3) & ~3, tab = nCores * passo;
      for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) {
        const k = pal[tab + y * linha + x] * passo, i = (y * im.w + x) * 4;
        const a = im.alfa ? pal[k + 3] : 255, f = a ? 255 / a : 0;
        o[i] = im.alfa ? Math.min(255, pal[k] * f) : pal[k];
        o[i + 1] = im.alfa ? Math.min(255, pal[k + 1] * f) : pal[k + 1];
        o[i + 2] = im.alfa ? Math.min(255, pal[k + 2] * f) : pal[k + 2];
        o[i + 3] = a;
      }
      return (ctx.putImageData(out, 0, 0), c);
    } else return null;
    ctx.putImageData(out, 0, 0);
    return c;
  }

  const xml = bytes => new DOMParser().parseFromString(new TextDecoder().decode(bytes), "text/xml");
  const num = (el, a, d = 0) => (el && el.hasAttribute(a) ? +el.getAttribute(a) : d);

  async function carregar(classname, revision) {
    const chave = classname + "@" + revision;
    if (!cache.has(chave)) cache.set(chave, montar(classname, revision));
    return cache.get(chave);
  }

  async function montar(classname, revision) {
    const [nome, corVar] = classname.split("*");
    const r = await fetch(BASE + revision + "/" + nome + ".swf");
    if (!r.ok) throw new Error("não achei o arquivo do mobi");
    const swf = await lerSwf(await r.arrayBuffer());
    // textos e imagens por nome
    const porNome = {};
    Object.assign(porNome, swf.nomes);
    const texto = suf => { const id = porNome[nome + "_" + nome + "_" + suf] ?? porNome[nome + "_" + suf]; return id != null && swf.binarios[id] ? xml(swf.binarios[id]) : null; };
    const assetsX = texto("assets"), visX = texto("visualization"), logicX = texto("logic"), indexX = texto("index");
    // tipo de lógica do mobi (ex.: "furniture_change_state_when_step_on" = muda de estado quando alguém pisa)
    const logica = (indexX && indexX.documentElement && indexX.documentElement.getAttribute("logic")) || "";
    // assets: nome -> {x, y, flipH, source}
    const assets = {};
    for (const a of assetsX.querySelectorAll("asset")) {
      assets[a.getAttribute("name")] = { x: num(a, "x"), y: num(a, "y"), flipH: a.getAttribute("flipH") === "1", source: a.getAttribute("source") };
    }
    const vis = [...visX.querySelectorAll("visualization")].find(v => v.getAttribute("size") === "64");
    const nCamadas = num(vis, "layerCount", 1);
    const camadas = [];
    for (let i = 0; i < nCamadas; i++) camadas.push({ z: 0, ink: "", alpha: 255, ignorar: false });
    for (const l of vis.querySelectorAll(":scope > layers > layer")) {
      const c = camadas[num(l, "id")]; if (!c) continue;
      c.z = num(l, "z"); c.ink = l.getAttribute("ink") || ""; c.alpha = num(l, "alpha", 255);
    }
    const direcoesZ = {};
    for (const d of vis.querySelectorAll(":scope > directions > direction")) {
      const z = {};
      for (const l of d.querySelectorAll("layer")) z[num(l, "id")] = num(l, "z");
      direcoesZ[num(d, "id")] = z;
    }
    // direções que existem de verdade (logic, em graus)
    let direcoes = [...(logicX ? logicX.querySelectorAll("direction") : [])].map(d => num(d, "id") / 45);
    if (!direcoes.length) direcoes = Object.keys(direcoesZ).map(Number);
    if (!direcoes.length) direcoes = [0];
    // cores (variante *N)
    const cores = {};
    if (corVar) {
      const c = [...vis.querySelectorAll(":scope > colors > color")].find(c => c.getAttribute("id") === corVar);
      if (c) for (const l of c.querySelectorAll("colorLayer")) cores[num(l, "id")] = "#" + l.getAttribute("color");
    }
    // animações: estado -> por camada {seq:[ids], repete}
    const animacoes = {};
    for (const a of vis.querySelectorAll(":scope > animations > animation")) {
      const id = num(a, "id"), camadasA = {};
      for (const al of a.querySelectorAll("animationLayer")) {
        const seq = [...al.querySelectorAll("frameSequence")[0]?.querySelectorAll("frame") || []].map(f => num(f, "id"));
        // loop: 0 (ou sem loopCount) = repete para sempre; 1 ou mais = roda uma vez e para no último quadro (porta abrindo...)
        camadasA[num(al, "id")] = { seq: seq.length ? seq : [0], repete: Math.max(1, num(al, "frameRepeat", 1)), loop: num(al, "loopCount", 0) };
      }
      animacoes[id] = camadasA;
    }
    const estados = Object.keys(animacoes).map(Number).filter(n => n < 1000).sort((a, b) => a - b);
    if (!estados.length) estados.push(0);
    const dim = logicX && logicX.querySelector("dimensions");

    // imagens (carregadas sob demanda)
    const imgs = {};
    // guarda a promessa (e não o resultado) para dois desenhos ao mesmo tempo não pularem a imagem
    function imagem(nomeAsset) {
      if (!(nomeAsset in imgs)) {
        const id = porNome[nome + "_" + nomeAsset];
        imgs[nomeAsset] = id != null && swf.imagens[id] ? paraCanvas(swf.imagens[id]).catch(() => null) : Promise.resolve(null);
      }
      return imgs[nomeAsset];
    }
    const letra = i => String.fromCharCode(97 + i);

    // quantos quadros tem o ciclo de um estado (mínimo múltiplo dos ciclos das camadas)
    function duracao(estado) {
      const a = animacoes[estado]; if (!a) return 1;
      const mdc = (x, y) => (y ? mdc(y, x % y) : x);
      let t = 1;
      for (const c of Object.values(a)) { const n = c.seq.length * c.repete; t = t * n / mdc(t, n); if (t > 2000) break; }
      return t;
    }

    // maior número de quadro que existe no arquivo para a camada i na direção dir
    const ultimos = {};
    function ultimoQuadro(i, dir) {
      const k = i + "_" + dir;
      if (!(k in ultimos)) {
        const pre = `${nome}_64_${letra(i)}_${dir}_`;
        ultimos[k] = Math.max(0, ...Object.keys(assets).filter(n => n.startsWith(pre)).map(n => Number(n.slice(pre.length))).filter(Number.isFinite));
      }
      return ultimos[k];
    }

    // quadros do ciclo que fica repetindo para sempre (só as camadas sem loopCount); 1 = mobi parado
    function duracaoLoop(estado) {
      const a = animacoes[estado]; if (!a) return 1;
      const mdc = (x, y) => (y ? mdc(y, x % y) : x);
      let t = 1;
      for (const c of Object.values(a)) { if (c.loop > 0 || c.seq.length < 2) continue; const n = c.seq.length * c.repete; t = t * n / mdc(t, n); if (t > 2000) break; }
      return t;
    }

    // peças a desenhar para (dir, estado, quadro): [{img, x, y, flip, ink, alpha, cor, z}]
    // parado = as camadas que rodam uma vez só ficam no último quadro (como o mobi fica depois de abrir)
    async function pecas(dir, estado, quadro, parado = false) {
      const lista = [];
      const sombra = assets[`${nome}_64_sd_${dir}_0`];
      if (sombra) {
        const src = sombra.source || `${nome}_64_sd_${dir}_0`;
        const im = await imagem(src);
        if (im) lista.push({ im, x: sombra.x, y: sombra.y, flip: sombra.flipH, ink: "", alpha: 50, z: -1e9 });
      }
      for (let i = 0; i < nCamadas; i++) {
        const an = animacoes[estado] && animacoes[estado][i];
        const f = !an ? 0 : parado && an.loop > 0 ? an.seq[an.seq.length - 1] : an.seq[Math.floor(quadro / an.repete) % an.seq.length];
        const nomeA = `${nome}_64_${letra(i)}_${dir}_${f}`;
        // quadro que não existe no arquivo: nos mobis que mudam ao pisar, a camada some (é assim que eles "abrem");
        // quadro depois do último que existe também some (ex.: as faíscas do guarda-roupa mágico ficam
        // escondidas no quadro 9, que não existe); nos outros casos, repete o quadro 0
        const a0 = `${nome}_64_${letra(i)}_${dir}_0`;
        const a = assets[nomeA] || (logica === "furniture_change_state_when_step_on" || f > ultimoQuadro(i, dir) ? null : assets[a0]);
        if (!a) continue;
        const im = await imagem(a.source || (assets[nomeA] ? nomeA : a0));
        if (!im) continue;
        const c = camadas[i];
        const z = (direcoesZ[dir] && direcoesZ[dir][i] != null ? direcoesZ[dir][i] : c.z);
        lista.push({ im, x: a.x, y: a.y, flip: a.flipH, ink: c.ink, alpha: c.alpha, cor: cores[i], z, ordem: i });
      }
      return lista.sort((p, q) => p.z - q.z || (p.ordem || 0) - (q.ordem || 0));
    }

    const tint = (im, cor) => {
      const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
      const g = c.getContext("2d");
      g.drawImage(im, 0, 0); g.globalCompositeOperation = "multiply"; g.fillStyle = cor; g.fillRect(0, 0, c.width, c.height);
      g.globalCompositeOperation = "destination-in"; g.drawImage(im, 0, 0);
      return c;
    };
    const tingidas = new Map();

    // desenha com o ponto de apoio (centro do quadradinho de origem) em (ox, oy)
    // filtro (opcional): desenha só as peças em que filtro(peça) for verdadeiro (usado para o avatar entrar no mobi)
    async function desenhar(ctx, ox, oy, { dir = direcoes[0], estado = estados[0], quadro = 0, filtro = null, parado = false } = {}) {
      for (const p of await pecas(dir, estado, quadro, parado)) {
        if (filtro && !filtro(p)) continue;
        let im = p.im;
        if (p.cor) { const k = im; if (!tingidas.has(k)) tingidas.set(k, new Map()); const m = tingidas.get(k); if (!m.has(p.cor)) m.set(p.cor, tint(k, p.cor)); im = m.get(p.cor); }
        ctx.save();
        ctx.globalAlpha = p.alpha / 255;
        ctx.globalCompositeOperation = p.ink === "ADD" ? "lighter" : "source-over";
        if (p.flip) { ctx.translate(ox + p.x, oy - p.y); ctx.scale(-1, 1); ctx.drawImage(im, 0, 0); }
        else ctx.drawImage(im, ox - p.x, oy - p.y);
        ctx.restore();
      }
    }

    // retângulo ocupado pelo desenho, em relação ao ponto de apoio
    async function caixa(dir, estado, quadro = 0, parado = false) {
      let l = 0, t = 0, r = 0, b = 0, algum = false;
      for (const p of await pecas(dir, estado, quadro, parado)) {
        if (p.z === -1e9) continue; // sombra não conta
        const w = p.im.width, h = p.im.height;
        const x0 = p.flip ? p.x - w : -p.x, y0 = -p.y;
        if (!algum) { l = x0; t = y0; r = x0 + w; b = y0 + h; algum = true; }
        else { l = Math.min(l, x0); t = Math.min(t, y0); r = Math.max(r, x0 + w); b = Math.max(b, y0 + h); }
      }
      return { l, t, r, b };
    }

    return {
      classname, logica, direcoes: [...new Set(direcoes)].sort((a, b) => a - b), estados, duracao, duracaoLoop, desenhar, pecas, caixa,
      dimensoes: dim ? [num(dim, "x", 1), num(dim, "y", 1), num(dim, "z", 0)] : [1, 1, 0]
    };
  }

  /* ---------- O quarto: o mobi num quarto do Habbo, com Girar, Ação e arrastar ---------- */
  const TW = 32, TH = 16;
  // camadas de mobi de entrar: z = 1000 × fileira + 500 (cada fileira na diagonal tem sua fatia);
  // o avatar fica na frente das fatias das fileiras de trás dele e atrás da fatia da fileira dele em diante
  const AJUSTE_ENTRAR = 0.4;
  const tela = (i, j) => [(i - j) * TW, (i + j) * TH];

  function desenharQuarto(ctx, ox, oy, N, PAREDE) {
    const P = (i, j, z = 0) => { const [x, y] = tela(i, j); return [ox + x, oy + y - z]; };
    const poly = (pts, fill, stroke) => {
      ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
    };
    // paredes nos tons do fundo do site (azul-marinho puxando para o roxo embaixo)
    let g = ctx.createLinearGradient(0, oy - PAREDE, 0, oy + N * TH);
    g.addColorStop(0, "#1d3563"); g.addColorStop(1, "#262150");
    poly([P(0, N), P(0, 0), P(0, 0, PAREDE), P(0, N, PAREDE)], g);
    g = ctx.createLinearGradient(0, oy - PAREDE, 0, oy + N * TH);
    g.addColorStop(0, "#24407a"); g.addColorStop(1, "#2e2860");
    poly([P(0, 0), P(N, 0), P(N, 0, PAREDE), P(0, 0, PAREDE)], g);
    poly([P(0, N, PAREDE), P(0, 0, PAREDE), P(0, 0, PAREDE + 6), P(0, N, PAREDE + 6)], "#3a4f8c");
    poly([P(0, 0, PAREDE), P(N, 0, PAREDE), P(N, 0, PAREDE + 6), P(0, 0, PAREDE + 6)], "#4560a0");
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++)
      poly([P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], (i + j) % 2 ? "#222a5a" : "#262f63", "rgba(255,255,255,.07)");
    poly([P(0, N), P(N, N), P(N, N, -6), P(0, N, -6)], "#171c40");
    poly([P(N, 0), P(N, N), P(N, N, -6), P(N, 0, -6)], "#1c2250");
  }

  // Avatar do Habbo (imagens do gerador oficial): uma por direção/pose/passo, carregadas quando precisa.
  // url(dir, reserva, acao, passo) -> endereço; "reserva" = avatar padrão (nome não encontrado)
  function fotosAvatar(url, aoCarregar, cors = false) {
    const cache = {};
    let reserva = false;
    return (dir, acao = "std", passo = 0) => {
      const k = dir + acao + passo + reserva;
      if (!cache[k]) {
        const im = new Image();
        if (cors) im.crossOrigin = "anonymous"; // para poder mexer nas cores (holograma)
        cache[k] = { im, ok: false };
        im.onload = () => { cache[k].ok = true; aoCarregar(); };
        im.onerror = () => { if (!reserva) { reserva = true; aoCarregar(); } };
        im.src = url(dir, reserva, acao, passo);
      }
      return cache[k].ok ? cache[k].im : null;
    };
  }
  // direção em que o avatar olha para (di, dj): 2 = para +i, 4 = para +j, 6 = para -i, 0 = para -j
  const olhar = (di, dj) => (Math.round(Math.atan2(dj, di) * 4 / Math.PI) + 2 + 8) % 8;

  // Monta o quarto dentro de "caixa". Lança erro se o mobi não puder ser lido (quem chama mostra outra coisa).
  // avatar (opcional): função (dir, reserva, acao, passo) -> endereço da imagem do avatar
  // uso: letras do furnidata ("s" sentar, "d" deitar, "a" andar em cima); altura: altura do mobi
  async function montarQuarto(caixa, { classname, revision, parede = false, nome = "", avatar = null, uso = "", altura = 0 }) {
    const m = await carregar(classname, revision);
    const dirs = m.direcoes.length ? m.direcoes : [2];
    let d = dirs.includes(2) ? 2 : dirs[0], e = 0, q = 0;
    const estado = () => m.estados[e % m.estados.length];
    // tamanho do maior desenho (todas as direções e alguns estados), para o quarto caber tudo
    const caixas = [];
    for (const dd of dirs) for (const ee of m.estados.slice(0, 6)) caixas.push(await m.caixa(dd, ee));
    // começa no estado que mostra mais coisa (vitrine com vidro, luminária acesa...), entre os 4 primeiros
    let maior = -1;
    for (let k = 0; k < Math.min(4, m.estados.length); k++) {
      const c = await m.caixa(d, m.estados[k]), area = (c.r - c.l) * (c.b - c.t);
      if (area > maior * 1.05) { maior = area; e = k; }
    }
    const topo = Math.min(...caixas.map(c => c.t)), larg = Math.max(...caixas.map(c => c.r - c.l)), alt = Math.max(...caixas.map(c => c.b - c.t));
    const [dx, dy] = m.dimensoes;
    const pegada = () => (d % 4 === 2 ? [dy, dx] : [dx, dy]); // nas direções 2/6 a largura corre no outro eixo
    const comAvatar = !!avatar;
    const N = parede ? Math.max(comAvatar ? 5 : 4, Math.ceil(larg / 32) + 2) : Math.max(comAvatar ? 5 : 4, dx + 3, dy + 3);
    const PAREDE = parede ? Math.max(110, alt + 40) : 110;
    let ti = Math.floor((N - pegada()[0]) / 2), tj = Math.floor((N - pegada()[1]) / 2);
    if (comAvatar && !parede) ti = Math.max(0, ti - 1);
    // espaço acima do canto do fundo: a parede ou o mobi alto (balões, dirigível), o que for maior
    const apoioY = tela(ti, tj)[1] + TH;
    const oy = Math.max(PAREDE + 12, parede ? 0 : -topo - apoioY + 8);
    const W = 2 * N * TW + 24, H = oy + 2 * N * TH + 14, ox = W / 2;
    const podeSentar = !parede && /s/.test(uso), podeDeitar = !parede && /d/.test(uso), pisavel = !parede && /a/.test(uso);

    // ---- avatar: posição (com fração durante a caminhada), caminho e pose ----
    const ocupado = (i, j) => !parede && !pisavel && i >= ti && i < ti + pegada()[0] && j >= tj && j < tj + pegada()[1];
    const dentro = (i, j) => i >= 0 && j >= 0 && i < N && j < N;
    const livre = (i, j) => dentro(i, j) && !ocupado(i, j);
    const av = comAvatar ? { i: 0, j: 0, caminho: [], pose: "std", dir: 2, passo: 0, t: 0 } : null;
    // começa sempre no mesmo lugar: perto do canto da esquerda, de frente para a direita (direção 2);
    // se o mobi estiver ali, vai para o quadradinho livre mais perto
    if (av) {
      const pi = 1, pj = N - 1; let melhor = null, md = 1e9;
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const dd = Math.hypot(i - pi, j - pj);
        if (livre(i, j) && dd < md) { md = dd; melhor = [i, j]; }
      }
      [av.i, av.j] = melhor || [N - 1, N - 1];
    }
    // caminho mais curto até (fi, fj), andando também na diagonal (sem cortar quina de mobi)
    function caminho(fi, fj, aceitarDestinoOcupado) {
      const ini = [Math.round(av.i), Math.round(av.j)], chave = (i, j) => i * 100 + j;
      const veio = new Map([[chave(...ini), null]]), fila = [ini];
      while (fila.length) {
        const [i, j] = fila.shift();
        if (i === fi && j === fj) {
          const c = []; let k = chave(i, j);
          while (k != null && veio.get(k) != null) { c.unshift([Math.floor(k / 100), k % 100]); k = veio.get(k); }
          return c;
        }
        for (const [di, dj] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const ni = i + di, nj = j + dj;
          const ok = livre(ni, nj) || (aceitarDestinoOcupado && ni === fi && nj === fj && dentro(ni, nj));
          if (!ok || veio.has(chave(ni, nj))) continue;
          if (di && dj && (!livre(i + di, j) || !livre(i, j + dj))) continue;
          veio.set(chave(ni, nj), chave(i, j)); fila.push([ni, nj]);
        }
      }
      return null;
    }
    // lugar de sentar/deitar no mobi: o quadradinho dele mais perto do avatar
    // (na cama: a figura deitada se estende uns 2 quadradinhos, então ela fica no meio do comprimento da cama)
    function lugarNoMobi() {
      const [a, b] = pegada(); let melhor = null, md = 1e9;
      const meio = (n, ini) => ini + Math.floor((n - 1) / 2);
      const cabeceira = (i, j) => !podeDeitar || (d % 4 === 2 ? i === meio(a, ti) : j === meio(b, tj));
      for (let i = ti; i < ti + a; i++) for (let j = tj; j < tj + b; j++) {
        if (!cabeceira(i, j)) continue;
        const dd = Math.hypot(i - av.i, j - av.j); if (dd < md) { md = dd; melhor = [i, j]; }
      }
      return melhor;
    }
    function irPara(fi, fj, pose) {
      const c = caminho(fi, fj, !!pose);
      if (!c) return;
      av.caminho = c; av.depois = pose || null;
      if (av.pose !== "wlk") { av.pose = "wlk"; av.t = 0; }
      if (!c.length) chegou();
    }
    function chegou() {
      av.pose = "std"; av.caminho = [];
      // ao chegar, continua olhando para onde estava andando (só senta/deita virado como o mobi)
      if (av.depois === "sit" || av.depois === "lay") { av.pose = av.depois; av.dir = d % 8; }
      av.depois = null;
    }
    // sai do mobi (sentado/deitado) para o quadradinho livre mais perto
    function levantar() {
      if (av.pose !== "sit" && av.pose !== "lay") return;
      av.pose = "std";
      const perto = [];
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (livre(i, j)) perto.push([Math.hypot(i - av.i, j - av.j), i, j]);
      perto.sort((x, y) => x[0] - y[0]);
      if (perto.length) { av.i = perto[0][1]; av.j = perto[0][2]; }
    }

    caixa.classList.add("quarto-vivo");
    const dicas = [comAvatar ? "clique no chão para andar" : "", comAvatar && (podeSentar || podeDeitar) ? `clique no mobi para ${podeDeitar ? "deitar" : "sentar"}` : "", parede ? "" : "arraste o mobi para mudar de lugar"].filter(Boolean);
    caixa.innerHTML = `<div class="quarto-janela" style="position:relative;overflow:hidden;flex:none;width:100%">
        <canvas role="img" aria-label="${nome.replace(/"/g, "&quot;")} no quarto" style="position:absolute"></canvas></div>
      <div class="quarto-zoom"><button type="button" data-zoom="1" aria-label="Aproximar" title="Aproximar">+</button><button type="button" data-zoom="-1" aria-label="Afastar" title="Afastar">−</button></div>
      <div class="quarto-botoes">${dirs.length > 1 ? `<button type="button" data-girar>⟳ Girar${comAvatar ? " mobi" : ""}</button>` : ""}${comAvatar ? '<button type="button" data-girar-avatar>⟳ Girar avatar</button>' : ""}${m.estados.length > 1 ? '<button type="button" data-acao>✦ Ação</button>' : ""}</div>
      ${dicas.length ? `<span class="quarto-dica">${dicas.join(" · ")}</span>` : ""}`;
    const cv = caixa.querySelector("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    // zoom: a janela tem sempre o mesmo tamanho; com zoom, o quarto fica maior e a vista centraliza no mobi
    const janela = caixa.querySelector(".quarto-janela");
    const ZOOMS = [1, 1.5, 2, 3];
    let nivelZoom = 0, foco = null, escala = 1;
    const ajustar = () => {
      const jw = caixa.clientWidth;
      const base = Math.min(2, (jw - 16) / W, (caixa.clientHeight - 56) / H);
      const jh = Math.round(H * base), f = base * ZOOMS[nivelZoom], cw = W * f, ch = H * f;
      escala = f;
      janela.style.height = jh + "px";
      cv.style.width = Math.round(cw) + "px"; cv.style.height = Math.round(ch) + "px";
      // o foco não passa da borda do quarto (senão arrastar para o outro lado "demora" a voltar)
      if (foco) foco = [cw > jw ? Math.max(jw / 2 / f, Math.min(W - jw / 2 / f, foco[0])) : W / 2,
                        ch > jh ? Math.max(jh / 2 / f, Math.min(H - jh / 2 / f, foco[1])) : H / 2];
      const [fx, fy] = nivelZoom && foco ? foco : [W / 2, H / 2];
      const pos = (tam, jan, p) => tam <= jan ? (jan - tam) / 2 : Math.max(jan - tam, Math.min(0, jan / 2 - p * f));
      cv.style.left = Math.round(pos(cw, jw, fx)) + "px"; cv.style.top = Math.round(pos(ch, jh, fy)) + "px";
      caixa.querySelectorAll("[data-zoom]").forEach(b => { b.disabled = +b.dataset.zoom > 0 ? nivelZoom === ZOOMS.length - 1 : nivelZoom === 0; });
    };
    caixa.querySelectorAll("[data-zoom]").forEach(b => b.onclick = () => {
      nivelZoom = Math.max(0, Math.min(ZOOMS.length - 1, nivelZoom + +b.dataset.zoom));
      // centraliza no mobi, para ver os detalhes dele
      if (caixaMobi) foco = [(caixaMobi[0] + caixaMobi[2]) / 2, (caixaMobi[1] + caixaMobi[3]) / 2];
      ajustar();
    });
    ajustar();
    if (window.ResizeObserver) new ResizeObserver(ajustar).observe(caixa);

    let pedirDesenho = () => {};
    const foto = comAvatar ? fotosAvatar(avatar, () => pedirDesenho()) : null;
    // já pede as fotos do andar (4 passos em cada uma das 8 direções), para as pernas mexerem desde o primeiro passo
    if (foto) for (let dd = 0; dd < 8; dd++) { foto(dd, "std", 0); for (let p = 0; p < 4; p++) foto(dd, "wlk", p); }
    let caixaMobi = null; // onde o mobi está desenhado (para saber se clicaram nele)
    let vez = 0;
    // mobis que mudam quando alguém pisa (presente gigante, tendas...): com o avatar dentro, mostram o "cenário" (estado 1)
    const mudaAoPisar = av && pisavel && m.logica === "furniture_change_state_when_step_on" && m.estados.includes(1);
    let pisando = false;
    if (mudaAoPisar) e = m.estados.indexOf(0); // começa fechado, como no Habbo
    function conferirPisada() {
      if (!mudaAoPisar) return;
      const [a, b] = pegada(), i = Math.round(av.i), j = Math.round(av.j);
      const agora = i >= ti && i < ti + a && j >= tj && j < tj + b;
      if (agora !== pisando) { pisando = agora; e = m.estados.indexOf(agora ? 1 : 0); q = 0; }
    }
    async function desenhar() {
      conferirPisada();
      const minha = ++vez;
      const tmp = document.createElement("canvas"); tmp.width = W; tmp.height = H;
      const t = tmp.getContext("2d");
      t.imageSmoothingEnabled = false;
      desenharQuarto(t, ox, oy, N, PAREDE);
      let ax, ay;
      const c = await m.caixa(d, estado(), q);
      if (parede) {
        // pendurado no meio da parede da esquerda (direção 2) ou da direita (direção 4)
        const [px, py] = d === 4 ? tela(N / 2, 0) : tela(0, N / 2);
        const cx = ox + px, cy = oy + py - PAREDE / 2;
        ax = Math.round(cx - (c.l + c.r) / 2); ay = Math.round(cy - (c.t + c.b) / 2);
      } else { const [x, y] = tela(ti, tj); ax = ox + x; ay = oy + y + TH; }
      caixaMobi = [ax + c.l, ay + c.t, ax + c.r, ay + c.b];
      const mobi = () => m.desenhar(t, ax, ay, { dir: d, estado: estado(), quadro: q });
      let boneco = () => {};
      if (av) {
        const passo = av.pose === "wlk" ? Math.floor(av.t / 2) % 4 : 0;
        // se a foto nova ainda não chegou, repete a última (para o boneco não piscar)
        const im = foto(av.dir, av.pose, passo) || foto(av.dir, "std", 0) || av.ultimaFoto;
        if (im) av.ultimaFoto = im;
        if (im) boneco = () => {
          const [x, y] = tela(av.i, av.j);
          // o pé do avatar fica no centro do quadradinho; sentado/deitado, sobe até a altura do assento
          const sobe = av.pose === "sit" ? Math.round((altura - 1) * 32) : av.pose === "lay" ? Math.round(altura * 32) - 8 : 0;
          t.drawImage(im, Math.round(ox + x - im.width / 2), Math.round(oy + y + TH - im.height + 8 - sobe));
        };
      }
      // quem está mais para a frente é desenhado por último (sentado/deitado: o avatar fica por cima)
      const [a, b] = pegada();
      const frenteMobi = parede ? -1 : ti + tj + (a - 1) / 2 + (b - 1) / 2;
      const dentroDoMobi = av && pisavel && av.i > ti - 1 && av.i < ti + a && av.j > tj - 1 && av.j < tj + b;
      if (dentroDoMobi) {
        // mobi de entrar (tenda, presente gigante...): cada camada tem uma profundidade (z, 1000 = um quadradinho);
        // as camadas de trás vão antes do avatar e as da frente depois, então ele fica "dentro"
        const fundo = av.i + av.j - ti - tj + AJUSTE_ENTRAR;
        const atras = p => p.z === -1e9 || p.z / 1000 < fundo;
        const opc = { dir: d, estado: estado(), quadro: q };
        await m.desenhar(t, ax, ay, { ...opc, filtro: atras }); boneco();
        await m.desenhar(t, ax, ay, { ...opc, filtro: p => !atras(p) });
      } else if (av && (av.pose === "sit" || av.pose === "lay")) {
        // sentado/deitado: as camadas do mobi que ficam mais para a frente que o lugar dele (braço do sofá,
        // apoio da frente...) são desenhadas por cima do avatar, como no jogo (z da camada, 1000 = um quadradinho)
        const lugar = av.i - ti + av.j - tj + .5;
        const atras = p => p.z === -1e9 || p.z / 1000 < lugar;
        const opc = { dir: d, estado: estado(), quadro: q };
        await m.desenhar(t, ax, ay, { ...opc, filtro: atras }); boneco();
        await m.desenhar(t, ax, ay, { ...opc, filtro: p => !atras(p) });
      } else if (av && av.i + av.j > frenteMobi) { await mobi(); boneco(); }
      else { boneco(); await mobi(); }
      if (minha !== vez) return; // já pediram outro desenho
      ctx.clearRect(0, 0, W, H); ctx.drawImage(tmp, 0, 0);
    }
    pedirDesenho = () => desenhar();

    const girar = caixa.querySelector("[data-girar]"), acao = caixa.querySelector("[data-acao]");
    if (girar) girar.onclick = () => {
      if (av) levantar();
      d = dirs[(dirs.indexOf(d) + 1) % dirs.length];
      const [a, b] = pegada(); ti = Math.max(0, Math.min(ti, N - a)); tj = Math.max(0, Math.min(tj, N - b));
      if (av && !livre(Math.round(av.i), Math.round(av.j))) { // o mobi girou para cima do avatar: ele dá um passo para o lado
        const v = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1]].map(([x, y]) => [Math.round(av.i) + x, Math.round(av.j) + y]).find(([i, j]) => livre(i, j));
        if (v) [av.i, av.j] = v;
      }
      desenhar();
    };
    if (acao) acao.onclick = () => { e++; q = 0; desenhar(); };
    // girar o avatar: em pé, 8 posições; sentado/deitado, ele levanta e vira
    const girarAv = caixa.querySelector("[data-girar-avatar]");
    if (girarAv) girarAv.onclick = () => {
      if (av.pose === "wlk") return;
      levantar();
      av.dir = (av.dir + 1) % 8; desenhar();
    };

    // ---- mouse/dedo: arrastar o mobi; clique no chão = andar; clique no mobi de sentar/deitar = ir até ele ----
    const ponto = ev => { const r = cv.getBoundingClientRect(); return [(ev.clientX - r.left) * W / r.width, (ev.clientY - r.top) * H / r.height]; };
    const quadradinho = ([px, py]) => { const x = px - ox, y = py - oy; return [Math.floor((y / TH + x / TW) / 2), Math.floor((y / TH - x / TW) / 2)]; };
    const noMobi = ([px, py]) => caixaMobi && px >= caixaMobi[0] && px <= caixaMobi[2] && py >= caixaMobi[1] && py <= caixaMobi[3];
    let toque = null;
    cv.style.touchAction = "none";
    cv.style.cursor = comAvatar ? "pointer" : parede ? "default" : "grab";
    cv.addEventListener("pointerdown", ev => {
      const p = ponto(ev);
      toque = { p, mobi: !parede && noMobi(p), mexeu: false, cx: ev.clientX, cy: ev.clientY, foco0: foco };
      cv.setPointerCapture(ev.pointerId);
    });
    cv.addEventListener("pointermove", ev => {
      // com zoom, arrastar o chão move a vista (para olhar outras partes do quarto)
      if (toque && !toque.mobi && nivelZoom && toque.foco0) {
        const dx = ev.clientX - toque.cx, dy = ev.clientY - toque.cy;
        if (!toque.mexeu && Math.hypot(dx, dy) < 6) return;
        toque.mexeu = true; cv.style.cursor = "grabbing";
        foco = [toque.foco0[0] - dx / escala, toque.foco0[1] - dy / escala];
        ajustar(); return;
      }
      if (!toque || !toque.mobi) return;
      const p = ponto(ev);
      if (!toque.mexeu && Math.hypot(p[0] - toque.p[0], p[1] - toque.p[1]) < 6) return;
      toque.mexeu = true; cv.style.cursor = "grabbing";
      const [i, j] = quadradinho(p), [a, b] = pegada();
      const ni = Math.max(0, Math.min(N - a, i)), nj = Math.max(0, Math.min(N - b, j));
      const cobre = av && av.pose !== "sit" && av.pose !== "lay" && Math.round(av.i) >= ni && Math.round(av.i) < ni + a && Math.round(av.j) >= nj && Math.round(av.j) < nj + b;
      if ((ni !== ti || nj !== tj) && !cobre) {
        if (av && (av.pose === "sit" || av.pose === "lay")) levantar();
        if (av) av.caminho = [];
        ti = ni; tj = nj; if (av && av.pose === "wlk") chegou(); desenhar();
      }
    });
    const soltar = ev => {
      if (!toque) return;
      const t = toque; toque = null; cv.style.cursor = comAvatar ? "pointer" : parede ? "default" : "grab";
      if (t.mexeu || !av || ev.type === "pointercancel") return;
      if (t.mobi && (podeSentar || podeDeitar)) { levantar(); const l = lugarNoMobi(); if (l) irPara(l[0], l[1], podeDeitar ? "lay" : "sit"); return; }
      const [i, j] = quadradinho(t.p);
      if (!livre(i, j)) return;
      levantar();
      irPara(i, j);
    };
    cv.addEventListener("pointerup", soltar); cv.addEventListener("pointercancel", soltar);

    await desenhar();
    // relógio: 12 quadros por segundo para a animação do mobi e a caminhada (meio segundo por quadradinho)
    const calmo = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const VEL = 1 / 6;
    const timer = setInterval(() => {
      if (!document.body.contains(cv)) { clearInterval(timer); return; }
      let mudou = false;
      const n = m.duracao(estado());
      // no mobi que muda ao pisar, a animação de abrir roda uma vez só e fica no último quadro
      const segurar = mudaAoPisar && pisando && q >= n - 1;
      if (n > 1 && !calmo && !segurar) { q = (q + 1) % n; mudou = true; }
      if (av && av.pose === "wlk") {
        av.t++;
        const [ni, nj] = av.caminho[0] || [av.i, av.j];
        const di = ni - av.i, dj = nj - av.j, dist = Math.hypot(di, dj);
        if (dist > 0.001) av.dir = olhar(di, dj);
        if (calmo || dist <= VEL * (di && dj ? 1.41 : 1)) {
          av.i = ni; av.j = nj; av.caminho.shift();
          if (!av.caminho.length) chegou();
        } else { av.i += di / dist * VEL * (di && dj ? 1.41 : 1); av.j += dj / dist * VEL * (di && dj ? 1.41 : 1); }
        mudou = true;
      }
      if (mudou) desenhar();
    }, 1000 / 12);
  }

  /* ---------- Pets: o pet num quarto, andando sozinho e fazendo ações ----------
     Desenhos do próprio Habbo (arquivo do pet), já recortados numa folha por cor: /pets/<pet>-<cor>.png,
     e /pets/<pet>.json = { folha: {nome: [x, y, l, a]}, assets: {nome: [x, y, espelhado, origem]}, poses: {pose: {q: [quadros], rep}} }
     Os nomes são a_<direção>_<quadro> (o pet) e sd_<direção>_0 (a sombra). */
  async function montarQuartoPet(caixa, { pet = "dragondog", cor = "verde", nome = "" }) {
    const [dados, folha] = await Promise.all([
      fetch(`/pets/${pet}.json`).then(r => { if (!r.ok) throw new Error("pet"); return r.json(); }),
      new Promise((ok, falha) => { const im = new Image(); im.onload = () => ok(im); im.onerror = falha; im.src = `/pets/${pet}-${cor}.png`; })
    ]);
    const N = 4, PAREDE = 90;
    const W = 2 * N * TW + 24, oy = PAREDE + 12, H = oy + 2 * N * TH + 14, ox = W / 2;
    const ACOES = [["sit", "Sentar"], ["lay", "Deitar"], ["jmp", "Pular"], ["pla", "Brincar"], ["snf", "Farejar"], ["scr", "Coçar"], ["beg", "Implorar"], ["eat", "Comer"], ["ded", "Fingir de morto"]]
      .filter(([p]) => dados.poses[p]);
    caixa.classList.add("quarto-vivo");
    caixa.innerHTML = `<div class="quarto-janela" style="position:relative;overflow:hidden;flex:none;width:100%">
        <canvas role="img" aria-label="${nome.replace(/"/g, "&quot;")} no quarto" style="position:absolute"></canvas></div>
      <div class="quarto-botoes quarto-botoes-pet">${ACOES.map(([p, r]) => `<button type="button" data-pose="${p}">${r}</button>`).join("")}</div>
      <span class="quarto-dica">clique no chão para o pet ir até lá</span>`;
    const cv = caixa.querySelector("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    const janela = caixa.querySelector(".quarto-janela");
    let escala = 1;
    const ajustar = () => {
      const jw = caixa.clientWidth;
      const botoes = caixa.querySelector(".quarto-botoes").offsetHeight || 40;
      escala = Math.max(0.5, Math.min(2, (jw - 16) / W, (caixa.clientHeight - botoes - 40) / H));
      const cw = Math.round(W * escala), ch = Math.round(H * escala);
      janela.style.height = ch + "px";
      cv.style.width = cw + "px"; cv.style.height = ch + "px";
      cv.style.left = Math.round((jw - cw) / 2) + "px"; cv.style.top = "0px";
    };
    ajustar();
    if (window.ResizeObserver) new ResizeObserver(ajustar).observe(caixa);

    // estado do pet: posição (com fração andando), caminho, pose e há quanto tempo está nela
    const pt = { i: 1, j: 2, dir: 4, pose: "std", t: 0, caminho: [], ate: 0 };
    const temAsset = (d, f) => !!dados.assets[`a_${d}_${f}`];
    // quadro que não existe nesta direção (comer e brincar só têm 2 lados): usa a direção mais perto que tenha
    function assetPet(d, f) {
      for (const k of [0, 1, -1, 2, -2, 3, -3, 4]) { const dd = (d + k + 8) % 8; if (temAsset(dd, f)) return `a_${dd}_${f}`; }
      return temAsset(d, 0) ? `a_${d}_0` : "a_2_0";
    }
    function pedaco(nomeA, x0, y0, alpha = 1) {
      const a = dados.assets[nomeA]; if (!a) return;
      const r = dados.folha[a[3] || nomeA]; if (!r) return;
      const [x, y, flip] = a;
      ctx.save(); ctx.globalAlpha = alpha;
      if (flip) { ctx.translate(x0 + x, y0 - y); ctx.scale(-1, 1); ctx.drawImage(folha, r[0], r[1], r[2], r[3], 0, 0, r[2], r[3]); }
      else ctx.drawImage(folha, r[0], r[1], r[2], r[3], x0 - x, y0 - y, r[2], r[3]);
      ctx.restore();
    }
    function desenhar() {
      ctx.clearRect(0, 0, W, H);
      desenharQuarto(ctx, ox, oy, N, PAREDE);
      const pose = dados.poses[pt.pose] || dados.poses.std;
      const f = pose.q[Math.floor(pt.t / (pose.rep || 1)) % pose.q.length];
      const [x, y] = tela(pt.i, pt.j);
      const ax = Math.round(ox + x), ay = Math.round(oy + y + TH);
      pedaco(`sd_${pt.dir}_0`, ax, ay, 0.28);
      pedaco(assetPet(pt.dir, f), ax, ay);
    }

    // caminho em linha reta, quadradinho por quadradinho (o quarto não tem obstáculos)
    function irPara(fi, fj) {
      const c = []; let i = Math.round(pt.i), j = Math.round(pt.j);
      while (i !== fi || j !== fj) { i += Math.sign(fi - i); j += Math.sign(fj - j); c.push([i, j]); }
      pt.caminho = c; pt.pose = c.length ? "mv" : "std"; pt.t = 0; pt.ate = 0;
    }
    // ação: fica uns segundos nela (as de pose parada, como sentar e deitar, ficam mais tempo)
    function fazer(p, seg) {
      // vira para quem está olhando (direções 2 a 4), para a ação aparecer bem
      pt.caminho = []; pt.pose = p; pt.t = 0;
      if (pt.dir < 2 || pt.dir > 4) pt.dir = Math.random() < .5 ? 2 : 4;
      const pose = dados.poses[p];
      pt.ate = (seg || (pose && pose.q.length > 1 ? 3 : 5)) * 12;
    }
    caixa.querySelectorAll("[data-pose]").forEach(b => b.onclick = () => { fazer(b.dataset.pose, 6); proxima = 12 * 8; });

    const ponto = ev => { const r = cv.getBoundingClientRect(); return [(ev.clientX - r.left) * W / r.width, (ev.clientY - r.top) * H / r.height]; };
    const quadradinho = ([px, py]) => { const x = px - ox, y = py - oy; return [Math.floor((y / TH + x / TW) / 2), Math.floor((y / TH - x / TW) / 2)]; };
    cv.style.cursor = "pointer";
    cv.addEventListener("click", ev => {
      const [i, j] = quadradinho(ponto(ev));
      if (i < 0 || j < 0 || i >= N || j >= N) return;
      irPara(i, j); proxima = 12 * 6;
    });

    // sozinho: de tempos em tempos anda até um lugar ou faz uma ação qualquer
    const calmo = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const SOZINHO = ["sit", "lay", "jmp", "pla", "snf", "scr", "beg", "eat"].filter(p => dados.poses[p]);
    let proxima = 12 * 2;
    const VEL = 1 / 8;
    desenhar();
    const timer = setInterval(() => {
      if (!document.body.contains(cv)) { clearInterval(timer); return; }
      pt.t++;
      if (pt.pose === "mv") {
        const [ni, nj] = pt.caminho[0] || [pt.i, pt.j];
        const di = ni - pt.i, dj = nj - pt.j, dist = Math.hypot(di, dj), v = VEL * (di && dj ? 1.41 : 1);
        if (dist > 0.001) pt.dir = olhar(di, dj);
        if (calmo || dist <= v) {
          pt.i = ni; pt.j = nj; pt.caminho.shift();
          if (!pt.caminho.length) { pt.pose = "std"; pt.t = 0; }
        } else { pt.i += di / dist * v; pt.j += dj / dist * v; }
      } else if (pt.ate && pt.t >= pt.ate) { pt.pose = "std"; pt.t = 0; pt.ate = 0; }
      if (!calmo && pt.pose === "std" && --proxima <= 0) {
        proxima = 12 * (3 + Math.random() * 4);
        if (Math.random() < 0.55) {
          let i, j; do { i = Math.floor(Math.random() * N); j = Math.floor(Math.random() * N); } while (i === Math.round(pt.i) && j === Math.round(pt.j));
          irPara(i, j);
        } else fazer(SOZINHO[Math.floor(Math.random() * SOZINHO.length)]);
      }
      desenhar();
    }, 1000 / 12);
  }

  /* ---------- Efeitos: o avatar no quarto com o efeito do Habbo ----------
     Desenhos e animação tirados do arquivo oficial do efeito: /efeitos/<lib>.png (folha) e /efeitos/<lib>.json =
     { folha: {nome: [x, y, l, a, offX, offY]}, sprites: {id: {member, dirs, staticY, dz: {dir: -1|1}}},
       avatar: {fg, bg} (holograma) ou null, frames: [{rep, dy, giro, fx: [[id, quadro, dx, dy]]}] }
     O avatar (64 x 110) tem o ponto de referência dos efeitos a 100 px do topo. */
  async function montarQuartoEfeito(caixa, { lib, nome = "", avatar }) {
    const [dados, folha] = await Promise.all([
      fetch(`/efeitos/${lib}.json`).then(r => { if (!r.ok) throw new Error("efeito"); return r.json(); }),
      new Promise((ok, falha) => { const im = new Image(); im.onload = () => ok(im); im.onerror = falha; im.src = `/efeitos/${lib}.png`; })
    ]);
    const N = 4, PAREDE = 120, REF_Y = 100;
    const W = 2 * N * TW + 24, oy = PAREDE + 40, H = oy + 2 * N * TH + 14, ox = W / 2;
    caixa.classList.add("quarto-vivo");
    caixa.innerHTML = `<div class="quarto-janela" style="position:relative;overflow:hidden;flex:none;width:100%">
        <canvas role="img" aria-label="Avatar com o efeito ${nome.replace(/"/g, "&quot;")}" style="position:absolute"></canvas></div>
      <div class="quarto-botoes"><button type="button" data-girar-avatar>⟳ Girar avatar</button><button type="button" data-liga>Tirar o efeito</button></div>
      <span class="quarto-dica">clique no chão para andar</span>`;
    const cv = caixa.querySelector("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    const janela = caixa.querySelector(".quarto-janela");
    const ajustar = () => {
      const jw = caixa.clientWidth;
      const botoes = caixa.querySelector(".quarto-botoes").offsetHeight || 40;
      const esc = Math.max(0.5, Math.min(2, (jw - 16) / W, (caixa.clientHeight - botoes - 40) / H));
      const cw = Math.round(W * esc), ch = Math.round(H * esc);
      janela.style.height = ch + "px";
      cv.style.width = cw + "px"; cv.style.height = ch + "px";
      cv.style.left = Math.round((jw - cw) / 2) + "px"; cv.style.top = "0px";
    };
    ajustar();
    if (window.ResizeObserver) new ResizeObserver(ajustar).observe(caixa);

    let desenharJa = () => {};
    const foto = fotosAvatar(avatar, () => desenharJa(), !!dados.avatar);
    for (let d = 0; d < 8; d++) { foto(d, "std", 0); for (let p = 0; p < 4; p++) foto(d, "wlk", p); }
    // holograma: o avatar vira uma imagem de duas cores (escuro -> cor da frente, claro -> cor de fundo), meio transparente
    const holo = new Map();
    function comHolo(im) {
      if (!dados.avatar) return im;
      if (holo.has(im)) return holo.get(im);
      const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
      const g = c.getContext("2d"); g.drawImage(im, 0, 0);
      let px;
      try { px = g.getImageData(0, 0, c.width, c.height); } catch (e) { holo.set(im, im); return im; }
      const d = px.data;
      const hex = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16));
      const [a, b] = [hex(dados.avatar.fg || "#00DDFF"), hex(dados.avatar.bg || "#FFFFFF")];
      for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue;
        const l = (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) / 255;
        for (let k = 0; k < 3; k++) d[i + k] = Math.round(a[k] + (b[k] - a[k]) * l);
        d[i + 3] = Math.round(d[i + 3] * .78);
      }
      g.putImageData(px, 0, 0);
      holo.set(im, c);
      return c;
    }

    const av = { i: 1, j: 2, dir: 4, pose: "std", t: 0, caminho: [], ultima: null };
    let ligado = true, q = 0, tq = 0; // quadro da animação do efeito e há quantos ticks está nele
    function pedaco(nomeA, x0, y0) {
      const a = dados.folha[nomeA]; if (!a) return;
      ctx.drawImage(folha, a[0], a[1], a[2], a[3], x0 - a[4], y0 - a[5], a[2], a[3]);
    }
    function desenhar() {
      ctx.clearRect(0, 0, W, H);
      desenharQuarto(ctx, ox, oy, N, PAREDE);
      const f = ligado ? dados.frames[q % dados.frames.length] : { dy: 0, fx: [] };
      // holograma gira sozinho quando está parado
      const dir = ligado && f.giro != null && av.pose === "std" ? (av.dir + f.giro) % 8 : av.dir;
      const passo = av.pose === "wlk" ? Math.floor(av.t / 4) % 4 : 0;
      let im = foto(dir, av.pose, passo) || foto(dir, "std", 0) || av.ultima;
      if (!im) return;
      av.ultima = im;
      if (ligado) im = comHolo(im);
      const [x, y] = tela(av.i, av.j);
      const esq = Math.round(ox + x - im.width / 2), topo = Math.round(oy + y + TH - im.height + 8);
      const dy = ligado ? (f.dy || 0) : 0;
      const camada = lado => {
        if (!ligado) return;
        for (const [id, sp] of Object.entries(dados.sprites)) {
          if ((sp.dz[dir] || 0) < 0 !== (lado < 0)) continue;
          const fx = f.fx.find(o => o[0] === id) || [id, 0, 0, 0];
          pedaco(`h_${sp.member}_${sp.dirs ? dir : 0}_${fx[1]}`, esq + (fx[2] || 0), topo + REF_Y + (sp.staticY ? 0 : dy) + (fx[3] || 0));
        }
      };
      camada(-1);
      ctx.drawImage(im, esq, topo + dy);
      camada(1);
    }
    desenharJa = desenhar;

    function irPara(fi, fj) {
      const c = []; let i = Math.round(av.i), j = Math.round(av.j);
      while (i !== fi || j !== fj) { i += Math.sign(fi - i); j += Math.sign(fj - j); c.push([i, j]); }
      av.caminho = c; if (c.length) { av.pose = "wlk"; av.t = 0; }
    }
    const ponto = ev => { const r = cv.getBoundingClientRect(); return [(ev.clientX - r.left) * W / r.width, (ev.clientY - r.top) * H / r.height]; };
    const quadradinho = ([px, py]) => { const x = px - ox, y = py - oy; return [Math.floor((y / TH + x / TW) / 2), Math.floor((y / TH - x / TW) / 2)]; };
    cv.style.cursor = "pointer";
    cv.addEventListener("click", ev => {
      const [i, j] = quadradinho(ponto(ev));
      if (i >= 0 && j >= 0 && i < N && j < N) irPara(i, j);
    });
    caixa.querySelector("[data-girar-avatar]").onclick = () => { if (av.pose === "std") { av.dir = (av.dir + 1) % 8; desenhar(); } };
    const liga = caixa.querySelector("[data-liga]");
    liga.onclick = () => { ligado = !ligado; liga.textContent = ligado ? "Tirar o efeito" : "Colocar o efeito"; desenhar(); };

    // relógio de 24 quadros por segundo (o efeito anda em cada quadro; a caminhada, a cada 2)
    const calmo = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const VEL = 1 / 12;
    desenhar();
    const timer = setInterval(() => {
      if (!document.body.contains(cv)) { clearInterval(timer); return; }
      if (!calmo && ligado && ++tq >= (dados.frames[q % dados.frames.length].rep || 1)) { tq = 0; q = (q + 1) % dados.frames.length; }
      if (av.pose === "wlk") {
        av.t++;
        const [ni, nj] = av.caminho[0] || [av.i, av.j];
        const di = ni - av.i, dj = nj - av.j, dist = Math.hypot(di, dj), v = VEL * (di && dj ? 1.41 : 1);
        if (dist > 0.001) av.dir = olhar(di, dj);
        if (calmo || dist <= v) {
          av.i = ni; av.j = nj; av.caminho.shift();
          if (!av.caminho.length) { av.pose = "std"; av.t = 0; }
        } else { av.i += di / dist * v; av.j += dj / dist * v; }
      }
      desenhar();
    }, 1000 / 24);
  }

  window.MobiHabbo = { carregar, montarQuarto, montarQuartoPet, montarQuartoEfeito };
})();
