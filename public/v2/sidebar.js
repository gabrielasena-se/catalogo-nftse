/* NFT-SE v2 — menu lateral no lugar do topo.
   Só roda em /v2/ (a página de entrada coloca este arquivo no fim do catálogo).
   Não copia nada: MOVE para a lateral os mesmos elementos do topo (marca, busca, categorias,
   Editor e a área da conta). Assim os cliques, a busca e o renderAuthArea() do catálogo
   continuam funcionando sem mudança nenhuma no catálogo.
   Abre sempre aberta (pedido do teste); o botão recolhe para uma faixa só de ícones.
   Nada é gravado no navegador.
   Segurança: só textos fixos deste arquivo entram por innerHTML; nada vem de dados. */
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

  function svg(caminhos) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true">' + caminhos + "</svg>";
  }
  var ICONE = {
    inicio: '<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h4.5v-5.5h3V20H18V9.5"/>',
    editor: '<path d="M9.6 6.4a2.4 2.4 0 1 1 3.4 2.2c-.6.3-1 .9-1 1.6v.8"/><path d="M12 11 3.2 17.1c-.9.6-.5 1.9.6 1.9h16.4c1.1 0 1.5-1.3.6-1.9L12 11z"/>',
    sacola: '<path d="M8.5 8V6.5a3.5 3.5 0 0 1 7 0V8"/><path d="M5.2 7h13.6c.6 0 1 .4 1.1 1l1 12.3c.1.9-.6 1.7-1.5 1.7H4.6c-.9 0-1.6-.8-1.5-1.7l1-12.3c.1-.6.5-1 1.1-1z"/>',
    favoritos: '<path d="M12 20s-7.5-4.6-7.5-10.1A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>',
    visuais: '<rect x="4.5" y="3" width="15" height="16.5" rx="1.5"/><path d="M12 3v16.5M10 10.5v2M14 10.5v2M7 19.5V21M17 19.5V21"/>',
    recompensas: '<rect x="3.5" y="8.5" width="17" height="4" rx="1"/><path d="M5 12.5v7.5h14v-7.5M12 8.5V20M12 8.5c-1.2-2.8-5.5-3.6-5.5-1.2 0 1.6 3 1.2 5.5 1.2zM12 8.5c1.2-2.8 5.5-3.6 5.5-1.2 0 1.6-3 1.2-5.5 1.2z"/>',
    busca: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
    recolher: '<path d="M15 5.5 8.5 12l6.5 6.5"/>',
    menu: '<path d="M4 6.5h16M4 12h16M4 17.5h16"/>',
    fechar: '<path d="M6 6l12 12M18 6 6 18"/>'
  };

  // Links fixos da navegação. "soMembro": só aparece para quem entrou (o catálogo marca
  // isso na área da conta; para visitante essas telas pedem login).
  var LINKS = [
    { href: "#", rotulo: "Catálogo", icone: "inicio" },
    { href: "#editor", rotulo: "Editor de Visuais", icone: "editor" },
    { href: "#sacola", rotulo: "Sacola", icone: "sacola", soMembro: true },
    { href: "#favoritos", rotulo: "Favoritos", icone: "favoritos", soMembro: true },
    { href: "#visuais", rotulo: "Meus visuais", icone: "visuais", soMembro: true },
    { href: "#recompensas", rotulo: "Recompensas", icone: "recompensas", soMembro: true }
  ];

  function criar(tag, classe, html) {
    var el = document.createElement(tag);
    if (classe) el.className = classe;
    if (html) el.innerHTML = html;   // só textos fixos deste arquivo
    return el;
  }

  // ---------- monta a lateral ----------
  var lateral = criar("aside", "v2-lateral");
  lateral.id = "v2Lateral";
  lateral.setAttribute("aria-label", "Menu principal");

  var cabeca = criar("div", "v2-cabeca");
  var marca = interno.querySelector(".marca");
  if (marca) cabeca.appendChild(marca);
  var recolher = criar("button", "v2-recolher", svg(ICONE.recolher));
  recolher.type = "button";
  recolher.setAttribute("aria-controls", "v2Lateral");
  cabeca.appendChild(recolher);
  lateral.appendChild(cabeca);

  var caixaBusca = criar("div", "v2-busca");
  var lupa = criar("button", "v2-lupa", svg(ICONE.busca));
  lupa.type = "button";
  lupa.setAttribute("aria-label", "Buscar");
  lupa.title = "Buscar";
  caixaBusca.appendChild(lupa);
  var busca = document.getElementById("busca");
  if (busca) { busca.placeholder = "Buscar por nome, tipo..."; caixaBusca.appendChild(busca); }
  lateral.appendChild(caixaBusca);

  var rolagem = criar("div", "v2-rolagem");
  var nav = criar("nav", "v2-nav");
  nav.setAttribute("aria-label", "Páginas");
  LINKS.forEach(function (l) {
    var a = criar("a", "v2-link" + (l.soMembro ? " v2-so-membro" : ""), svg(ICONE[l.icone]));
    a.href = l.href;
    a.title = l.rotulo;
    var t = criar("span", "v2-txt");
    t.textContent = l.rotulo;
    a.appendChild(t);
    nav.appendChild(a);
  });
  rolagem.appendChild(nav);

  // Categorias: o mesmo menu do topo (botões data-cat, com o clique já ligado pelo catálogo),
  // só que sempre aberto, como lista.
  var menuCat = interno.querySelector(".menu-cat");
  if (menuCat) {
    var tituloCat = criar("div", "v2-titulo");
    tituloCat.textContent = "Categorias";
    rolagem.appendChild(tituloCat);
    rolagem.appendChild(menuCat);
    var catMenu = document.getElementById("catMenu");
    if (catMenu) catMenu.querySelectorAll("button[data-cat]").forEach(function (b) {
      b.title = b.textContent.trim();
      var svgB = b.querySelector("svg");
      // o texto vira <span> para sumir quando a lateral está recolhida
      var nos = Array.prototype.slice.call(b.childNodes).filter(function (n) { return n !== svgB; });
      var t = criar("span", "v2-txt");
      nos.forEach(function (n) { t.appendChild(n); });
      b.appendChild(t);
    });
  }
  lateral.appendChild(rolagem);

  // O link "Editor de Visuais" do topo já está na navegação: sai do topo.
  var linkEditorTopo = interno.querySelector(".link-editor");
  if (linkEditorTopo) linkEditorTopo.remove();

  // Área da conta (sininho, sacola, Cubos, cabecinha ou "Entrar com Discord"): vai para o pé.
  var pe = criar("div", "v2-pe");
  var auth = document.getElementById("authArea");
  if (auth) pe.appendChild(auth);
  lateral.appendChild(pe);

  document.body.insertBefore(lateral, document.body.firstChild);

  // ---------- barra do celular (o topo some; no celular a lateral vira gaveta) ----------
  var barraCel = criar("div", "v2-barra-cel");
  var abrirCel = criar("button", "v2-abrir-cel", svg(ICONE.menu));
  abrirCel.type = "button";
  abrirCel.setAttribute("aria-label", "Abrir menu");
  abrirCel.setAttribute("aria-controls", "v2Lateral");
  var nomeCel = criar("a", "v2-nome-cel");
  nomeCel.href = "#";
  nomeCel.textContent = "NFT-SE";
  barraCel.appendChild(abrirCel);
  barraCel.appendChild(nomeCel);
  var fundo = criar("div", "v2-fundo");
  document.body.insertBefore(fundo, lateral.nextSibling);
  document.body.insertBefore(barraCel, fundo.nextSibling);

  // ---------- estados: aberta / recolhida (computador) e gaveta (celular) ----------
  function recolhida() { return raiz.classList.contains("v2-recolhida"); }
  function atualizarBotao() {
    if (CELULAR.matches) {
      recolher.removeAttribute("aria-expanded");
      recolher.setAttribute("aria-label", "Fechar menu");
      recolher.title = "Fechar menu";
      return;
    }
    var r = recolhida();
    recolher.setAttribute("aria-expanded", String(!r));
    recolher.setAttribute("aria-label", r ? "Abrir menu" : "Recolher menu");
    recolher.title = r ? "Abrir menu" : "Recolher menu";
  }
  function avisarMudanca() {
    // as barras presas e a grade medem a largura: avisa como se a janela tivesse mudado
    setTimeout(function () { window.dispatchEvent(new Event("resize")); }, 230);
  }
  function definirRecolhida(r) {
    raiz.classList.toggle("v2-recolhida", r);
    atualizarBotao();
    avisarMudanca();
  }
  function gavetaAberta(abrir) {
    raiz.classList.toggle("v2-gaveta-aberta", abrir);
    abrirCel.setAttribute("aria-expanded", String(abrir));
    if (abrir) recolher.focus();
  }

  recolher.addEventListener("click", function () {
    if (CELULAR.matches) { gavetaAberta(false); abrirCel.focus(); return; }
    definirRecolhida(!recolhida());
  });
  lupa.addEventListener("click", function () {
    if (recolhida()) definirRecolhida(false);
    if (busca) setTimeout(function () { busca.focus(); }, 60);
  });
  abrirCel.addEventListener("click", function () { gavetaAberta(true); });
  fundo.addEventListener("click", function () { gavetaAberta(false); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && raiz.classList.contains("v2-gaveta-aberta")) { gavetaAberta(false); abrirCel.focus(); }
  });
  // no celular, escolher um destino fecha a gaveta
  lateral.addEventListener("click", function (e) {
    if (!CELULAR.matches) return;
    if (e.target.closest(".v2-nav a, .cat-menu button[data-cat], .conta-menu a, .botao-sacola, .botao-cub")) gavetaAberta(false);
  });
  CELULAR.addEventListener("change", function () {
    gavetaAberta(false);
    if (CELULAR.matches) raiz.classList.remove("v2-recolhida");   // na gaveta não existe "recolhida"
    atualizarBotao();
  });

  // "Entrar com Discord" volta para a v2 depois do login.
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href="/api/login-discord"]');
    if (a) a.setAttribute("href", "/api/login-discord?volta=v2");
  }, true);

  // ---------- link da página atual em destaque ----------
  function marcarAtual() {
    var h = location.hash.replace(/^#/, "");
    var rota = h.split("/")[0];
    nav.querySelectorAll("a").forEach(function (a) {
      var alvo = a.getAttribute("href").replace(/^#/, "");
      var atual = alvo === "" ? (rota === "" || rota === "item") : rota === alvo;
      if (atual) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  }
  window.addEventListener("hashchange", marcarAtual);
  marcarAtual();

  // Visitante não vê os atalhos de membro (o catálogo pede login nessas telas).
  function marcarMembro() {
    raiz.classList.toggle("v2-membro", !!(auth && auth.querySelector("#contaBtn")));
  }
  if (auth) new MutationObserver(marcarMembro).observe(auth, { childList: true });
  marcarMembro();

  // O topo fica vazio e escondido; a altura dele deixa de contar para as barras presas.
  topo.hidden = true;
  atualizarBotao();
  avisarMudanca();
})();
