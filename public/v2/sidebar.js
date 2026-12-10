/* NFT-SE v2 — estrutura do app (só em /v2/; a página de entrada põe este arquivo no fim do catálogo).
   Computador: menu lateral (abre aberto; recolhe para ícones).
   Celular: barra de cima simples e barra de baixo fixa com Início, Catálogo, Buscar, Sacola e Conta.
   Início e Catálogo são telas separadas: /v2/ é a vitrine e /v2/?catalogo é a busca (com cat, ordem e q
   no endereço). O catálogo continua desenhando as duas na rota "" e a v2 mostra uma ou outra.
   Nada é copiado do catálogo: os elementos do topo (marca, busca, categorias, área da conta) MUDAM
   de lugar. Assim os cliques e o renderAuthArea() do catálogo continuam funcionando sem mudança.
   Nada é gravado no navegador.
   Segurança: innerHTML só recebe textos fixos deste arquivo. Nome e foto da pessoa são lidos do
   que o catálogo já mostrou e entram por textContent / propriedade src. */
// Ponte com o estado do catálogo. aba, ordem e termo são "let" do script do catálogo: outro script só
// enxerga essas variáveis no nível de cima (fora de função com nomes iguais), por isso a ponte fica aqui.
var v2Catalogo = {
  ler: function () { try { return { aba: aba, ordem: ordem, termo: termo }; } catch (e) { return null; } },
  abas: function () { try { return ["todos"].concat(ABAS.map(function (a) { return a.id; }), ABA_TEMA ? [ABA_TEMA.id] : []); } catch (e) { return []; } },
  ordens: function () { try { return ORDENS.map(function (o) { return o.id; }); } catch (e) { return []; } },
  total: function () { try { return CATALOGO.length; } catch (e) { return 0; } },
  por: function (o) {
    try {
      if (o.aba !== undefined) aba = o.aba;
      if (o.ordem !== undefined) ordem = o.ordem;
      if (o.termo !== undefined) termo = o.termo;
      return true;
    } catch (e) { return false; }
  },
  desenhar: function () { try { if (typeof render === "function") render(); } catch (e) {} },
  // sacola (só leitura de preço de referência; o valor cobrado é calculado no servidor, no pagamento)
  visitante: function () { try { return !!VISITANTE; } catch (e) { return false; } },
  item: function (slug) { try { return itemPorSlug(slug) || null; } catch (e) { return null; } },
  sacola: function () { try { return Array.from(minhaSacola).map(itemPorSlug).filter(Boolean); } catch (e) { return []; } },
  naSacola: function (slug) { try { return minhaSacola.has(slug); } catch (e) { return false; } },
  preco: function (it) {
    try {
      if (it.consulte || !(it.preco > 0)) return null;
      var v = valorSacola(it);
      return { valor: v, qtd: qtdItem(it), texto: fmtPreco(v) };
    } catch (e) { return null; }
  },
  dinheiro: function (v) { try { return fmtPreco(v); } catch (e) { return "R$ " + v.toFixed(2); } },
  arte: function (it) { try { return it.tipo === "furni" && MEDIDAS_MOBIS[it.slug] ? "/mobis/" + it.slug + ".png" : arteDoItem(it); } catch (e) { return ""; } },
  tipo: function (it) { try { return categoriaDoItem(it) || (ABAS.find(function (a) { return a.id === it.tipo; }) || {}).rotulo || ""; } catch (e) { return ""; } },
  tirar: function (slug) { try { return Promise.resolve(toggleSacola(slug, true)); } catch (e) { return Promise.resolve(); } },
  convite: function (motivo) { try { mostrarConvite(motivo); } catch (e) {} },
  // temporada no ar (Natal, Halloween...): só id, nome e cor, para o cartão do menu
  tema: function () { try { return ABA_TEMA ? { id: ABA_TEMA.id, rotulo: ABA_TEMA.rotulo, cor: ABA_TEMA.cor } : null; } catch (e) { return null; } },
  discord: function () { try { return /^https:\/\/discord\.(gg|com)\//.test(CONVITE_DISCORD) ? CONVITE_DISCORD : ""; } catch (e) { return ""; } },
  // favoritar sem render(): a mesma chamada do catálogo (POST /api/favoritos); a v2 atualiza só o botão
  podeFavoritar: function () { try { return !VISITANTE && estadoSessao === "ATIVA"; } catch (e) { return false; } },
  favoritar: function (slug) {
    try {
      return apiFetch(API_BASE + "/api/favoritos", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug: slug })
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) {
          if (!r.ok) return { erro: typeof d.erro === "string" ? d.erro.slice(0, 200) : "Não consegui favoritar agora." };
          contagens[slug] = d.contagem;
          if (d.favoritado) meusFavoritos.add(slug); else meusFavoritos.delete(slug);
          return { favoritado: !!d.favoritado, contagem: d.contagem };
        });
      }).catch(function () { return { erro: "Não consegui favoritar agora." }; });
    } catch (e) { return Promise.resolve({ erro: "Não consegui favoritar agora." }); }
  },
  // 4 itens para a vitrine "Toda a coleção" do início: os mais curtidos que não estão nas novidades (cards do próprio catálogo)
  vitrine: function (n) {
    try {
      var recentes = CATALOGO.filter(function (it) { return !SO_TEMA.has(it.slug); })
        .sort(function (a, b) { return chaveRecente(b) - chaveRecente(a); }).slice(0, 4).map(function (it) { return it.slug; });
      var lista = CATALOGO.filter(function (it) { return recentes.indexOf(it.slug) < 0 && !SO_TEMA.has(it.slug) && (it.preco > 0 || it.consulte); });
      lista.sort(function (a, b) { return (contagens[b.slug] || 0) - (contagens[a.slug] || 0); });
      if (!lista.length) return null;
      var artes = lista.slice(n, n + 12).map(function (it) {
        return it.tipo === "furni" && MEDIDAS_MOBIS[it.slug] ? "/mobis/" + it.slug + ".png" : arteDoItem(it);
      }).filter(Boolean).slice(0, 3);
      return { html: cardsHTML(lista.slice(0, n), ""), artes: artes };
    } catch (e) { return null; }
  },
  ligarCards: function () { try { ligarCliquesGrade(); } catch (e) {} },
  pagamentoOnline: function () { try { return !!PIX_MODO; } catch (e) { return false; } },
  // a finalização de compra parte com tudo marcado (o mesmo que a gaveta mostrou)
  marcarTudo: function () { try { desmarcadosSacola.clear(); } catch (e) {} },
  // "Comprar pelo Discord" direto da gaveta: a mesma chamada da página de finalização (POST /api/sacola, acao "perguntar")
  comprarDiscord: function () {
    var lista = Array.from(minhaSacola).map(itemPorSlug).filter(Boolean);
    var qtds = {};
    lista.forEach(function (it) { qtds[it.slug] = qtdNaSacola[it.slug] || 1; });
    return apiFetch(API_BASE + "/api/sacola", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ acao: "perguntar", modo: PIX_MODO ? "comprar" : "", qtds: PIX_MODO ? qtds : undefined,
        itens: lista.map(function (it) { return { slug: it.slug, nome: it.pt, nomeIngles: it.en, tipo: it.tipo }; }) })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        var texto = (PIX_MODO ? "Quero comprar:\n" : "Quero saber o preço de:\n") +
          lista.map(function (it) { var q = qtds[it.slug]; return "• " + (PIX_MODO && q > 1 ? q + "× " : "") + it.pt + " (" + it.en + ")"; }).join("\n");
        return { ok: r.ok, dados: d, texto: texto };
      });
    });
  }
};

(function () {
  "use strict";
  if (!/^\/v2(\/|$)/.test(location.pathname)) return;
  if (document.getElementById("v2Lateral")) return;

  var topo = document.querySelector("header.topo");
  var interno = topo && topo.querySelector(".topo-int");
  if (!topo || !interno) return;

  var CELULAR = matchMedia("(max-width:760px)");
  var raiz = document.documentElement;
  raiz.classList.add("v2");

  function svg(caminhos) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + caminhos + "</svg>"; }
  var ICONE = {
    inicio: '<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h4.5v-5.5h3V20H18V9.5"/>',
    editor: '<path d="M9.6 6.4a2.4 2.4 0 1 1 3.4 2.2c-.6.3-1 .9-1 1.6v.8"/><path d="M12 11 3.2 17.1c-.9.6-.5 1.9.6 1.9h16.4c1.1 0 1.5-1.3.6-1.9L12 11z"/>',
    sacola: '<path d="M8.5 8V6.5a3.5 3.5 0 0 1 7 0V8"/><path d="M5.2 7h13.6c.6 0 1 .4 1.1 1l1 12.3c.1.9-.6 1.7-1.5 1.7H4.6c-.9 0-1.6-.8-1.5-1.7l1-12.3c.1-.6.5-1 1.1-1z"/>',
    sino: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    favoritos: '<path d="M12 20s-7.5-4.6-7.5-10.1A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>',
    visuais: '<rect x="4.5" y="3" width="15" height="16.5" rx="1.5"/><path d="M12 3v16.5M10 10.5v2M14 10.5v2M7 19.5V21M17 19.5V21"/>',
    recompensas: '<rect x="3.5" y="8.5" width="17" height="4" rx="1"/><path d="M5 12.5v7.5h14v-7.5M12 8.5V20M12 8.5c-1.2-2.8-5.5-3.6-5.5-1.2 0 1.6 3 1.2 5.5 1.2zM12 8.5c1.2-2.8 5.5-3.6 5.5-1.2 0 1.6-3 1.2-5.5 1.2z"/>',
    cubos: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
    perfil: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20.5c.8-4 3.8-6.2 7.5-6.2s6.7 2.2 7.5 6.2"/>',
    admin: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
    sair: '<path d="M14 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H14"/><path d="M10.5 12h9.5M16.5 8.5 20 12l-3.5 3.5"/>',
    entrar: '<path d="M10 4.5h7.5A1.5 1.5 0 0 1 19 6v12a1.5 1.5 0 0 1-1.5 1.5H10"/><path d="M4 12h10M10.5 8.5 14 12l-3.5 3.5"/>',
    busca: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
    categorias: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
    // painel lateral com a setinha dentro (não confunde com o "Voltar"); recolhido, só a setinha vira
    recolher: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9 4.5v15"/><path class="v2-seta" d="M15.5 9.5 13 12l2.5 2.5"/>',
    abrir: '<path d="M6 9l6 6 6-6"/>',
    pausar: '<path d="M9 6.5v11M15 6.5v11"/>',
    tocar: '<path d="M8.5 6v12l9.5-6z"/>',
    fechar: '<path d="M6 6l12 12M18 6 6 18"/>',
    floco: '<path d="M12 2.5v19M3.8 7.25l16.4 9.5M3.8 16.75l16.4-9.5M9.4 4.6 12 7.2 14.6 4.6M17.1 6 16.2 9.6 19.7 10.6M19.7 13.4 16.2 14.4 17.1 18M14.6 19.4 12 16.8 9.4 19.4M6.9 18 7.8 14.4 4.3 13.4M4.3 10.6 7.8 9.6 6.9 6"/>',
    brilho: '<path d="M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8z"/>',
    discord: '<path class="v2-cheio" d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52c-.21.38-.44.87-.6 1.25a18.27 18.27 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25 19.74 19.74 0 0 0-4.88 1.52C.53 9.05-.32 13.58.1 18.06a19.9 19.9 0 0 0 6.11 3.08c.46-.63.87-1.3 1.22-1.99a13.1 13.1 0 0 1-1.92-.92l.37-.29c3.93 1.79 8.18 1.79 12.06 0l.37.29a12.3 12.3 0 0 1-1.92.92c.36.7.77 1.36 1.22 1.99a19.84 19.84 0 0 0 6.03-3.09c.5-5.18-.84-9.67-3.55-13.69zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42s.96-2.42 2.16-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.15-1.09-2.15-2.42s.95-2.42 2.15-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42z"/>',
    cadeado: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v2"/>',
    escudo: '<path d="M12 3 5 6v5.5c0 4.3 3 7.9 7 9.5 4-1.6 7-5.2 7-9.5V6z"/><path d="m8.8 12 2.3 2.3 4.3-4.5"/>',
    lixeira: '<path d="M4.5 7h15M9.5 7V5.2c0-.7.5-1.2 1.2-1.2h2.6c.7 0 1.2.5 1.2 1.2V7"/><path d="M6.5 7l.8 12.1c.1.8.7 1.4 1.5 1.4h6.4c.8 0 1.4-.6 1.5-1.4L17.5 7M10.2 10.5v6.5M13.8 10.5v6.5"/>'
  };
  var ROTAS_CONTA = ["perfil", "visuais", "favoritos", "cubos", "recompensas", "admin", "editor"];

  function criar(tag, classe, html) {
    var el = document.createElement(tag);
    if (classe) el.className = classe;
    if (html) el.innerHTML = html;   // só textos fixos deste arquivo
    return el;
  }
  function botaoIcone(classe, icone, rotulo) {
    var b = criar("button", "v2-botao-icone " + classe, svg(ICONE[icone]));
    b.type = "button";
    b.setAttribute("aria-label", rotulo);
    b.title = rotulo;
    return b;
  }
  // Celular: arrastar um carrossel não pode abrir o card. Se o dedo andou de lado (ou o carrossel rolou) há
  // menos de 0,4 s, o "clique" que o navegador gera ao soltar é ignorado. Toque parado continua abrindo.
  var CARROSSEIS = ".v2-vitrine-trilho,.v2-destaques,.fila,.grade-novos";
  var toqueIni = null, arrastouEm = 0;
  document.addEventListener("touchstart", function (e) { var p = e.touches[0]; toqueIni = { x: p.clientX, y: p.clientY }; }, { passive: true, capture: true });
  document.addEventListener("touchmove", function (e) {
    if (!toqueIni) return;
    var p = e.touches[0];
    if (Math.abs(p.clientX - toqueIni.x) > 10 && Math.abs(p.clientX - toqueIni.x) > Math.abs(p.clientY - toqueIni.y)) arrastouEm = Date.now();
  }, { passive: true, capture: true });
  document.addEventListener("scroll", function (e) {
    if (e.target && e.target.nodeType === 1 && e.target.matches(CARROSSEIS)) arrastouEm = Date.now();
  }, { passive: true, capture: true });
  document.addEventListener("click", function (e) {
    if (Date.now() - arrastouEm > 400 || !(e.target.closest && e.target.closest(CARROSSEIS))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  function seloNovo() { var s = criar("span", "v2-novo"); s.textContent = "Novo"; return s; }
  function linkComIcone(classe, href, icone, rotulo) {
    var a = criar("a", classe, svg(ICONE[icone]));
    a.href = href;
    var t = criar("span", "v2-txt");
    t.textContent = rotulo;
    a.appendChild(t);
    return a;
  }

  // ======================= Computador: menu lateral =======================
  var lateral = criar("aside", "v2-lateral");
  lateral.id = "v2Lateral";
  lateral.setAttribute("aria-label", "Menu principal");

  var cabeca = criar("div", "v2-cabeca");
  var marca = interno.querySelector(".marca");
  if (marca) cabeca.appendChild(marca);
  var recolher = botaoIcone("v2-recolher", "recolher", "Recolher menu");
  recolher.setAttribute("aria-controls", "v2Lateral");
  cabeca.appendChild(recolher);
  lateral.appendChild(cabeca);

  var caixaBusca = criar("div", "v2-busca");
  var lupa = botaoIcone("v2-lupa", "busca", "Buscar");
  caixaBusca.appendChild(lupa);
  var busca = document.getElementById("busca");
  if (busca) { busca.placeholder = "Buscar por nome, tipo..."; caixaBusca.appendChild(busca); }
  lateral.appendChild(caixaBusca);

  var rolagem = criar("div", "v2-rolagem");
  var nav = criar("nav", "v2-nav");
  nav.setAttribute("aria-label", "Páginas");
  [
    { href: "#editor", rotulo: "Editor de Visuais", icone: "editor" },
    { href: "#sacola", rotulo: "Sacola", icone: "sacola", soMembro: true },
    { href: "#favoritos", rotulo: "Favoritos", icone: "favoritos", soMembro: true },
    { href: "#visuais", rotulo: "Meus visuais", icone: "visuais", soMembro: true },
    { href: "#cubos", rotulo: "Fidelidade", icone: "cubos", novo: true, convite: "cubinhos", dica: "Programa de fidelidade (Cubos)" },
    { href: "#recompensas", rotulo: "Caixas Misteriosas", icone: "recompensas", novo: true, convite: "recompensas" }
  ].forEach(function (l) {
    var a = linkComIcone("v2-link" + (l.soMembro ? " v2-so-membro" : ""), l.href, l.icone, l.rotulo);
    a.title = l.dica || l.rotulo;
    if (l.convite) a.dataset.v2Convite = l.convite;
    if (l.novo) a.appendChild(seloNovo());
    nav.appendChild(a);
  });
  rolagem.appendChild(nav);

  // Início (vitrine) e o grupo Catálogo: o nome leva à página; a seta só mostra/oculta as categorias.
  var URL_INICIO = location.pathname.replace(/\/?$/, "/");
  var linkInicio = linkComIcone("v2-link v2-ir-inicio", URL_INICIO, "inicio", "Início");
  linkInicio.title = "Início";
  nav.insertBefore(linkInicio, nav.firstChild);
  var grupoCat = criar("div", "v2-grupo-cat");
  var cabCat = criar("div", "v2-grupo-cab");
  var linkCat = linkComIcone("v2-link v2-ir-catalogo", URL_INICIO + "?catalogo", "categorias", "Catálogo");
  linkCat.title = "Catálogo";
  var alternarCat = criar("button", "v2-alternar", svg(ICONE.abrir));
  alternarCat.type = "button";
  alternarCat.setAttribute("aria-label", "Mostrar categorias");   // o texto acompanha o estado (atualizarGrupoCat)
  alternarCat.setAttribute("aria-controls", "v2ListaCat");
  cabCat.appendChild(linkCat);
  cabCat.appendChild(alternarCat);
  var listaCat = criar("div", "v2-lista-cat");
  listaCat.id = "v2ListaCat";
  grupoCat.appendChild(cabCat);
  grupoCat.appendChild(listaCat);
  nav.insertBefore(grupoCat, linkInicio.nextSibling);
  // menu recolhido: a lista de categorias abre na altura do ícone do Catálogo (o mouse vai reto para o lado,
  // sem precisar de diagonal), sem passar do fim da tela
  function alinharListaCat() {
    if (!raiz.classList.contains("v2-recolhida")) { listaCat.style.top = ""; return; }
    var topoCab = cabCat.getBoundingClientRect().top, max = window.innerHeight - listaCat.offsetHeight - 8;
    listaCat.style.top = Math.max(8, Math.min(topoCab, max)) + "px";
  }
  grupoCat.addEventListener("pointerenter", alinharListaCat);
  grupoCat.addEventListener("focusin", alinharListaCat);

  // Categorias: o mesmo menu do topo, agora dentro do grupo Catálogo.
  var menuCat = interno.querySelector(".menu-cat");
  var catMenu = document.getElementById("catMenu");
  if (menuCat) {
    listaCat.appendChild(menuCat);
    if (catMenu) catMenu.querySelectorAll("button[data-cat]").forEach(function (b) { b.title = b.textContent.trim(); });
    // Temporada (Natal, enquanto o tema estiver no ar): sobe para o topo da lista, para não ficar escondida
    // pela rolagem. Continua dentro do #catMenu, onde o catálogo escuta o clique.
    var temporada = catMenu && catMenu.querySelector('button[data-cat="tema"]');
    if (temporada) { temporada.classList.add("v2-tema"); catMenu.insertBefore(temporada, catMenu.firstChild); }
  }
  lateral.appendChild(rolagem);

  var linkEditorTopo = interno.querySelector(".link-editor");
  if (linkEditorTopo) linkEditorTopo.remove();

  var pe = criar("div", "v2-pe");
  var auth = document.getElementById("authArea");
  lateral.appendChild(pe);
  // ---------- C19. Pé do menu lateral: destaque do momento + rodapé ----------
  // O cartão muda com o momento (hoje: a temporada no ar) e some quando não há nada; o rodapé tem o servidor
  // no Discord e as políticas. Menu recolhido: só o ícone do Discord.
  // ---------- Neve pixelada do cartão de Natal (estilo Habbo: 1 quadradinho = 1px, contorno preto) ----------
  // Pixel art de 1px distorce em escalas quebradas do Windows (125%, 150%): cada pixel viraria 1 ou 2 da tela.
  // Por isso a neve é pintada num canvas na resolução real da tela: 1 pixel da arte = k pixels da tela (k inteiro)
  // e o canvas fica encaixado na grade de pixels da tela. A arte (260×18) é ajustada à largura do cartão
  // tirando ou repetindo trechos entre duas colunas iguais, então a emenda não aparece.
  var FLOCO = ["..k..", ".kbk.", "kbbbk", ".kbk.", "..k.."];
  function colunasDaNeve(base, n) {
    var assin = [], x, y, o;
    for (x = 0; x < base.w; x++) {
      var s = "";
      for (y = 0; y < base.h; y++) { o = (y * base.w + x) * 4; s += base.px[o + 3] ? base.px[o] + "," + base.px[o + 1] + "," + base.px[o + 2] + ";" : "-;"; }
      assin.push(s);
    }
    var cols = [];
    for (x = 0; x < base.w; x++) cols.push(x);
    for (var volta = 0; cols.length !== n && volta < 60; volta++) {
      var falta = n - cols.length, meio = cols.length / 2, melhor = null;
      for (var d = Math.min(Math.abs(falta), 120); d >= 1 && !melhor; d--) {
        for (var i = 12; i + d < cols.length - 12; i++) {
          if (assin[cols[i]] === assin[cols[i + d]] && (!melhor || Math.abs(i - meio) < Math.abs(melhor.i - meio))) melhor = { i: i, d: d };
        }
      }
      if (!melhor) break;
      if (falta < 0) cols.splice(melhor.i, melhor.d);                                               // tira [i, i+d)
      else cols.splice.apply(cols, [melhor.i, 0].concat(cols.slice(melhor.i, melhor.i + melhor.d)));   // repete [i, i+d)
    }
    return cols;
  }
  function montarNeve(card, caixa) {
    var faixa = criar("canvas"), floco = criar("canvas"), base = null, chave = "";
    caixa.appendChild(faixa);
    caixa.appendChild(floco);
    // encaixa o canvas na grade da tela: (xTela, yTela) em pixels da tela, medidos da janela
    function encaixar(cv, r, dpr, xTela, yTela) {
      cv.style.left = (xTela / dpr - r.left - card.clientLeft) + "px";
      cv.style.top = (yTela / dpr - r.top - card.clientTop) + "px";
      cv.style.width = (cv.width / dpr) + "px";
      cv.style.height = (cv.height / dpr) + "px";
    }
    function pintar() {
      var r = card.getBoundingClientRect();
      if (!base || !r.width) return;
      var dpr = window.devicePixelRatio || 1, k = Math.max(1, Math.round(dpr));
      var n = Math.round(r.width * dpr / k) + 6, nova = n + "|" + k;
      if (nova !== chave) {
        chave = nova;
        var cols = colunasDaNeve(base, n);
        faixa.width = cols.length * k;
        faixa.height = base.h * k;
        var cx = faixa.getContext("2d"), img = cx.createImageData(faixa.width, faixa.height), d = img.data;
        for (var y = 0; y < faixa.height; y++) {
          for (var x = 0; x < faixa.width; x++) {
            var o = (((y / k) | 0) * base.w + cols[(x / k) | 0]) * 4, i = (y * faixa.width + x) * 4;
            d[i] = base.px[o]; d[i + 1] = base.px[o + 1]; d[i + 2] = base.px[o + 2]; d[i + 3] = base.px[o + 3];
          }
        }
        cx.putImageData(img, 0, 0);
        floco.width = FLOCO[0].length * k;
        floco.height = FLOCO.length * k;
        var fx = floco.getContext("2d"), estilo = getComputedStyle(caixa);
        var cores = { k: estilo.color, b: estilo.getPropertyValue("--ds-neve-branco").trim() };
        FLOCO.forEach(function (linha, yy) {
          for (var xx = 0; xx < linha.length; xx++) if (cores[linha[xx]]) { fx.fillStyle = cores[linha[xx]]; fx.fillRect(xx * k, yy * k, k, k); }
        });
      }
      // a linha 7 da arte é a borda de cima do cartão; a arte passa 3 pixels dela para cada lado
      encaixar(faixa, r, dpr, Math.round(r.left * dpr) - 3 * k, Math.round(r.top * dpr) - 7 * k);
      encaixar(floco, r, dpr, Math.round((r.right - 16) * dpr) - floco.width, Math.round((r.bottom - 16) * dpr) - floco.height);
    }
    var arte = new Image();
    arte.onload = function () {
      try {
        var tmp = document.createElement("canvas");
        tmp.width = arte.naturalWidth;
        tmp.height = arte.naturalHeight;
        var tc = tmp.getContext("2d");
        tc.drawImage(arte, 0, 0);
        base = { w: tmp.width, h: tmp.height, px: tc.getImageData(0, 0, tmp.width, tmp.height).data };
        pintar();
      } catch (e) { /* sem canvas: o cartão fica só com o fundo azul-clarinho */ }
    };
    arte.src = "/v2/neve-natal.png?v=2";
    if (window.ResizeObserver) { var ro = new ResizeObserver(pintar); ro.observe(card); ro.observe(lateral); }
    window.addEventListener("resize", pintar);   // zoom e troca de escala do Windows também chegam aqui
  }
  // O cartão pode ser fechado (sobra espaço para o menu); a escolha vale para aquela temporada: a próxima aparece.
  var CHAVE_PE = "nftse_v2_temporada_fechada";
  function peFechado(id) { try { return localStorage.getItem(CHAVE_PE) === String(id); } catch (e) { return false; } }
  (function montarPe() {
    var tema = v2Catalogo.tema();
    if (tema && !peFechado(tema.id)) {
      var natal = tema.cor === "natal";
      var card = criar("div", "v2-pe-destaque");
      var ico = criar("span", "v2-pe-destaque-ico", svg(ICONE[natal ? "floco" : "brilho"]));
      var tt = criar("b");
      tt.textContent = "Temporada de " + tema.rotulo;
      var tx = criar("p");
      tx.textContent = "Os itens de " + tema.rotulo + " reunidos numa categoria só.";
      var ir = criar("button", "v2-pe-destaque-ir");
      ir.type = "button";
      ir.textContent = "Ver itens de " + tema.rotulo;
      ir.insertAdjacentHTML("beforeend", svg('<path d="M5 12h13M13 6l6 6-6 6"/>'));
      ir.addEventListener("click", function () { irCatalogo(tema.id); });
      var fechar = botaoIcone("v2-pe-destaque-fechar", "fechar", "Fechar o aviso da Temporada de " + tema.rotulo);
      fechar.addEventListener("click", function () {
        try { localStorage.setItem(CHAVE_PE, String(tema.id)); } catch (e) {}
        card.remove();
        var proximo = pe.querySelector("a,button") || nav.querySelector("a.v2-link");
        if (proximo) proximo.focus();
      });
      // Natal: papel azul-clarinho com neve pixelada em cima, como nas letras do Habbo (desenho fixo, sem dado de fora)
      if (natal) {
        card.dataset.tema = "natal";
        var neve = criar("span", "v2-neve");
        neve.setAttribute("aria-hidden", "true");
        card.insertBefore(neve, card.firstChild);
        montarNeve(card, neve);
      }
      card.appendChild(fechar);
      card.appendChild(ico);
      card.appendChild(tt);
      card.appendChild(tx);
      card.appendChild(ir);
      pe.appendChild(card);
    }
    var url = v2Catalogo.discord();
    if (url) {
      var dc = linkComIcone("v2-link v2-pe-discord", url, "discord", "Servidor no Discord");
      dc.target = "_blank";
      dc.rel = "noopener";
      dc.title = "Servidor no Discord (abre em outra aba)";
      pe.appendChild(dc);
    }
    var legal = criar("p", "v2-pe-legal");
    var priv = criar("a");
    priv.href = "/privacidade.html";
    priv.textContent = "Privacidade";
    var cook = criar("a");
    cook.href = "/cookies.html";
    cook.textContent = "Cookies";
    var pref = criar("button");
    pref.type = "button";
    pref.setAttribute("data-preferencias-cookies", "");   // o consentimento.js abre as preferências
    pref.textContent = "Preferências";
    legal.appendChild(priv);
    legal.appendChild(document.createTextNode(" · "));
    legal.appendChild(cook);
    legal.appendChild(document.createTextNode(" · "));
    legal.appendChild(pref);
    pe.appendChild(legal);
  })();

  // computador: barra de cima fixa, alinhada ao mesmo container das páginas. À esquerda, os destaques (no início);
  // à direita, notificações, sacola, Cubos e a conta (onde se costuma procurar).
  var barraTopo = criar("div", "v2-topo-barra");
  var barraInt = criar("div", "v2-topo-int");
  var slotTopo = criar("div", "v2-topo-esq");
  var cantoConta = criar("div", "v2-canto-conta");
  barraInt.appendChild(slotTopo);
  barraInt.appendChild(cantoConta);
  barraTopo.appendChild(barraInt);
  document.body.appendChild(barraTopo);
  document.body.insertBefore(lateral, document.body.firstChild);

  // ======================= Celular: jeito de app =======================
  // barra de cima: marca + (sininho e Cubos da área da conta)
  var appTopo = criar("div", "v2-app-topo");
  var nome = criar("a", "v2-nome");
  nome.href = URL_INICIO;
  // o cubo da marca ao lado do nome, parado (no celular a barra de cima rola junto com a página)
  nome.innerHTML = '<span class="cubo-logo" aria-hidden="true"><span class="cubo3d"><i></i><i></i><i></i><i></i><i></i><i></i></span></span>';
  nome.appendChild(document.createTextNode("NFT-SE"));
  appTopo.appendChild(nome);
  document.body.insertBefore(appTopo, lateral.nextSibling);

  // barra de baixo
  var barra = criar("nav", "v2-barra");
  barra.setAttribute("aria-label", "Navegação principal");
  function aba(tipo, icone, rotulo, href) {
    var el = criar(href ? "a" : "button", "v2-aba");
    if (href) el.href = href; else el.type = "button";
    var ico = criar("span", "v2-aba-ico", svg(ICONE[icone]));
    var t = criar("span", "v2-aba-txt");
    t.textContent = rotulo;
    el.appendChild(ico);
    el.appendChild(t);
    el.dataset.aba = tipo;
    barra.appendChild(el);
    return el;
  }
  // No centro, o cubo da marca leva à página inicial (a busca fica no painel do catálogo e no botão fixo).
  // Favoritos fica no menu da conta; aqui entra o sino (as notificações), com o mesmo contador do sino do topo
  var abaNotif = aba("notificacoes", "sino", "Notificações");
  var abaCat = aba("catalogo", "categorias", "Catálogo", URL_INICIO + "?catalogo");
  var abaInicio = aba("inicio", "inicio", "Início", URL_INICIO);
  abaInicio.classList.add("v2-aba-cubo");
  abaInicio.querySelector(".v2-aba-ico").innerHTML = '<span class="cubo-logo" aria-hidden="true"><span class="cubo3d"><i></i><i></i><i></i><i></i><i></i><i></i></span></span>';
  abaInicio.querySelector(".v2-aba-txt").className = "v2-so-leitor";
  var abaSacola = aba("sacola", "sacola", "Sacola", "#sacola");
  var abaConta = aba("conta", "perfil", "Conta");
  var contador = criar("span", "v2-contador");
  contador.hidden = true;
  abaSacola.querySelector(".v2-aba-ico").appendChild(contador);
  abaConta.setAttribute("aria-expanded", "false");
  document.body.appendChild(barra);
  abaNotif.setAttribute("aria-expanded", "false");
  var contadorNotif = criar("span", "v2-contador");
  contadorNotif.hidden = true;
  abaNotif.querySelector(".v2-aba-ico").appendChild(contadorNotif);

  // busca encaixada acima da barra de baixo
  var doca = criar("div", "v2-busca-doca");
  doca.id = "v2BuscaDoca";
  var fecharBusca = botaoIcone("v2-fechar-busca", "fechar", "Fechar busca");
  doca.appendChild(fecharBusca);
  document.body.appendChild(doca);

  // folhas: véu + Categorias + Conta
  var veu = criar("div", "v2-veu");
  document.body.appendChild(veu);
  function folha(id, titulo) {
    var f = criar("section", "v2-folha");
    f.id = id;
    f.setAttribute("role", "dialog");
    f.setAttribute("aria-modal", "true");
    f.setAttribute("aria-labelledby", id + "Titulo");
    f.appendChild(criar("div", "v2-folha-alca"));
    var cab = criar("div", "v2-folha-cab");
    var h = criar("h2");
    h.id = id + "Titulo";
    h.textContent = titulo;
    cab.appendChild(h);
    var x = botaoIcone("v2-fechar-folha", "fechar", "Fechar");
    x.addEventListener("click", function () { fecharFolhas(true); });
    cab.appendChild(x);
    f.appendChild(cab);
    var corpo = criar("div", "v2-folha-corpo");
    f.appendChild(corpo);
    document.body.appendChild(f);
    return { el: f, corpo: corpo, titulo: h };
  }
  var folhaConta = folha("v2FolhaConta", "Sua conta");
  abaConta.setAttribute("aria-controls", "v2FolhaConta");

  // ---------- onde fica cada peça (muda com o tamanho da tela) ----------
  function posicionar() {
    if (CELULAR.matches) {
      if (auth && auth.parentNode !== appTopo) appTopo.appendChild(auth);
      if (busca && busca.parentNode !== doca) doca.insertBefore(busca, fecharBusca);
      raiz.classList.remove("v2-recolhida");   // no celular não existe "recolhida"
    } else {
      if (auth && auth.parentNode !== cantoConta) cantoConta.appendChild(auth);
      colocarDestaques();
      if (busca && busca.parentNode !== caixaBusca) caixaBusca.appendChild(busca);
      fecharFolhas(false);
      fecharDoca(false);
    }
    atualizarBotaoRecolher();
  }

  // ---------- computador: recolher ----------
  function recolhida() { return raiz.classList.contains("v2-recolhida"); }
  function atualizarBotaoRecolher() {
    var r = recolhida();
    recolher.setAttribute("aria-expanded", String(!r));
    recolher.setAttribute("aria-label", r ? "Abrir menu" : "Recolher menu");
    recolher.title = r ? "Abrir menu" : "Recolher menu";
  }
  function avisarMudanca() {
    // as barras presas e a grade medem a largura: avisa como se a janela tivesse mudado
    setTimeout(function () { window.dispatchEvent(new Event("resize")); }, 220);
  }
  recolher.addEventListener("click", function () {
    raiz.classList.toggle("v2-recolhida");
    atualizarBotaoRecolher();
    avisarMudanca();
  });
  lupa.addEventListener("click", function () {
    raiz.classList.remove("v2-recolhida");
    atualizarBotaoRecolher();
    avisarMudanca();
    if (busca) setTimeout(function () { busca.focus(); }, 60);
  });

  // ---------- celular: folhas ----------
  var focoAntes = null;
  function abrirFolha(f, botao) {
    fecharDoca(false);
    fecharFolhas(false);
    focoAntes = botao;
    f.el.classList.add("aberta");
    raiz.classList.add("v2-folha-aberta");
    botao.setAttribute("aria-expanded", "true");
    var primeiro = f.corpo.querySelector("a,button");
    if (primeiro) setTimeout(function () { primeiro.focus({ preventScroll: true }); }, 60);
  }
  function fecharFolhas(devolverFoco) {
    [folhaConta].forEach(function (f) { f.el.classList.remove("aberta"); });
    raiz.classList.remove("v2-folha-aberta");
    abaConta.setAttribute("aria-expanded", "false");
    if (devolverFoco && focoAntes) focoAntes.focus({ preventScroll: true });
  }
  veu.addEventListener("click", function () {
    // com o sino aberto, o próprio catálogo fecha a lista (clique fora); o foco volta para a aba Notificações
    if (raiz.classList.contains("v2-sino-aberto")) { setTimeout(function () { abaNotif.focus({ preventScroll: true }); }, 0); return; }
    if (!gaveta.hidden) fecharSacola(true); else fecharFolhas(true);
  });

  // Conta: o que a pessoa vê depende de ter entrado ou não.
  function membro() { return !!(auth && auth.querySelector("#contaBtn")); }
  function montarConta() {
    var c = folhaConta.corpo;
    c.textContent = "";
    var lista = criar("div", "v2-lista");
    function item(href, icone, rotulo, novo) {
      var a = linkComIcone("", href, icone, rotulo);
      if (novo) a.appendChild(seloNovo());
      a.addEventListener("click", function () { fecharFolhas(false); });
      lista.appendChild(a);
    }
    if (!membro()) {
      folhaConta.titulo.textContent = "Entrar";
      var entrar = criar("a", "v2-entrar");
      entrar.href = "/api/login-discord?volta=v2";
      entrar.textContent = "Entrar com Discord";
      c.appendChild(entrar);
      item("#editor", "editor", "Editor de Visuais");
      c.appendChild(lista);
      return;
    }
    folhaConta.titulo.textContent = "Sua conta";
    var quem = criar("div", "v2-conta-quem");
    var foto = auth.querySelector("img.conta-cabeca");
    if (foto && foto.src) { var img = criar("img"); img.alt = ""; img.src = foto.src; quem.appendChild(img); }
    var n = criar("b");
    var nomeEl = auth.querySelector(".conta-nome");
    n.textContent = nomeEl ? nomeEl.textContent : "";
    quem.appendChild(n);
    c.appendChild(quem);
    item("#perfil", "perfil", "Meu perfil");
    item("#visuais", "visuais", "Meus visuais");
    item("#favoritos", "favoritos", "Favoritos");
    item("#cubos", "cubos", "Meus Cubos (fidelidade)", true);
    item("#recompensas", "recompensas", "Caixas Misteriosas", true);
    item("#editor", "editor", "Editor de Visuais");
    if (auth.querySelector('#contaMenu a[href="#admin"]')) item("#admin", "admin", "Admin");
    var sair = criar("button", "v2-sair", svg(ICONE.sair));
    sair.type = "button";
    var ts = criar("span");
    ts.textContent = "Sair da conta";
    sair.appendChild(ts);
    sair.addEventListener("click", function () {
      fecharFolhas(false);
      var s = document.getElementById("sairBtn");
      if (s) s.click();
    });
    lista.appendChild(sair);
    c.appendChild(lista);
  }
  abaConta.addEventListener("click", function () {
    if (folhaConta.el.classList.contains("aberta")) { fecharFolhas(true); return; }
    montarConta();
    abrirFolha(folhaConta, abaConta);
  });

  // ---------- celular: busca ----------
  // Quem abriu a busca (o item "Buscar" do botão fixo) recebe o foco de volta ao fechar.
  var origemBusca = null;
  function abrirDoca(origem) {
    fecharFolhas(false);
    origemBusca = origem || null;
    raiz.classList.add("v2-buscando");
    if (busca) busca.focus();
  }
  function fecharDoca(devolverFoco) {
    if (!raiz.classList.contains("v2-buscando")) return;
    raiz.classList.remove("v2-buscando");
    if (busca) busca.blur();
    var volta = origemBusca && document.contains(origemBusca) ? origemBusca : document.querySelector(".botao-abas");
    if (devolverFoco && volta) volta.focus({ preventScroll: true });
  }
  fecharBusca.addEventListener("click", function () { fecharDoca(true); });

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (!gaveta.hidden) fecharSacola(true);
    else if (raiz.classList.contains("v2-folha-aberta")) fecharFolhas(true);
    else if (raiz.classList.contains("v2-buscando")) fecharDoca(true);
  });

  // "Entrar com Discord" volta para a v2 depois do login.
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href="/api/login-discord"]');
    if (a) a.setAttribute("href", "/api/login-discord?volta=v2");
  }, true);

  // ---------- página atual em destaque (lateral e barra de baixo) ----------
  // ---------- Início × Catálogo (duas telas na rota "" do catálogo) ----------
  function rotaAtual() { return location.hash.replace(/^#\/?/, "").split("/")[0]; }
  function parametros() { return new URLSearchParams(location.search); }
  function modoCatalogo() {
    if (rotaAtual() !== "") return false;
    var e = v2Catalogo.ler();
    return parametros().has("catalogo") || !!(e && e.termo.trim());
  }
  var ultimoModo = null, catAberto = null;   // catAberto: null = automático (aberto no catálogo)
  function atualizarGrupoCat() {
    var aberto = catAberto !== null ? catAberto : modoCatalogo();
    listaCat.hidden = !aberto;
    alternarCat.setAttribute("aria-expanded", String(aberto));
    alternarCat.setAttribute("aria-label", aberto ? "Ocultar categorias" : "Mostrar categorias");
    alternarCat.title = alternarCat.getAttribute("aria-label");
    var e = v2Catalogo.ler(), noCat = modoCatalogo();
    if (catMenu) catMenu.querySelectorAll("button[data-cat]").forEach(function (b) {
      if (noCat && e && b.dataset.cat === e.aba) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
  }
  alternarCat.addEventListener("click", function () {
    catAberto = listaCat.hidden;   // estava oculto: abre (e vice-versa); vale até mudar de tela
    atualizarGrupoCat();
  });
  function aplicarModo() {
    var rota = rotaAtual(), cat = modoCatalogo();
    raiz.classList.toggle("v2-modo-catalogo", cat);
    raiz.classList.toggle("v2-modo-inicio", rota === "" && !cat);
    var modo = rota === "" ? (cat ? "catalogo" : "inicio") : rota;
    if (modo !== ultimoModo) { ultimoModo = modo; catAberto = null; }
    atualizarGrupoCat();
    marcarAtual();
    colocarDestaques();
  }
  function marcarAtual() {
    var rota = rotaAtual(), cat = modoCatalogo(), inicio = rota === "" && !cat;
    function destacar(el, sim) { if (sim) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current"); }
    nav.querySelectorAll("a.v2-link").forEach(function (a) {
      if (a === linkInicio) destacar(a, inicio);
      else if (a === linkCat) destacar(a, cat);
      else destacar(a, rota !== "" && a.getAttribute("href") === "#" + rota);
    });
    destacar(abaInicio, inicio);
    destacar(abaCat, cat);
    destacar(abaSacola, rota === "sacola");
    destacar(abaConta, ROTAS_CONTA.indexOf(rota) >= 0);
    if (rota) fecharDoca(false);   // abriu um item ou outra tela: a busca sai da frente
  }
  // Filtros no endereço: /v2/?catalogo&cat=furni&ordem=preco&q=trono (o "voltar" do navegador e links
  // compartilhados reabrem a mesma lista). Só valores conhecidos entram; a busca é cortada em 80 letras.
  function gravarFiltros() {
    if (rotaAtual() !== "") return;
    var e = v2Catalogo.ler();
    if (!e) return;
    var p = parametros();
    if (!p.has("catalogo") && !e.termo.trim()) return;
    p.set("catalogo", "");
    p.set("cat", e.aba);
    p.set("ordem", e.ordem);
    if (e.termo.trim()) p.set("q", e.termo.trim().slice(0, 80)); else p.delete("q");
    var url = location.pathname + "?" + p.toString().replace(/(^|&)catalogo=(?=&|$)/, "$1catalogo");
    if (url !== location.pathname + location.search) history.replaceState(history.state, "", url + location.hash);
  }
  function lerFiltros() {
    var p = parametros(), e = v2Catalogo.ler();
    if (!p.has("catalogo") || !e) return false;
    var mud = {}, c = p.get("cat"), o = p.get("ordem"), q = (p.get("q") || "").slice(0, 80);
    if (c && v2Catalogo.abas().indexOf(c) >= 0 && c !== e.aba) mud.aba = c;
    else if (!c && e.aba !== "todos") mud.aba = "todos";   // catálogo sem categoria = a coleção inteira
    if (o && v2Catalogo.ordens().indexOf(o) >= 0 && o !== e.ordem) mud.ordem = o;
    if (q !== e.termo) { mud.termo = q; if (busca) busca.value = q; }
    if (!Object.keys(mud).length) return false;
    return v2Catalogo.por(mud);
  }
  function aoTopo() { setTimeout(function () { window.scrollTo(0, 0); }, 0); }   // depois da rolagem que o catálogo agenda
  function irCatalogo(cat, ordemNova) {
    fecharFolhas(false);
    var mud = {};
    mud.aba = cat && v2Catalogo.abas().indexOf(cat) >= 0 ? cat : "todos";   // "Catálogo" sem categoria abre tudo
    if (ordemNova && v2Catalogo.ordens().indexOf(ordemNova) >= 0) mud.ordem = ordemNova;
    v2Catalogo.por(mud);
    if (rotaAtual() !== "" || !parametros().has("catalogo")) history.pushState(null, "", URL_INICIO + "?catalogo");
    v2Catalogo.desenhar();
    aplicarModo();
    gravarFiltros();
    aoTopo();
  }
  function irInicio() {
    fecharFolhas(false);
    fecharDoca(false);
    var e = v2Catalogo.ler();
    if (e && e.termo) { v2Catalogo.por({ termo: "" }); if (busca) busca.value = ""; }
    if (location.search || location.hash) history.pushState(null, "", URL_INICIO);
    v2Catalogo.desenhar();
    aplicarModo();
    aoTopo();
  }
  // cliques que levam ao início ou ao catálogo (com Ctrl/⌘ ou botão do meio, o navegador abre outra aba)
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var promo = e.target.closest && e.target.closest("[data-v2-convite]");
    if (promo && v2Catalogo.visitante()) { e.preventDefault(); e.stopPropagation(); v2Catalogo.convite(promo.dataset.v2Convite); return; }
    var sac = e.target.closest && e.target.closest('.v2-lateral a.v2-link[href="#sacola"],.v2-aba[data-aba="sacola"],#authArea a.botao-sacola');
    if (sac) { e.preventDefault(); e.stopPropagation(); abrirSacola(sac); return; }
    // anota o clique em "+"/"Adicionar à sacola": quando a sacola mudar, aparece o aviso curto
    var fav = e.target.closest && e.target.closest(".coracao[data-fav]");
    if (fav && v2Catalogo.podeFavoritar()) { e.preventDefault(); e.stopPropagation(); favoritar(fav); return; }
    var add = e.target.closest && e.target.closest("[data-sacola-card],.cta[data-sacola]");
    if (add) { var sl = add.dataset.sacolaCard || add.dataset.sacola; pendenteSacola = { slug: sl, t: Date.now(), tinha: v2Catalogo.naSacola(sl) }; }
    // plaquinha do quarto que leva a uma categoria: o catálogo faz o personagem falar e troca a categoria
    // (550 ms); logo depois a v2 abre a tela do catálogo, já na categoria escolhida
    var placa = e.target.closest && e.target.closest(".heroi-arte [data-sala]");
    if (placa) { if (v2Catalogo.abas().indexOf(placa.dataset.sala) >= 0) setTimeout(function () { irCatalogo(); }, 620); return; }
    var alvo = e.target.closest && e.target.closest(".v2-ir-inicio,.v2-ir-catalogo,.v2-lateral .marca,.v2-nome,.v2-aba[data-aba='inicio'],.v2-aba[data-aba='catalogo'],[data-ver-aba],[data-ir-todos],#catMenu button[data-cat],.v2-explorar-ir");
    if (!alvo) return;
    e.preventDefault();
    e.stopPropagation();   // o catálogo não trata este clique (ele rolaria a página até a lista)
    if (alvo.matches("#catMenu button[data-cat]")) irCatalogo(alvo.dataset.cat);
    else if (alvo.hasAttribute("data-ver-aba")) irCatalogo(alvo.dataset.verAba, "recentes");
    else if (alvo.matches(".v2-ir-catalogo,.v2-aba[data-aba='catalogo'],[data-ir-todos],.v2-explorar-ir")) irCatalogo();
    else irInicio();
  }, true);
  // buscar de qualquer tela leva ao catálogo (com uma entrada no histórico, para o "voltar" funcionar)
  document.addEventListener("input", function (e) {
    if (e.target !== busca || parametros().has("catalogo")) return;
    v2Catalogo.por({ aba: "todos" });   // buscar a partir do início procura na coleção inteira
    history.pushState(null, "", URL_INICIO + "?catalogo");
  }, true);
  window.addEventListener("popstate", function () {
    if (!gaveta.hidden && !(history.state && history.state.v2gaveta)) fecharSacola(true, true);
    // voltou para o início: a busca que estava aberta no catálogo não vale mais
    var e = v2Catalogo.ler();
    if (!parametros().has("catalogo") && rotaAtual() === "" && e && e.termo) {
      v2Catalogo.por({ termo: "" });
      if (busca) busca.value = "";
      v2Catalogo.desenhar();
    }
    if (lerFiltros()) v2Catalogo.desenhar();
    aplicarModo();
  });
  window.addEventListener("hashchange", aplicarModo);

  // ---------- acompanha a área da conta (o catálogo redesenha ela) ----------
  // ---------- Notificações: aba da barra de baixo + interruptor dos alertas na tela ----------
  // Os alertas (preço de favorito, venda no mercado, Cubos ganhos) aparecem no canto da tela; com o interruptor
  // desligado eles só entram na lista do sino. A escolha fica neste navegador (preferência de tela).
  var CHAVE_ALERTAS = "nftse_v2_alertas";
  function alertasLigados() { try { return localStorage.getItem(CHAVE_ALERTAS) !== "0"; } catch (e) { return true; } }
  if (typeof window.mostrarAviso === "function") {
    var avisoOriginal = window.mostrarAviso;
    window.mostrarAviso = function () { if (alertasLigados()) return avisoOriginal.apply(this, arguments); };
  }
  function colocarInterruptor(painel) {
    if (!painel || painel.querySelector(".v2-alertas")) return;
    var caixa = criar("div", "v2-alertas");
    var b = criar("button", "v2-alertas-botao");
    b.type = "button";
    b.setAttribute("role", "switch");
    var txt = criar("span", "v2-alertas-txt");
    var t1 = criar("b");
    t1.textContent = "Alertas na tela";
    var t2 = criar("small");
    t2.textContent = "Desligados, os avisos ficam só aqui no sino.";
    txt.appendChild(t1);
    txt.appendChild(t2);
    b.appendChild(txt);
    b.appendChild(criar("span", "v2-interruptor"));
    b.setAttribute("aria-checked", alertasLigados() ? "true" : "false");
    b.addEventListener("click", function (e) {
      e.stopPropagation();
      var ligar = b.getAttribute("aria-checked") !== "true";
      try { localStorage.setItem(CHAVE_ALERTAS, ligar ? "1" : "0"); } catch (er) {}
      b.setAttribute("aria-checked", ligar ? "true" : "false");
      if (!ligar) { var pilha = document.getElementById("avisosPilha"); if (pilha) pilha.replaceChildren(); }
    });
    caixa.appendChild(b);
    var topo = painel.querySelector(".sino-topo");   // logo abaixo do título, antes da lista
    if (topo) topo.after(caixa); else painel.insertBefore(caixa, painel.firstChild);
  }
  var painelVisto = null, obsPainel = null;
  function acompanharSino() {
    var painel = document.getElementById("sinoPainel"), btn = document.getElementById("sinoBtn");
    var q = document.getElementById("sinoQtd");
    var n = q && !q.hidden ? q.textContent.trim() : "";
    if (contadorNotif.textContent !== n) contadorNotif.textContent = n;
    contadorNotif.hidden = !n;
    abaNotif.setAttribute("aria-label", n ? "Notificações, " + n + " não lidas" : "Notificações");
    abaNotif.setAttribute("aria-expanded", btn && btn.getAttribute("aria-expanded") === "true" ? "true" : "false");
    // celular: com a lista aberta, o fundo escurece (o mesmo véu das folhas) para a lista não se confundir com a página
    raiz.classList.toggle("v2-sino-aberto", !!(painel && !painel.hidden && CELULAR.matches));
    if (painel && painel !== painelVisto) {
      painelVisto = painel;
      if (obsPainel) obsPainel.disconnect();
      // o catálogo redesenha a lista a cada abertura: o interruptor volta logo depois, e a aba acompanha o abrir/fechar
      obsPainel = new MutationObserver(function () { colocarInterruptor(painel); acompanharSino(); obsPainel.takeRecords(); });
      obsPainel.observe(painel, { childList: true, attributes: true, attributeFilter: ["hidden"] });
      colocarInterruptor(painel);
    }
  }
  abaNotif.addEventListener("click", function (e) {
    e.stopPropagation();   // o clique não pode chegar ao "clique fora" do catálogo, que fecharia o sino na hora
    if (v2Catalogo.visitante()) { v2Catalogo.convite("padrao"); return; }
    fecharFolhas(false);
    fecharDoca(false);
    var btn = document.getElementById("sinoBtn");
    if (btn) btn.click();
    acompanharSino();
  });

  function acompanharConta() {
    acompanharSino();
    if (typeof sacolaMudou === "function") sacolaMudou();
    raiz.classList.toggle("v2-membro", membro());
    var q = auth && auth.querySelector(".botao-sacola .sacola-qtd");
    var n = q ? q.textContent.trim() : "";
    contador.textContent = n;
    contador.hidden = !n;
    abaSacola.setAttribute("aria-label", n ? "Sacola, " + n + (n === "1" ? " item" : " itens") : "Sacola");
    var ico = abaConta.querySelector(".v2-aba-ico");
    var txt = abaConta.querySelector(".v2-aba-txt");
    var foto = auth && auth.querySelector("img.conta-cabeca");
    var atual = ico.querySelector("img.v2-avatar");
    if (foto && foto.src) {
      if (!atual) { ico.textContent = ""; atual = criar("img", "v2-avatar"); atual.alt = ""; ico.appendChild(atual); }
      if (atual.src !== foto.src) atual.src = foto.src;
      txt.textContent = "Conta";
    } else {
      var icone = membro() ? "perfil" : "entrar";
      if (atual || ico.dataset.icone !== icone) { ico.innerHTML = svg(ICONE[icone]); ico.dataset.icone = icone; }
      txt.textContent = membro() ? "Conta" : "Entrar";
    }
  }
  if (auth) new MutationObserver(acompanharConta).observe(auth, { childList: true, subtree: true, characterData: true });

  // ---------- quarto da página inicial: item e plaquinha reagem juntos ----------
  // O par é quem tem o mesmo destino (data-sala). Mouse ou foco de teclado em um dos dois marca os dois.
  // Estável: trocar de um par para outro é na hora; apagar (mouse saiu para o chão ou para fora) espera 180 ms,
  // então passar pela fresta entre dois itens não pisca.
  var PAR = ".heroi-arte .sala :is(.sala-mobi.ativo,.sala-placa)[data-sala]", parAtual = null, timerApagar = 0;
  function focarSala(el) {
    var destino = el ? el.dataset.sala : null;
    if (destino === parAtual && (!el || el.classList.contains("v2-par"))) return;   // o catálogo redesenha o quarto: remarca
    parAtual = destino;
    document.querySelectorAll(".heroi-arte .v2-par").forEach(function (x) { x.classList.remove("v2-par"); });
    document.querySelectorAll(".heroi-arte .sala.v2-foco").forEach(function (x) { x.classList.remove("v2-foco"); });
    if (!el) return;
    var sala = el.closest(".sala");
    sala.classList.add("v2-foco");
    sala.querySelectorAll('[data-sala="' + CSS.escape(destino) + '"]').forEach(function (x) {
      if (x.id !== "salaBalao") x.classList.add("v2-par");
    });
  }
  function alvoSala(e) { return e.target.closest ? e.target.closest(PAR) : null; }
  document.addEventListener("pointerover", function (e) {
    if (e.pointerType === "touch") return;
    var el = alvoSala(e);
    clearTimeout(timerApagar);
    if (el) focarSala(el);
    else if (parAtual) timerApagar = setTimeout(function () { focarSala(null); }, 180);
  });
  document.addEventListener("focusin", function (e) { focarSala(alvoSala(e)); });
  document.addEventListener("focusout", function () { focarSala(null); });

  // ---------- depoimentos: texto inteiro com limite de altura, "Ler mais" e setas ----------
  // O catálogo corta o depoimento por número de letras; aqui o balão recebe o texto inteiro (como texto, nunca
  // HTML), o CSS limita a 4 linhas e só quem passou do limite ganha "Ler mais" (abre a janela do catálogo).
  // As setas "clicam" na bolinha vizinha, então o passar sozinho e a pausa continuam os do catálogo.
  function listaDepoimentos() {
    try { return (DEPOIMENTOS || []).filter(function (d) { return d && d.nick && d.texto; }); } catch (e) { return []; }
  }
  function medirDepoimentos(secao) {
    secao.querySelectorAll(".depo-card .depo-txt").forEach(function (txt) {
      var balao = txt.closest(".depo-balao"), ler = balao.querySelector(".v2-depo-ler");
      var passou = txt.scrollHeight > txt.clientHeight + 1;
      if (passou && !ler) {
        ler = criar("button", "v2-depo-ler");
        ler.type = "button";
        ler.textContent = "Ler mais";
        ler.addEventListener("click", function () {
          if (typeof abrirDepoimento === "function") abrirDepoimento(Number(balao.dataset.depoAbrir));
        });
        balao.appendChild(ler);
      } else if (!passou && ler) ler.remove();
    });
  }
  function arrumarDepoimentos() {
    var secao = document.querySelector("#app .depoimentos");
    if (!secao || secao.dataset.v2) return;
    secao.dataset.v2 = "1";
    var lista = listaDepoimentos();
    secao.querySelectorAll(".depo-balao[data-depo-abrir]").forEach(function (balao) {
      var d = lista[Number(balao.dataset.depoAbrir)], txt = balao.querySelector(".depo-txt");
      if (!d || !txt) return;
      txt.textContent = d.texto;
      balao.classList.remove("cortado");
      balao.onclick = null;
    });
    medirDepoimentos(secao);
    var pontos = secao.querySelector(".depo-pontos");
    if (pontos) {
      var seta = function (dir, rotulo, caminho) {
        var b = criar("button", "v2-depo-seta", svg(caminho));
        b.type = "button";
        b.setAttribute("aria-label", rotulo);
        b.addEventListener("click", function () {
          var bolinhas = [].slice.call(pontos.querySelectorAll("[data-depo-ponto]"));
          var atual = bolinhas.findIndex(function (p) { return p.hasAttribute("aria-current"); });
          var alvo = bolinhas[(Math.max(atual, 0) + dir + bolinhas.length) % bolinhas.length];
          if (alvo) alvo.click();
        });
        return b;
      };
      pontos.insertBefore(seta(-1, "Depoimento anterior", '<path d="M15 6l-6 6 6 6"/>'), pontos.firstChild);
      pontos.appendChild(seta(1, "Próximo depoimento", '<path d="M9 6l6 6-6 6"/>'));
    }
    // Celular: arrastar é o jeito natural. Balões de 85% (o próximo aparece na borda), sem setas nem bolinhas,
    // um "2 de 5" discreto e sem troca automática (ler e ver o texto mudar no meio irrita).
    var trilho = secao.querySelector(".depo-trilho"), cartoes = trilho ? trilho.querySelectorAll(".depo-card") : [];
    if (trilho && cartoes.length > 1) {
      var pos = criar("p", "v2-depo-pos");
      pos.setAttribute("aria-hidden", "true");   // é só um indicador visual; cada depoimento já se lê sozinho
      secao.appendChild(pos);
      var marcarPos = function () {
        if (!CELULAR.matches) return;
        var passo = cartoes[1].offsetLeft - cartoes[0].offsetLeft || trilho.clientWidth;
        var i = Math.max(0, Math.min(cartoes.length - 1, Math.round(trilho.scrollLeft / passo)));
        var txt = (i + 1) + " de " + cartoes.length;
        if (pos.textContent !== txt) pos.textContent = txt;
      };
      trilho.addEventListener("scroll", function () { requestAnimationFrame(marcarPos); }, { passive: true });
      marcarPos();
      // o catálogo para a troca automática com o mouse em cima; no celular não há mouse: para de vez
      if (CELULAR.matches && typeof secao.onmouseenter === "function") secao.onmouseenter();
    }
    // Celular: boneco no tamanho médio do Habbo (64px, nítido no tamanho real), sobrando mais largura para o texto
    if (CELULAR.matches) {
      secao.querySelectorAll(".depo-boneco img").forEach(function (img) {
        var src = img.getAttribute("src") || "", novo = src.replace(/([?&])size=l(&|$)/, "$1size=m$2");
        if (novo !== src) img.setAttribute("src", novo);
      });
    }
  }
  // Botões "< Voltar ao catálogo": troca o "<" de texto por uma seta desenhada.
  // Na v2 a revisão da sacola é a gaveta; a página #sacola é a finalização de compra
  function arrumarFinalizacao() {
    if (location.hash !== "#sacola") return;
    var h = document.querySelector("#app h1.cub-h1:not([data-v2])");
    if (!h) return;
    h.dataset.v2 = "1";
    h.textContent = "Finalizar compra";
    document.title = "Finalizar compra · NFT-SE";
  }
  // ---------- C18. Favoritar: coração desenhado, nome acessível com o item e a contagem, "pulinho" ao marcar ----------
  // O clique muda o próprio botão na hora (sem redesenhar a página: nada pisca nem muda de altura);
  // o servidor confirma depois e, se der erro, o botão volta como estava.
  function pintarCoracao(b, marcado, n, pular) {
    b.setAttribute("aria-pressed", marcado ? "true" : "false");
    b.title = marcado ? "Tirar dos favoritos" : "Favoritar";
    var num = b.querySelector(".coracao-num");
    if (num) num.textContent = String(n);
    var card = b.closest(".card"), nomeEl = card && card.querySelector(".card-pt"), nome = nomeEl ? nomeEl.textContent.trim() : "";
    b.setAttribute("aria-label", "Favoritar" + (nome ? " " + nome : "") + ", " + n + (n === 1 ? " curtida" : " curtidas"));
    b.classList.remove("v2-fav-pop");
    if (pular) { void b.offsetWidth; b.classList.add("v2-fav-pop"); }
  }
  function favoritar(b) {
    if (b.dataset.v2Ocupado) return;
    var slug = b.dataset.fav, antes = b.getAttribute("aria-pressed") === "true";
    var num = b.querySelector(".coracao-num"), nAntes = num ? parseInt(num.textContent, 10) || 0 : 0;
    var todos = function () { return [].filter.call(document.querySelectorAll(".coracao[data-fav]"), function (x) { return x.dataset.fav === slug; }); };
    todos().forEach(function (x) { pintarCoracao(x, !antes, Math.max(0, nAntes + (antes ? -1 : 1)), x === b && !antes); });
    b.dataset.v2Ocupado = "1";
    v2Catalogo.favoritar(slug).then(function (r) {
      delete b.dataset.v2Ocupado;
      if (!r || r.erro) {
        todos().forEach(function (x) { pintarCoracao(x, antes, nAntes, false); });
        avisar(r && r.erro ? r.erro : "Não consegui favoritar agora.", false);
        return;
      }
      todos().forEach(function (x) { pintarCoracao(x, r.favoritado, r.contagem, false); });
      if (rotaAtual() === "favoritos" && !r.favoritado) v2Catalogo.desenhar();   // na lista de favoritos, o item sai
    });
  }
  function arrumarFavoritos() {
    document.querySelectorAll("#app .coracao[data-fav]:not([data-v2])").forEach(function (b) {
      b.dataset.v2 = "1";
      var icone = b.querySelector(".coracao-icone");
      if (icone) icone.innerHTML = svg(ICONE.favoritos);
      var num = b.querySelector(".coracao-num"), n = num ? parseInt(num.textContent, 10) || 0 : 0;
      var card = b.closest(".card"), nomeEl = card && card.querySelector(".card-pt");
      // no card, o coração vai para o canto de cima da imagem (o título fica com a linha inteira)
      var palco = card && card.querySelector(".palco");
      if (palco && b.parentNode !== palco) palco.appendChild(b);
      var nome = nomeEl ? nomeEl.textContent.trim() : "";
      b.setAttribute("aria-label", "Favoritar" + (nome ? " " + nome : "") + ", " + n + (n === 1 ? " curtida" : " curtidas"));
      b.title = b.getAttribute("aria-pressed") === "true" ? "Tirar dos favoritos" : "Favoritar";
    });
  }
  function arrumarVoltar() {
    arrumarFinalizacao();
    arrumarFavoritos();
    document.querySelectorAll("#app .voltar:not([data-v2])").forEach(function (b) {
      b.dataset.v2 = "1";
      // "Voltar ao catálogo" volta para onde a pessoa estava (início ou catálogo): o rótulo fica só "Voltar"
      var texto = b.textContent.replace(/^\s*[<‹←]\s*/, "").replace(/\s+ao catálogo$/i, "").trim();
      b.textContent = texto;
      b.insertAdjacentHTML("afterbegin", svg('<path d="M15 6l-6 6 6 6"/>'));
    });
  }
  // ---------- C12. Seleção acessível (no lugar do <select> nativo) ----------
  // Padrão "combobox só de seleção" do WAI-ARIA: o foco fica no botão; as setas andam pelas opções
  // (aria-activedescendant), Enter/Espaço escolhe, Esc fecha, Home/End vão às pontas e letras pulam
  // para a opção que começa com elas. No celular a lista abre como folha de baixo.
  // O <select> original continua na página, escondido: a escolha vai para ele e dispara o "change"
  // que o catálogo já escuta.
  var selecaoAberta = null, selecaoFoco = false, selecaoSeq = 0;
  function selecaoAcessivel(select, rotulo) {
    if (select.dataset.v2) return;
    select.dataset.v2 = "1";
    var id = "v2Selecao" + (++selecaoSeq);
    var caixa = criar("div", "v2-selecao");
    var botao = criar("button", "v2-selecao-botao");
    botao.type = "button";
    botao.setAttribute("role", "combobox");
    botao.setAttribute("aria-haspopup", "listbox");
    botao.setAttribute("aria-expanded", "false");
    botao.setAttribute("aria-controls", id + "Lista");
    if (rotulo && rotulo.id) botao.setAttribute("aria-labelledby", rotulo.id);
    var valor = criar("span", "v2-selecao-valor");
    botao.appendChild(valor);
    botao.insertAdjacentHTML("beforeend", svg('<path d="M6 9l6 6 6-6"/>'));
    var painel = criar("div", "v2-selecao-painel");
    painel.hidden = true;
    var titulo = criar("p", "v2-selecao-titulo");
    titulo.textContent = rotulo ? rotulo.textContent : "";
    titulo.setAttribute("aria-hidden", "true");
    var lista = criar("ul", "v2-selecao-lista");
    lista.id = id + "Lista";
    lista.setAttribute("role", "listbox");
    lista.tabIndex = -1;
    if (rotulo && rotulo.id) lista.setAttribute("aria-labelledby", rotulo.id);
    var opcoes = [].slice.call(select.options).map(function (o, i) {
      var li = criar("li", "", svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'));
      li.id = id + "Op" + i;
      li.setAttribute("role", "option");
      var t = criar("span");
      t.textContent = o.textContent;
      li.insertBefore(t, li.firstChild);
      li.addEventListener("click", function () { escolher(i); });
      li.addEventListener("pointermove", function () { marcar(i); });
      lista.appendChild(li);
      return li;
    });
    painel.appendChild(titulo);
    painel.appendChild(lista);
    caixa.appendChild(botao);
    caixa.appendChild(painel);
    select.hidden = true;
    select.tabIndex = -1;
    select.setAttribute("aria-hidden", "true");
    select.parentNode.insertBefore(caixa, select.nextSibling);

    var ativo = 0, digitado = "", timerDigitado = 0;
    function atualizar() {
      var i = select.selectedIndex;
      valor.textContent = i >= 0 ? select.options[i].textContent : "";
      opcoes.forEach(function (li, k) { li.setAttribute("aria-selected", String(k === i)); });
    }
    function marcar(i) {
      ativo = Math.max(0, Math.min(opcoes.length - 1, i));
      opcoes.forEach(function (li, k) { li.classList.toggle("ativo", k === ativo); });
      botao.setAttribute("aria-activedescendant", opcoes[ativo].id);
      if (opcoes[ativo].scrollIntoView) opcoes[ativo].scrollIntoView({ block: "nearest" });
    }
    function abrir() {
      if (selecaoAberta && selecaoAberta.fechar !== fechar) selecaoAberta.fechar();
      painel.hidden = false;
      botao.setAttribute("aria-expanded", "true");
      marcar(Math.max(0, select.selectedIndex));
      selecaoAberta = { caixa: caixa, fechar: fechar };
      raiz.classList.toggle("v2-selecao-folha", CELULAR.matches);
    }
    function fechar() {
      painel.hidden = true;
      botao.setAttribute("aria-expanded", "false");
      botao.removeAttribute("aria-activedescendant");
      raiz.classList.remove("v2-selecao-folha");
      if (selecaoAberta && selecaoAberta.caixa === caixa) selecaoAberta = null;
    }
    function escolher(i) {
      fechar();
      botao.focus({ preventScroll: true });
      if (i === select.selectedIndex) return;
      select.selectedIndex = i;
      atualizar();
      selecaoFoco = true;   // o catálogo redesenha a tela: o foco volta para o botão novo
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    botao.addEventListener("click", function () { if (painel.hidden) abrir(); else fechar(); });
    botao.addEventListener("keydown", function (e) {
      var aberto = !painel.hidden, k = e.key;
      if (!aberto) {
        if (k === "ArrowDown" || k === "ArrowUp" || k === "Enter" || k === " ") { e.preventDefault(); abrir(); }
        return;
      }
      if (k === "ArrowDown") { e.preventDefault(); marcar(ativo + 1); }
      else if (k === "ArrowUp") { e.preventDefault(); marcar(ativo - 1); }
      else if (k === "Home" || k === "PageUp") { e.preventDefault(); marcar(0); }
      else if (k === "End" || k === "PageDown") { e.preventDefault(); marcar(opcoes.length - 1); }
      else if (k === "Enter" || k === " ") { e.preventDefault(); escolher(ativo); }
      else if (k === "Escape") { e.preventDefault(); e.stopPropagation(); fechar(); }
      else if (k === "Tab") fechar();
      else if (k.length === 1 && /\S/.test(k)) {
        // letras: pula para a opção que começa com o que foi digitado
        clearTimeout(timerDigitado);
        digitado += k.toLowerCase();
        timerDigitado = setTimeout(function () { digitado = ""; }, 600);
        var achou = opcoes.findIndex(function (li) { return li.textContent.trim().toLowerCase().indexOf(digitado) === 0; });
        if (achou >= 0) marcar(achou);
      }
    });
    atualizar();
  }
  // um ouvinte só para a página inteira (o painel é recriado a cada redesenho)
  document.addEventListener("pointerdown", function (e) {
    if (selecaoAberta && !selecaoAberta.caixa.contains(e.target)) selecaoAberta.fechar();
  });
  window.addEventListener("resize", function () { if (selecaoAberta) selecaoAberta.fechar(); });

  // ---------- C15. Gaveta da sacola ----------
  // A sacola abre ao lado (computador) ou de baixo para cima (celular), sem sair da página: dá para revisar
  // e voltar a explorar do mesmo lugar. Pagar continua na página #sacola ("Finalizar compra").
  // Mostra só o preço de referência (o mesmo dos cards); o valor cobrado é calculado no servidor.
  var gaveta = criar("section", "v2-gaveta");
  gaveta.id = "v2Gaveta";
  gaveta.hidden = true;
  gaveta.setAttribute("role", "dialog");
  gaveta.setAttribute("aria-modal", "true");
  gaveta.setAttribute("aria-labelledby", "v2GavetaTitulo");
  var gavetaCab = criar("div", "v2-gaveta-cab");
  var gavetaTitulo = criar("h2");
  gavetaTitulo.id = "v2GavetaTitulo";
  gavetaTitulo.tabIndex = -1;
  gavetaTitulo.textContent = "Sua sacola";
  var gavetaFechar = botaoIcone("v2-fechar-gaveta", "fechar", "Fechar sacola");
  gavetaFechar.addEventListener("click", function () { fecharSacola(true); });
  gavetaCab.appendChild(gavetaTitulo);
  gavetaCab.appendChild(gavetaFechar);
  var gavetaCorpo = criar("div", "v2-gaveta-corpo");
  var gavetaPe = criar("div", "v2-gaveta-pe");
  gaveta.appendChild(gavetaCab);
  gaveta.appendChild(gavetaCorpo);
  gaveta.appendChild(gavetaPe);
  document.body.appendChild(gaveta);
  var focoAntesGaveta = null, pendenteSacola = null;
  var urlSegura = function (u) { return typeof u === "string" && (/^https:\/\//.test(u) || /^\/(?!\/)/.test(u)); };

  function abrirSacola(origem) {
    fecharFolhas(false);
    fecharDoca(false);
    esconderAviso();
    focoAntesGaveta = origem || document.activeElement;
    montarGaveta();
    gaveta.hidden = false;
    raiz.classList.add("v2-gaveta-aberta");
    abaSacola.setAttribute("aria-expanded", "true");
    if (!(history.state && history.state.v2gaveta)) history.pushState({ v2gaveta: 1 }, "", location.href);   // "voltar" fecha
    setTimeout(function () { gavetaTitulo.focus({ preventScroll: true }); }, 30);
  }
  // fecha; peloHistorico = o "voltar" já tirou a entrada da gaveta (ou ela vai ser substituída por outra tela)
  function fecharSacola(devolverFoco, peloHistorico) {
    if (gaveta.hidden) return;
    gaveta.hidden = true;
    raiz.classList.remove("v2-gaveta-aberta");
    abaSacola.setAttribute("aria-expanded", "false");
    if (!peloHistorico && history.state && history.state.v2gaveta) history.back();
    if (devolverFoco && focoAntesGaveta && document.contains(focoAntesGaveta)) focoAntesGaveta.focus({ preventScroll: true });
  }
  // sair da gaveta para outra tela: troca a entrada da gaveta no histórico em vez de voltar (sem corrida com a navegação)
  function sairDaGaveta() {
    if (history.state && history.state.v2gaveta) history.replaceState(null, "", location.href);
    fecharSacola(false, true);
  }

  function montarGaveta() {
    gavetaCorpo.textContent = "";
    gavetaPe.textContent = "";
    if (v2Catalogo.visitante()) {
      var pv = criar("p", "v2-gaveta-vazio");
      pv.textContent = "Entre com o Discord para montar sua sacola e ver os preços.";
      var entrar = criar("a", "cta");
      entrar.href = "/api/login-discord?volta=v2";
      entrar.textContent = "Entrar com Discord";
      gavetaCorpo.appendChild(pv);
      gavetaCorpo.appendChild(entrar);
      return;
    }
    var itens = v2Catalogo.sacola();
    gavetaTitulo.textContent = itens.length ? "Sua sacola (" + itens.length + ")" : "Sua sacola";
    if (!itens.length) {
      var pe0 = criar("p", "v2-gaveta-vazio");
      pe0.textContent = "Sua sacola está vazia. Use o + nos cards ou “Adicionar à sacola” na página do item.";
      var explorar = criar("button", "cta v2-gaveta-explorar");
      explorar.type = "button";
      explorar.textContent = "Explorar o catálogo";
      explorar.addEventListener("click", function () { sairDaGaveta(); irCatalogo(); });
      gavetaCorpo.appendChild(pe0);
      gavetaCorpo.appendChild(explorar);
      return;
    }
    var lista = criar("ul", "v2-gaveta-lista");
    var total = 0, consultar = 0, unidades = 0;
    itens.forEach(function (it, i) {
      var li = criar("li");
      var arte = v2Catalogo.arte(it);
      var moldura = criar("span", "v2-gaveta-arte");
      if (urlSegura(arte)) { var img = criar("img"); img.alt = ""; img.loading = "lazy"; img.src = arte; moldura.appendChild(img); }
      li.appendChild(moldura);
      var info = criar("div", "v2-gaveta-info");
      var nome = criar("a", "v2-gaveta-nome");
      nome.textContent = it.pt;
      if (/^[a-z0-9-]{1,80}$/.test(it.slug)) nome.href = "#item/" + it.slug;
      nome.addEventListener("click", function () { sairDaGaveta(); });
      info.appendChild(nome);
      var tipo = v2Catalogo.tipo(it);
      if (tipo) { var s = criar("small"); s.textContent = tipo; info.appendChild(s); }
      var p = v2Catalogo.preco(it), pr = criar("span", "v2-gaveta-preco");
      if (p) { pr.textContent = p.texto + (p.qtd > 1 ? " · " + p.qtd + " unidades" : ""); total += p.valor; unidades += p.qtd; }
      else { pr.textContent = "Preço a consultar"; consultar++; unidades++; }
      info.appendChild(pr);
      li.appendChild(info);
      var tirar = criar("button", "v2-gaveta-tirar");
      tirar.type = "button";
      tirar.innerHTML = svg(ICONE.lixeira);
      tirar.setAttribute("aria-label", "Tirar " + it.pt + " da sacola");
      tirar.title = "Tirar da sacola";
      tirar.addEventListener("click", function () {
        tirar.disabled = true;
        v2Catalogo.tirar(it.slug).then(function () {
          if (gaveta.hidden) return;
          montarGaveta();
          anunciar(it.pt + " saiu da sacola.");
          // o foco vai para o "Tirar" do item que ficou no lugar (ou para "Explorar o catálogo")
          var botoes = gavetaCorpo.querySelectorAll(".v2-gaveta-tirar");
          var alvo = botoes[Math.min(i, botoes.length - 1)] || gavetaCorpo.querySelector(".v2-gaveta-explorar") || gavetaTitulo;
          alvo.focus({ preventScroll: true });
        });
      });
      li.appendChild(tirar);
      lista.appendChild(li);
    });
    gavetaCorpo.appendChild(lista);

    var resumo = criar("div", "v2-gaveta-resumo");
    var q = criar("span");
    q.textContent = unidades + (unidades === 1 ? " item" : " itens");
    var tot = criar("b");
    tot.textContent = v2Catalogo.dinheiro(total);
    resumo.appendChild(q);
    resumo.appendChild(tot);
    gavetaPe.appendChild(resumo);
    var nota = criar("p", "v2-gaveta-nota");
    nota.textContent = (consultar ? "+ " + consultar + (consultar === 1 ? " item" : " itens") + " com preço a consultar. " : "") +
      "Valor estimado no Pix; o total final aparece no pagamento.";
    gavetaPe.appendChild(nota);
    // Duas formas de comprar: online (Pix ou cartão, na página de finalização) em destaque, ou pelo Discord (ticket)
    var online = v2Catalogo.pagamentoOnline() && total > 0;
    if (online) {
      var pagar = criar("button", "cta v2-gaveta-pagar");
      pagar.type = "button";
      pagar.innerHTML = svg(ICONE.cadeado);
      var pagarTxt = criar("span", "v2-pagar-txt");
      var pagarRot = criar("span");
      pagarRot.textContent = "Pagar online";
      var pagarDica = criar("small");
      pagarDica.textContent = "Pix ou cartão · mais rápido";
      pagarTxt.appendChild(pagarRot);
      pagarTxt.appendChild(pagarDica);
      pagar.appendChild(pagarTxt);
      pagar.addEventListener("click", function () { v2Catalogo.marcarTudo(); sairDaGaveta(); location.hash = "sacola"; });
      gavetaPe.appendChild(pagar);
      // segurança já na sacola: quem paga online sabe por onde passa o pagamento
      var seguro = criar("p", "v2-gaveta-seguro", svg(ICONE.escudo));
      var st = criar("span");
      st.textContent = "Compra 100% segura via Mercado Pago";
      seguro.appendChild(st);
      gavetaPe.appendChild(seguro);
    }
    var discord = criar("button", (online ? "botao-sec" : "cta") + " v2-gaveta-discord");
    discord.type = "button";
    // logo do Discord (só para identificar o canal de atendimento)
    discord.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.44.87-.6 1.25a18.27 18.27 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.74 19.74 0 0 0-4.88 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.05 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .09-.03c.46-.63.87-1.3 1.22-1.99a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1-.01.13 12.3 12.3 0 0 1-1.87.89.08.08 0 0 0-.04.11c.36.7.77 1.36 1.22 1.99a.08.08 0 0 0 .09.03 19.84 19.84 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42s.96-2.42 2.16-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.15-1.09-2.15-2.42s.95-2.42 2.15-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42z"/></svg>';
    var dt = criar("span");
    dt.textContent = v2Catalogo.pagamentoOnline() ? "Comprar pelo Discord" : "Perguntar o preço pelo Discord";
    discord.appendChild(dt);
    discord.addEventListener("click", function () { comprarPeloDiscord(discord); });
    gavetaPe.appendChild(discord);
    var continuar = criar("button", "v2-gaveta-continuar");
    continuar.type = "button";
    continuar.textContent = "Continuar explorando";
    continuar.addEventListener("click", function () { fecharSacola(true); });
    gavetaPe.appendChild(continuar);
  }

  // Abre o ticket com os itens da sacola e mostra o resultado na própria gaveta
  function comprarPeloDiscord(botao) {
    var alvoTexto = botao.querySelector("span") || botao, rotulo = alvoTexto.textContent;
    botao.disabled = true;
    alvoTexto.textContent = "Enviando...";
    var linkSeguro = function (u) { return typeof u === "string" && /^https:\/\//.test(u) ? u : ""; };
    var falhou = function (msg) {
      botao.disabled = false;
      alvoTexto.textContent = rotulo;
      anunciar(msg);
      var p = gavetaPe.querySelector(".v2-gaveta-erro") || criar("p", "v2-gaveta-erro");
      p.textContent = msg;
      gavetaPe.insertBefore(p, botao);
    };
    v2Catalogo.comprarDiscord().then(function (res) {
      if (!res.ok) return falhou((res.dados && typeof res.dados.erro === "string" && res.dados.erro.slice(0, 200)) || "Não consegui enviar agora. Tente de novo em instantes.");
      var bot = res.dados.modo === "bot", link = linkSeguro(res.dados.link);
      var copia = bot || !navigator.clipboard ? Promise.resolve(false)
        : navigator.clipboard.writeText(res.texto).then(function () { return true; }, function () { return false; });
      return copia.then(function (copiou) {
        gavetaPe.textContent = "";
        var ok = criar("div", "v2-gaveta-ok");
        ok.tabIndex = -1;
        var b = criar("b");
        b.textContent = bot ? "Pronto! Seu ticket foi aberto no Discord." : "Enviamos a sua lista para o atendimento da NFT-SE!";
        var p = criar("p");
        p.textContent = bot ? "A equipe vai te responder por lá." :
          "Agora é só abrir um ticket no Discord" + (copiou ? " e colar a lista (ela já está copiada)." : " e colar a lista abaixo.");
        ok.appendChild(b);
        ok.appendChild(p);
        if (!bot && !copiou) {
          var area = criar("textarea", "v2-gaveta-lista-texto");
          area.readOnly = true;
          area.rows = 5;
          area.value = res.texto;
          area.setAttribute("aria-label", "Lista de itens para colar no ticket");
          ok.appendChild(area);
        }
        gavetaPe.appendChild(ok);
        if (link) {
          var ir = criar("a", "cta");
          ir.href = link;
          ir.target = "_blank";
          ir.rel = "noopener";
          ir.textContent = bot ? "Ir para o ticket" : "Abrir o canal de tickets";
          gavetaPe.appendChild(ir);
        }
        var voltar = criar("button", "v2-gaveta-continuar");
        voltar.type = "button";
        voltar.textContent = "Continuar explorando";
        voltar.addEventListener("click", function () { fecharSacola(true); });
        gavetaPe.appendChild(voltar);
        ok.focus({ preventScroll: true });
        anunciar(b.textContent + " " + p.textContent);
      });
    }).catch(function () { falhou("Não consegui enviar agora. Tente de novo em instantes."); });
  }

  // Aviso curto ao adicionar ou tirar pelo "+" (a gaveta não abre sozinha: quem escolhe vários itens segue em frente)
  var aviso = criar("div", "v2-aviso");
  aviso.setAttribute("role", "status");
  aviso.hidden = true;
  var avisoTexto = criar("span");
  var avisoVer = criar("button", "v2-aviso-ver");
  avisoVer.type = "button";
  avisoVer.textContent = "Ver sacola";
  avisoVer.addEventListener("click", function () { abrirSacola(avisoVer); });
  aviso.appendChild(avisoTexto);
  aviso.appendChild(avisoVer);
  document.body.appendChild(aviso);
  var timerAviso = 0;
  function esconderAviso() { clearTimeout(timerAviso); aviso.hidden = true; }
  function avisar(texto, comBotao) {
    avisoTexto.textContent = texto;
    avisoVer.hidden = !comBotao;
    aviso.hidden = false;
    clearTimeout(timerAviso);
    timerAviso = setTimeout(esconderAviso, 4500);
  }
  // com o mouse ou o foco no aviso, ele espera
  aviso.addEventListener("pointerenter", function () { clearTimeout(timerAviso); });
  aviso.addEventListener("pointerleave", function () { timerAviso = setTimeout(esconderAviso, 2500); });
  aviso.addEventListener("focusin", function () { clearTimeout(timerAviso); });
  aviso.addEventListener("focusout", function () { timerAviso = setTimeout(esconderAviso, 2500); });
  // anúncio só para leitor de tela (dentro da gaveta)
  var anunciador = criar("div", "v2-so-leitor");
  anunciador.setAttribute("role", "status");
  gaveta.appendChild(anunciador);
  function anunciar(texto) { anunciador.textContent = ""; setTimeout(function () { anunciador.textContent = texto; }, 50); }
  // chamado quando a área da conta muda (o catálogo atualiza o número da sacola)
  function sacolaMudou() {
    if (pendenteSacola && Date.now() - pendenteSacola.t < 8000) {
      var agora = v2Catalogo.naSacola(pendenteSacola.slug);
      if (agora !== pendenteSacola.tinha) {
        var it = v2Catalogo.item(pendenteSacola.slug), nomeIt = it ? it.pt : "Item";
        var n = v2Catalogo.sacola().length;
        avisar(agora ? nomeIt + " adicionado à sacola (" + n + (n === 1 ? " item)" : " itens)") : nomeIt + " saiu da sacola", agora);
        if (agora) { contador.classList.remove("v2-pulsa"); void contador.offsetWidth; contador.classList.add("v2-pulsa"); }
        pendenteSacola = null;
      }
    }
    if (!gaveta.hidden && !gaveta.contains(document.activeElement)) montarGaveta();
  }

  // Foco preso dentro da janela aberta (gaveta ou folha da conta): Tab e Shift+Tab dão a volta lá dentro.
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Tab") return;
    var caixa = !gaveta.hidden ? gaveta : (raiz.classList.contains("v2-folha-aberta") ? folhaConta.el : null);
    if (!caixa) return;
    var focaveis = [].slice.call(caixa.querySelectorAll('a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])'))
      .filter(function (x) { return x.getClientRects().length > 0; });
    if (!focaveis.length) return;
    var primeiro = focaveis[0], ultimo = focaveis[focaveis.length - 1], ativo = document.activeElement;
    if (!caixa.contains(ativo)) { e.preventDefault(); primeiro.focus(); }
    else if (e.shiftKey && (ativo === primeiro || ativo === gavetaTitulo)) { e.preventDefault(); ultimo.focus(); }
    else if (!e.shiftKey && ativo === ultimo) { e.preventDefault(); primeiro.focus(); }
  });

  // ---------- "Toda a coleção": um painel só com busca, ordem, categorias e contagem ----------
  // O catálogo redesenha a tela inteira a cada mudança; aqui os mesmos elementos dele (abas, select de
  // ordem, contador, legenda) são reagrupados no painel, então os cliques continuam os do catálogo.
  // A busca do painel escreve no #busca de sempre (a mesma busca do menu), com uma pausa curta entre as
  // teclas; depois do redesenho, o foco e o cursor voltam para o campo novo.
  var buscaPainel = { foco: false, pos: 0, timer: 0, rolar: false };
  function campoBuscaPainel() {
    var rotulo = criar("label", "v2-filtros-busca", svg('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'));
    var campo = criar("input");
    campo.type = "search";
    campo.id = "v2BuscaColecao";
    campo.placeholder = "Buscar por nome, tag ou coleção";
    campo.setAttribute("aria-label", "Buscar na coleção");
    campo.autocomplete = "off";
    campo.value = busca ? busca.value : "";
    rotulo.appendChild(campo);
    var limpar = criar("button", "v2-filtros-limpar", svg('<path d="M7 7l10 10M17 7L7 17"/>'));
    limpar.type = "button";
    limpar.setAttribute("aria-label", "Limpar busca");
    limpar.hidden = !campo.value;
    rotulo.appendChild(limpar);
    var enviar = function (texto) {
      if (!busca || busca.value === texto) return;
      busca.value = texto;
      buscaPainel.rolar = true;
      busca.dispatchEvent(new Event("input", { bubbles: true }));
    };
    campo.addEventListener("focus", function () {
      if (CELULAR.matches) { campo.blur(); abrirDoca(); return; }   // no celular a busca é a da barra de baixo
      buscaPainel.foco = true;
    });
    campo.addEventListener("blur", function () { buscaPainel.foco = false; });
    campo.addEventListener("input", function () {
      limpar.hidden = !campo.value;
      buscaPainel.pos = campo.selectionStart;
      clearTimeout(buscaPainel.timer);
      buscaPainel.timer = setTimeout(function () { buscaPainel.foco = document.activeElement === campo; enviar(campo.value); }, 250);
    });
    campo.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { clearTimeout(buscaPainel.timer); buscaPainel.foco = true; buscaPainel.pos = campo.selectionStart; enviar(campo.value); }
    });
    limpar.addEventListener("click", function () { campo.value = ""; buscaPainel.foco = true; buscaPainel.pos = 0; enviar(""); });
    return rotulo;
  }
  // No início (vitrine), a coleção não aparece: no lugar, um convite para o catálogo.
  // ---------- C16. Destaques: carrossel curto no topo do início ----------
  // Uma novidade por vez, trocando sozinha a cada 6 s. Pausa com o mouse ou o foco em cima e tem botão de pausar
  // (WCAG 2.2.2); com "reduzir movimento" começa pausado. Só o slide visível recebe foco (os outros ficam inert).
  var DESTAQUES = [
    { titulo: "Ganhe Cubos em toda compra", texto: "Programa de fidelidade: junte Cubos, suba de nível e troque por prêmios.",
      acao: "Ver os Cubos", href: "#cubos", convite: "cubinhos", arte: "/cubinhos/pilha-320.webp" },
    { titulo: "Caixas Misteriosas", texto: "Abra uma caixa com seus Cubos, escolha uma das 3 cartas e leve Cubos ou itens NFT.",
      acao: "Ver as caixas", href: "#recompensas", convite: "recompensas", icone: "recompensas", tema: "ouro" }
  ];
  var destaques = null, destaqueAtual = 0, destaqueParado = false;
  var destaquePausado = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function montarDestaques() {
    var sec = criar("section", "v2-destaques");
    sec.setAttribute("aria-roledescription", "carrossel");
    sec.setAttribute("aria-label", "Destaques da NFT-SE");
    var janela = criar("div", "v2-destaques-janela");
    var trilho = criar("div", "v2-destaques-trilho");
    trilho.setAttribute("aria-live", "off");
    var ctrl = criar("div", "v2-destaques-ctrl");
    var pontos = [];
    DESTAQUES.forEach(function (d, i) {
      var s = criar("div", "v2-destaque");
      s.setAttribute("role", "group");
      s.setAttribute("aria-roledescription", "slide");
      if (d.tema) s.dataset.tema = d.tema;
      s.setAttribute("aria-label", (i + 1) + " de " + DESTAQUES.length + ": " + d.titulo);
      var arte = criar("span", "v2-destaque-arte");
      if (d.arte) { var img = criar("img"); img.alt = ""; img.loading = "lazy"; img.src = d.arte; arte.appendChild(img); }
      else arte.innerHTML = svg(ICONE[d.icone]);
      var txt = criar("div", "v2-destaque-txt");
      var linha = criar("span", "v2-destaque-titulo");
      var b = criar("b");
      b.textContent = d.titulo;
      linha.appendChild(b);
      linha.appendChild(seloNovo());
      var p = criar("p");
      p.textContent = d.texto;
      txt.appendChild(linha);
      txt.appendChild(p);
      var a = criar("a", "cta");
      a.href = d.href;
      a.dataset.v2Convite = d.convite;
      // no celular a faixa inteira é o link: o texto da ação fica para o leitor de tela e aparece só a setinha
      var acao = criar("span", "v2-destaque-acao");
      acao.textContent = d.acao;
      a.appendChild(acao);
      a.insertAdjacentHTML("beforeend", svg('<path d="M9.5 6l6 6-6 6"/>'));
      s.appendChild(arte);
      s.appendChild(txt);
      s.appendChild(a);
      trilho.appendChild(s);
      var ponto = criar("button", "v2-destaques-ponto");
      ponto.type = "button";
      ponto.setAttribute("aria-label", "Destaque " + (i + 1) + ": " + d.titulo);
      // escolher um destaque para a troca automática (a pessoa assumiu o controle)
      ponto.addEventListener("click", function () { destaquePausado = true; mostrarDestaque(i); });
      pontos.push(ponto);
      ctrl.appendChild(ponto);
    });
    janela.appendChild(trilho);
    sec.appendChild(janela);
    sec.appendChild(ctrl);
    // celular: bolinhas só de posição (enfeite, fora da ordem de leitura); quem troca é o dedo, arrastando
    var bolinhas = criar("span", "v2-destaques-bolinhas");
    bolinhas.setAttribute("aria-hidden", "true");
    DESTAQUES.forEach(function () { bolinhas.appendChild(criar("i")); });
    sec.appendChild(bolinhas);
    var marcarBolinha = function () {
      if (!CELULAR.matches) return;
      var cartoes = trilho.children, passo = cartoes.length > 1 ? cartoes[1].offsetLeft - cartoes[0].offsetLeft : 1;
      var i = Math.max(0, Math.min(cartoes.length - 1, Math.round(trilho.scrollLeft / (passo || 1))));
      destaqueAtual = i;
      [].forEach.call(bolinhas.children, function (b, j) { b.classList.toggle("v2-atual", j === i); });
    };
    trilho.addEventListener("scroll", function () { requestAnimationFrame(marcarBolinha); }, { passive: true });
    var parar = function () { destaqueParado = true; }, seguir = function () { destaqueParado = sec.matches(":hover") || sec.contains(document.activeElement); };
    sec.addEventListener("pointerenter", parar);
    sec.addEventListener("pointerleave", function () { setTimeout(seguir, 0); });
    sec.addEventListener("focusin", parar);
    sec.addEventListener("focusout", function () { setTimeout(seguir, 0); });
    // celular: arrastar com o dedo passa para o próximo/anterior (e para a troca automática)
    // (tocar já para a troca automática: quem está lendo não perde o texto)
    var toqueX = null;
    janela.addEventListener("touchstart", function (e) { toqueX = e.touches[0].clientX; destaquePausado = true; }, { passive: true });
    janela.addEventListener("touchend", function (e) {
      if (toqueX === null || CELULAR.matches) { toqueX = null; return; }   // no celular o próprio trilho rola
      var dx = e.changedTouches[0].clientX - toqueX;
      toqueX = null;
      if (Math.abs(dx) < 40) return;
      destaquePausado = true;
      mostrarDestaque(destaqueAtual + (dx < 0 ? 1 : -1));
    }, { passive: true });
    sec.v2 = { trilho: trilho, pontos: pontos, marcarBolinha: marcarBolinha };
    return sec;
  }
  function mostrarDestaque(i) {
    if (!destaques) return;
    var n = DESTAQUES.length;
    destaqueAtual = (i + n) % n;
    // computador: troca vertical (o próximo sobe), mais suave numa faixa baixa; celular: o trilho rola para o lado
    var trilho = destaques.v2.trilho, cel = CELULAR.matches;
    trilho.style.transform = cel ? "" : "translateY(-" + (destaqueAtual * 100 / n) + "%)";
    if (cel) {
      // só rola se o cartão pedido não for o que já está na tela (o catálogo redesenha a página o tempo todo e
      // isso não pode puxar o trilho de volta no meio de um arrasto)
      var alvo = trilho.children[destaqueAtual], primeiro = trilho.firstElementChild;
      var passo = trilho.children.length > 1 ? trilho.children[1].offsetLeft - primeiro.offsetLeft : 0;
      var naTela = passo ? Math.round(trilho.scrollLeft / passo) : 0;
      if (alvo && naTela !== destaqueAtual && trilho.scrollWidth > trilho.clientWidth) {
        var suave = !matchMedia("(prefers-reduced-motion: reduce)").matches;
        trilho.scrollTo({ left: alvo.offsetLeft - trilho.firstElementChild.offsetLeft, behavior: suave ? "smooth" : "auto" });
      }
      destaques.v2.marcarBolinha();
    }
    [].forEach.call(trilho.children, function (s, j) {
      var escondido = !cel && j !== destaqueAtual;   // no celular todos ficam acessíveis (dá para arrastar até eles)
      s.inert = escondido;
      s.setAttribute("aria-hidden", escondido ? "true" : "false");
    });
    destaques.v2.pontos.forEach(function (p, j) {
      if (j === destaqueAtual) p.setAttribute("aria-current", "true"); else p.removeAttribute("aria-current");
    });
  }
  setInterval(function () {
    if (destaques && !destaquePausado && !destaqueParado && !document.hidden && document.contains(destaques)) mostrarDestaque(destaqueAtual + 1);
  }, 6000);

  // Destaques: na barra de cima (computador) ou no topo do início (celular); só aparecem no início
  function colocarDestaques() {
    var inicio = document.querySelector("#app > .inicio");
    var mostrar = !!inicio && raiz.classList.contains("v2-modo-inicio");
    raiz.classList.toggle("v2-com-destaques", mostrar);
    if (!mostrar) { if (destaques) destaques.hidden = true; return; }
    if (!destaques) destaques = montarDestaques();
    destaques.hidden = false;
    if (CELULAR.matches) { if (inicio.firstChild !== destaques) inicio.insertBefore(destaques, inicio.firstChild); }
    else if (destaques.parentNode !== slotTopo) slotTopo.appendChild(destaques);
    mostrarDestaque(destaqueAtual);
  }

  // O 4º lugar da fileira é um card "ver mais" (mesmo tamanho dos cards, lê como continuação da lista); só o botão leva ao catálogo
  function cardVerMais(artes, total) {
    var a = criar("div", "v2-vitrine-mais");
    var pilha = criar("span", "v2-vitrine-pilha");
    pilha.setAttribute("aria-hidden", "true");
    artes.forEach(function (u) {
      if (!urlSegura(u)) return;
      var m = criar("span");
      var img = criar("img");
      img.alt = "";
      img.loading = "lazy";
      img.src = u;
      m.appendChild(img);
      pilha.appendChild(m);
    });
    var qtd = criar("b");
    qtd.textContent = total > 3 ? "+" + (total - 3).toLocaleString("pt-BR") + " itens" : "Mais itens";
    var sub = criar("span", "v2-vitrine-mais-sub");
    sub.textContent = "Mobis, visuais, balões de fala, emblemas, efeitos e pets.";
    var ir = criar("a", "cta v2-explorar-ir");   // só o botão é clicável
    ir.href = URL_INICIO + "?catalogo";
    ir.textContent = "Ver o catálogo completo";
    ir.insertAdjacentHTML("beforeend", svg('<path d="M5 12h13M13 6l6 6-6 6"/>'));
    a.appendChild(pilha);
    a.appendChild(qtd);
    a.appendChild(sub);
    a.appendChild(ir);
    return a;
  }

  // "Toda a coleção": 3 itens de amostra + o card "ver mais" que leva ao catálogo completo
  function arrumarInicio() {
    var app = document.getElementById("app"), inicio = app && app.querySelector(":scope > .inicio");
    if (!inicio) return;
    var bloco = app.querySelector(":scope > .v2-explorar");
    if (!bloco) {
      bloco = criar("section", "v2-explorar");
      bloco.setAttribute("aria-labelledby", "v2ExplorarTitulo");
      var cab = criar("div", "v2-explorar-cab");
      var txt = criar("div");
      var h = criar("h2");
      h.id = "v2ExplorarTitulo";
      h.textContent = "Toda a coleção";
      var p = criar("p", "v2-explorar-sub");
      txt.appendChild(h);
      txt.appendChild(p);
      cab.appendChild(txt);
      bloco.appendChild(cab);
      bloco.appendChild(criar("div", "v2-vitrine-grade"));
      inicio.parentNode.insertBefore(bloco, inicio.nextSibling);
    }
    var n = v2Catalogo.total(), sub = bloco.querySelector(".v2-explorar-sub");
    // só escreve se mudou: escrever sempre dispararia o observador do #app de novo (laço sem fim)
    var textoSub = (n ? n.toLocaleString("pt-BR") + " itens" : "Todos os itens") + " para buscar, filtrar por categoria e ordenar por preço ou novidade.";
    if (sub.textContent !== textoSub) sub.textContent = textoSub;
    var grade = bloco.querySelector(".v2-vitrine-grade");
    if (!grade.children.length) {
      var v = v2Catalogo.vitrine(3);   // HTML dos cards do próprio catálogo (cardsHTML, que já escapa os dados)
      if (v) {
        // os cards ficam num trilho próprio (no celular vira carrossel de arrastar); o "ver mais" fica fora dele
        var trilhoV = criar("div", "v2-vitrine-trilho");
        trilhoV.innerHTML = v.html;
        grade.appendChild(trilhoV);
        grade.appendChild(cardVerMais(v.artes, n));
        v2Catalogo.ligarCards();
      }
    }
  }
  function arrumarColecao() {
    var app = document.getElementById("app");
    if (!app || app.querySelector(".v2-filtros")) return;
    var barra = app.querySelector(".barra-abas"), info = app.querySelector(".linha-info-grade");
    if (!barra || !info) return;
    if (!app.querySelector("#todos")) {
      // buscando: o catálogo tira o título; a página continua com um
      var titulo = criar("div", "titulo-todos");
      var h = criar("h2");
      h.textContent = "Resultados da busca";
      titulo.appendChild(h);
      barra.parentNode.insertBefore(titulo, barra);
    }
    var painel = criar("section", "v2-filtros");
    painel.setAttribute("aria-label", "Buscar e filtrar a coleção");
    barra.parentNode.insertBefore(painel, barra);
    var linha = criar("div", "v2-filtros-linha");
    linha.appendChild(campoBuscaPainel());
    var rotuloOrdem = info.querySelector(".ordenar"), selOrdem = rotuloOrdem && rotuloOrdem.querySelector("select");
    if (selOrdem) {
      // "Ordenar por" vira um rótulo curto e o <select> vira a seleção acessível do design system (C12)
      var ordenar = criar("div", "ordenar");
      var r = criar("span", "v2-filtros-rotulo");
      r.id = "v2RotuloOrdem";
      r.textContent = "Ordenar";
      ordenar.appendChild(r);
      ordenar.appendChild(selOrdem);
      rotuloOrdem.remove();
      linha.appendChild(ordenar);
      selecaoAcessivel(selOrdem, r);
    }
    painel.appendChild(linha);
    painel.appendChild(barra);
    var rodape = criar("div", "v2-filtros-rodape");
    var contador = info.querySelector(".contador-itens");
    if (contador) rodape.appendChild(contador);
    var estado = v2Catalogo.ler();
    if (estado && (estado.aba !== "todos" || estado.termo.trim())) {
      // filtro ativo (categoria ou busca): um clique volta para a coleção inteira
      var limparTudo = criar("button", "v2-limpar-filtros", svg(ICONE.fechar));
      limparTudo.type = "button";
      var tl = criar("span");
      tl.textContent = "Limpar filtros";
      limparTudo.appendChild(tl);
      limparTudo.addEventListener("click", function () {
        v2Catalogo.por({ aba: "todos", termo: "" });
        if (busca) busca.value = "";
        buscaPainel.foco = true;
        buscaPainel.pos = 0;
        v2Catalogo.desenhar();
        gravarFiltros();
      });
      if (contador) contador.after(limparTudo); else rodape.appendChild(limparTudo);
    }
    var legenda = app.querySelector("#todos .legenda-cores");
    if (legenda) rodape.appendChild(legenda);
    painel.appendChild(rodape);
    info.remove();   // sobra só a dica "Clique no item…": o card já mostra que é clicável
    if (selecaoFoco) {
      selecaoFoco = false;
      var botaoOrdem = painel.querySelector(".v2-selecao-botao");
      if (botaoOrdem) botaoOrdem.focus({ preventScroll: true });
    }
    if (buscaPainel.foco) {
      var novo = painel.querySelector("#v2BuscaColecao");
      novo.focus({ preventScroll: true });
      try { novo.setSelectionRange(buscaPainel.pos, buscaPainel.pos); } catch (e) {}
    }
    if (buscaPainel.rolar) {
      // a busca tira (ou devolve) as seções do início: o painel continua à vista
      buscaPainel.rolar = false;
      var topo = painel.getBoundingClientRect().top;
      if (topo < 0 || topo > innerHeight * .6) window.scrollTo(0, Math.max(0, scrollY + topo - 16));
    }
  }

  // Efeito da aba de temporada (Natal): o catálogo mede a posição do botão logo depois de redesenhar a tela,
  // antes de a v2 montar o painel (que muda o botão de lugar). Aqui o painel é montado antes da medida,
  // e o efeito sai centralizado no botão onde ele de fato está.
  if (typeof window.explosaoTema === "function") {
    var explosaoOriginal = window.explosaoTema;
    window.explosaoTema = function (botao) {
      arrumarColecao();
      var atual = document.querySelector("#app .v2-filtros .aba-tema") || botao;
      return explosaoOriginal(atual);
    };
  }
  // Botão fixo do catálogo (aparece depois de rolar): o menu dele ganha "Buscar" em primeiro lugar e um
  // "Voltar ao topo" com ícone de seta. O catálogo monta o menu a cada clique; a v2 completa logo depois.
  var botaoAbas = document.querySelector(".botao-abas"), menuAbas = document.querySelector(".menu-abas");
  if (botaoAbas && menuAbas) {
    botaoAbas.addEventListener("click", function () {
      if (menuAbas.hidden || menuAbas.querySelector(".v2-menu-buscar")) return;
      var buscar = criar("button", "v2-menu-buscar", svg(ICONE.busca));
      buscar.type = "button";
      buscar.setAttribute("role", "menuitem");
      var tb = criar("span");
      tb.textContent = "Buscar";
      buscar.appendChild(tb);
      menuAbas.insertBefore(buscar, menuAbas.firstChild);
      var topoBtn = menuAbas.querySelector("[data-ir-topo]");
      if (topoBtn) {
        topoBtn.textContent = "";
        topoBtn.insertAdjacentHTML("afterbegin", svg('<path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/>'));
        var tt = criar("span");
        tt.textContent = "Voltar ao topo";
        topoBtn.appendChild(tt);
      }
    });
    menuAbas.addEventListener("click", function (e) {
      if (!e.target.closest(".v2-menu-buscar")) return;
      if (CELULAR.matches) { abrirDoca(botaoAbas); return; }
      var campo = document.getElementById("v2BuscaColecao");
      if (campo) {
        var painel = campo.closest(".v2-filtros");
        window.scrollTo(0, Math.max(0, window.scrollY + painel.getBoundingClientRect().top - 16));
        campo.focus({ preventScroll: true });
      }
    });
  }

  var appEl = document.getElementById("app");
  // Arruma a tela depois de cada render() do catálogo. As mudanças que nós mesmos fazemos aqui são descartadas
  // (takeRecords), senão o observador se chamaria de novo para sempre e travaria a página.
  if (appEl) {
    var obsApp = new MutationObserver(function () {
      arrumarDepoimentos(); arrumarVoltar(); arrumarColecao(); arrumarInicio(); aplicarModo(); gravarFiltros();
      obsApp.takeRecords();
    });
    obsApp.observe(appEl, { childList: true, subtree: true });
  }
  var timerDepo = 0;
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { var s = document.querySelector("#app .depoimentos"); if (s) medirDepoimentos(s); });   // a fonte muda a altura do texto
  window.addEventListener("resize", function () {
    clearTimeout(timerDepo);
    timerDepo = setTimeout(function () { var s = document.querySelector("#app .depoimentos"); if (s) medirDepoimentos(s); }, 200);
  });

  // ---------- começo ----------
  topo.hidden = true;
  posicionar();
  if (lerFiltros() && document.querySelector("#app .barra-abas")) v2Catalogo.desenhar();
  aplicarModo();
  acompanharConta();
  arrumarDepoimentos();
  arrumarVoltar();
  arrumarColecao();
  arrumarInicio();
  gravarFiltros();
  avisarMudanca();
  CELULAR.addEventListener("change", function () { posicionar(); avisarMudanca(); });
})();
