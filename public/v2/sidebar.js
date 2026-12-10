/* NFT-SE v2 — estrutura do app (só em /v2/; a página de entrada põe este arquivo no fim do catálogo).
   Computador: menu lateral (abre aberto; recolhe para ícones).
   Celular: barra de cima simples e barra de baixo fixa com Início, Categorias, Buscar, Sacola e Conta.
   Nada é copiado do catálogo: os elementos do topo (marca, busca, categorias, área da conta) MUDAM
   de lugar. Assim os cliques e o renderAuthArea() do catálogo continuam funcionando sem mudança.
   Nada é gravado no navegador.
   Segurança: innerHTML só recebe textos fixos deste arquivo. Nome e foto da pessoa são lidos do
   que o catálogo já mostrou e entram por textContent / propriedade src. */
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
    recolher: '<path d="M15 5.5 8.5 12l6.5 6.5"/>',
    fechar: '<path d="M6 6l12 12M18 6 6 18"/>'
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
    { href: "#", rotulo: "Catálogo", icone: "inicio" },
    { href: "#editor", rotulo: "Editor de Visuais", icone: "editor" },
    { href: "#sacola", rotulo: "Sacola", icone: "sacola", soMembro: true },
    { href: "#favoritos", rotulo: "Favoritos", icone: "favoritos", soMembro: true },
    { href: "#visuais", rotulo: "Meus visuais", icone: "visuais", soMembro: true },
    { href: "#recompensas", rotulo: "Recompensas", icone: "recompensas", soMembro: true }
  ].forEach(function (l) {
    var a = linkComIcone("v2-link" + (l.soMembro ? " v2-so-membro" : ""), l.href, l.icone, l.rotulo);
    a.title = l.rotulo;
    nav.appendChild(a);
  });
  rolagem.appendChild(nav);

  // Categorias: o mesmo menu do topo (o clique já vem ligado pelo catálogo), sempre aberto.
  var menuCat = interno.querySelector(".menu-cat");
  var catMenu = document.getElementById("catMenu");
  if (menuCat) {
    var tituloCat = criar("div", "v2-titulo");
    tituloCat.textContent = "Categorias";
    rolagem.appendChild(tituloCat);
    rolagem.appendChild(menuCat);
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
  document.body.insertBefore(lateral, document.body.firstChild);

  // ======================= Celular: jeito de app =======================
  // barra de cima: marca + (sininho e Cubos da área da conta)
  var appTopo = criar("div", "v2-app-topo");
  var nome = criar("a", "v2-nome");
  nome.href = "#";
  nome.textContent = "NFT-SE";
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
  var abaInicio = aba("inicio", "inicio", "Início", "#");
  var abaCat = aba("categorias", "categorias", "Categorias");
  var abaBusca = aba("busca", "busca", "Buscar");
  var abaSacola = aba("sacola", "sacola", "Sacola", "#sacola");
  var abaConta = aba("conta", "perfil", "Conta");
  var contador = criar("span", "v2-contador");
  contador.hidden = true;
  abaSacola.querySelector(".v2-aba-ico").appendChild(contador);
  abaCat.setAttribute("aria-expanded", "false");
  abaBusca.setAttribute("aria-expanded", "false");
  abaConta.setAttribute("aria-expanded", "false");
  document.body.appendChild(barra);

  // busca encaixada acima da barra de baixo
  var doca = criar("div", "v2-busca-doca");
  doca.id = "v2BuscaDoca";
  var fecharBusca = botaoIcone("v2-fechar-busca", "fechar", "Fechar busca");
  doca.appendChild(fecharBusca);
  document.body.appendChild(doca);
  abaBusca.setAttribute("aria-controls", "v2BuscaDoca");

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
  var folhaCat = folha("v2FolhaCat", "Categorias");
  var folhaConta = folha("v2FolhaConta", "Sua conta");
  abaCat.setAttribute("aria-controls", "v2FolhaCat");
  abaConta.setAttribute("aria-controls", "v2FolhaConta");

  // ---------- onde fica cada peça (muda com o tamanho da tela) ----------
  function posicionar() {
    if (CELULAR.matches) {
      if (auth && auth.parentNode !== appTopo) appTopo.appendChild(auth);
      if (busca && busca.parentNode !== doca) doca.insertBefore(busca, fecharBusca);
      raiz.classList.remove("v2-recolhida");   // no celular não existe "recolhida"
    } else {
      if (auth && auth.parentNode !== pe) pe.appendChild(auth);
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
    [folhaCat, folhaConta].forEach(function (f) { f.el.classList.remove("aberta"); });
    raiz.classList.remove("v2-folha-aberta");
    abaCat.setAttribute("aria-expanded", "false");
    abaConta.setAttribute("aria-expanded", "false");
    if (devolverFoco && focoAntes) focoAntes.focus({ preventScroll: true });
  }
  veu.addEventListener("click", function () { fecharFolhas(true); });

  // Categorias: monta a partir dos botões do catálogo; tocar num bloco "clica" no botão original.
  function montarCategorias() {
    folhaCat.corpo.textContent = "";
    var grade = criar("div", "v2-grade-cat");
    if (catMenu) catMenu.querySelectorAll("button[data-cat]").forEach(function (orig) {
      var b = criar("button", orig.classList.contains("v2-tema") ? "v2-tema" : "");
      b.type = "button";
      var s = orig.querySelector("svg");
      if (s) b.appendChild(s.cloneNode(true));
      var t = criar("span");
      t.textContent = orig.textContent.trim();
      b.appendChild(t);
      b.addEventListener("click", function () { fecharFolhas(false); orig.click(); });
      grade.appendChild(b);
    });
    var editor = linkComIcone("", "#editor", "editor", "Editor de Visuais");
    editor.addEventListener("click", function () { fecharFolhas(false); });
    grade.appendChild(editor);
    folhaCat.corpo.appendChild(grade);
  }
  abaCat.addEventListener("click", function () {
    if (folhaCat.el.classList.contains("aberta")) { fecharFolhas(true); return; }
    montarCategorias();
    abrirFolha(folhaCat, abaCat);
  });

  // Conta: o que a pessoa vê depende de ter entrado ou não.
  function membro() { return !!(auth && auth.querySelector("#contaBtn")); }
  function montarConta() {
    var c = folhaConta.corpo;
    c.textContent = "";
    var lista = criar("div", "v2-lista");
    function item(href, icone, rotulo) {
      var a = linkComIcone("", href, icone, rotulo);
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
    item("#cubos", "cubos", "Meus Cubos");
    item("#recompensas", "recompensas", "Recompensas");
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
  function abrirDoca() {
    fecharFolhas(false);
    raiz.classList.add("v2-buscando");
    abaBusca.setAttribute("aria-expanded", "true");
    if (busca) busca.focus();
  }
  function fecharDoca(devolverFoco) {
    if (!raiz.classList.contains("v2-buscando")) return;
    raiz.classList.remove("v2-buscando");
    abaBusca.setAttribute("aria-expanded", "false");
    if (busca) busca.blur();
    if (devolverFoco) abaBusca.focus({ preventScroll: true });
  }
  abaBusca.addEventListener("click", function () {
    if (raiz.classList.contains("v2-buscando")) fecharDoca(true); else abrirDoca();
  });
  fecharBusca.addEventListener("click", function () { fecharDoca(true); });

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (raiz.classList.contains("v2-folha-aberta")) fecharFolhas(true);
    else if (raiz.classList.contains("v2-buscando")) fecharDoca(true);
  });

  // "Entrar com Discord" volta para a v2 depois do login.
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href="/api/login-discord"]');
    if (a) a.setAttribute("href", "/api/login-discord?volta=v2");
  }, true);

  // ---------- página atual em destaque (lateral e barra de baixo) ----------
  function marcarAtual() {
    var rota = location.hash.replace(/^#/, "").split("/")[0];
    var inicio = rota === "" || rota === "item";
    nav.querySelectorAll("a").forEach(function (a) {
      var alvo = a.getAttribute("href").replace(/^#/, "");
      var atual = alvo === "" ? inicio : rota === alvo;
      if (atual) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    function destacar(el, sim) { if (sim) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current"); }
    destacar(abaInicio, inicio);
    destacar(abaSacola, rota === "sacola");
    destacar(abaConta, ROTAS_CONTA.indexOf(rota) >= 0);
    if (rota) fecharDoca(false);   // abriu um item ou outra tela: a busca sai da frente
  }
  window.addEventListener("hashchange", marcarAtual);

  // ---------- acompanha a área da conta (o catálogo redesenha ela) ----------
  function acompanharConta() {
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
  }
  // Botões "< Voltar ao catálogo": troca o "<" de texto por uma seta desenhada.
  function arrumarVoltar() {
    document.querySelectorAll("#app .voltar:not([data-v2])").forEach(function (b) {
      b.dataset.v2 = "1";
      var texto = b.textContent.replace(/^\s*[<‹←]\s*/, "").trim();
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
  function arrumarColecao() {
    var app = document.getElementById("app");
    if (!app || app.querySelector(".v2-filtros")) return;
    var barra = app.querySelector(".barra-abas"), info = app.querySelector(".linha-info-grade");
    if (!barra || !info) return;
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

  var appEl = document.getElementById("app");
  if (appEl) new MutationObserver(function () { arrumarDepoimentos(); arrumarVoltar(); arrumarColecao(); }).observe(appEl, { childList: true, subtree: true });
  var timerDepo = 0;
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { var s = document.querySelector("#app .depoimentos"); if (s) medirDepoimentos(s); });   // a fonte muda a altura do texto
  window.addEventListener("resize", function () {
    clearTimeout(timerDepo);
    timerDepo = setTimeout(function () { var s = document.querySelector("#app .depoimentos"); if (s) medirDepoimentos(s); }, 200);
  });

  // ---------- começo ----------
  topo.hidden = true;
  posicionar();
  marcarAtual();
  acompanharConta();
  arrumarDepoimentos();
  arrumarVoltar();
  arrumarColecao();
  avisarMudanca();
  CELULAR.addEventListener("change", function () { posicionar(); avisarMudanca(); });
})();
