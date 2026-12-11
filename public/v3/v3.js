/* NFT-SE v3 — a página principal com as ideias da v2 escolhidas pela Gabriela (só em /v3/; a página de
   entrada põe este arquivo e o v3.css no fim do catálogo). Serve para comparar com a principal (/) e com a
   v2 (/v2/) antes de levar cada ideia para a principal. O visual continua o da principal.
   O que muda aqui (numeração do plano de 11/12/2026):
     1. Início sem as propagandas dos Cubos e das Caixas (só CSS).
     2/3. Computador: menu lateral sempre fechado (ícones); abre ao clicar, por cima da página, e fecha
        quando o mouse sai. Categorias e Editor de Visuais saem da barra de cima e vão para o menu.
     4. "Toda a coleção" no início: os 3 itens mais curtidos + um card que leva ao catálogo completo.
        O catálogo completo vira uma tela própria (/v3/?catalogo), como na v2.
     5. Cards: bordas de raridade mais finas (CSS) e coração em SVG.
     6. Catálogo: categorias no formato de botões da v2 (CSS).
     7. Sacola: abre compacta ao lado (gaveta), com "Ver sacola completa".
     8. Notificações: interruptor "Alertas na tela" dentro do sino.
     9. Botão "Voltar" de verdade, que volta para a página anterior.
    11. Botão redondo "Voltar ao topo" acima do botão ≡.
   Prévia de opções (só para comparar; não fica gravado): ?ativo=a|b|c muda o destaque do item ativo do
   menu e ?marca=lateral leva a marca NFT-SE da barra de cima para o menu.
   Segurança: innerHTML só recebe textos fixos deste arquivo ou cards do próprio catálogo (cardsHTML, que já
   escapa os dados). Nomes e endereços vindos dos itens entram por textContent / propriedades, e endereços de
   imagem só passam se forem https:// ou /caminho.
   Armazenamento: só "nftse_alertas" (preferência dos alertas na tela, listada na Política de Cookies). */

// Ponte com o estado do catálogo. aba, ordem, termo, CATALOGO etc. são "let"/"const" do script do catálogo:
// outro script só enxerga essas variáveis no nível de cima, por isso a ponte fica aqui fora.
var v3Catalogo = {
  ler: function () { try { return { aba: aba, ordem: ordem, termo: termo }; } catch (e) { return null; } },
  abas: function () { try { return ABAS.map(function (a) { return a.id; }).concat(ABA_TEMA ? [ABA_TEMA.id] : []); } catch (e) { return []; } },
  listaAbas: function () {
    try {
      return ABAS.map(function (a) { return { id: a.id, rotulo: a.rotulo }; })
        .concat(ABA_TEMA ? [{ id: ABA_TEMA.id, rotulo: ABA_TEMA.rotulo, tema: true }] : []);
    } catch (e) { return []; }
  },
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
  visitante: function () { try { return !!VISITANTE; } catch (e) { return false; } },
  item: function (slug) { try { return itemPorSlug(slug) || null; } catch (e) { return null; } },
  sacola: function () { try { return Array.from(minhaSacola).map(itemPorSlug).filter(Boolean); } catch (e) { return []; } },
  naSacola: function (slug) { try { return minhaSacola.has(slug); } catch (e) { return false; } },
  // preço de referência (o mesmo dos cards); o valor cobrado é calculado no servidor, no pagamento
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
  membro: function () { try { return !VISITANTE && estadoSessao === "ATIVA"; } catch (e) { return false; } },
  // os 3 mais curtidos (fora os itens só da prévia do tema), com os cards do próprio catálogo
  maisCurtidos: function (n) {
    try {
      var lista = CATALOGO.filter(function (it) { return !SO_TEMA.has(it.slug) && (it.preco > 0 || it.consulte); });
      // sem curtidas carregadas (visitante): os mais recentes, depois dos 4 que já aparecem em "Novos"
      var temCurtidas = lista.some(function (it) { return (contagens[it.slug] || 0) > 0; });
      if (temCurtidas) lista.sort(function (a, b) { return (contagens[b.slug] || 0) - (contagens[a.slug] || 0); });
      else lista = lista.sort(function (a, b) { return chaveRecente(b) - chaveRecente(a); }).slice(4);
      if (!lista.length) return null;
      var artes = lista.slice(n, n + 12).map(function (it) {
        return it.tipo === "furni" && MEDIDAS_MOBIS[it.slug] ? "/mobis/" + it.slug + ".png" : arteDoItem(it);
      }).filter(Boolean).slice(0, 3);
      return { html: cardsHTML(lista.slice(0, n), ""), artes: artes, curtidos: temCurtidas };
    } catch (e) { return null; }
  },
  ligarCards: function () { try { ligarCliquesGrade(); } catch (e) {} },
  pagamentoOnline: function () { try { return !!PIX_MODO; } catch (e) { return false; } },
  // a finalização de compra parte com tudo marcado (o mesmo que a gaveta mostrou)
  marcarTudo: function () { try { desmarcadosSacola.clear(); } catch (e) {} },
  // "Comprar pelo Discord" direto da gaveta: a mesma chamada da página da sacola (POST /api/sacola, acao "perguntar")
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
  if (!/^\/v3(\/|$)/.test(location.pathname)) return;
  if (document.documentElement.classList.contains("v3")) return;

  var raiz = document.documentElement;
  raiz.classList.add("v3");
  var URL_INICIO = "/v3/";
  var CELULAR = matchMedia("(max-width:760px)");
  var topo = document.querySelector("header.topo");
  var topoInt = topo && topo.querySelector(".topo-int");
  var busca = document.getElementById("busca");
  var app = document.getElementById("app");
  if (!topo || !topoInt || !app) return;

  // prévia de opções (só nesta visita)
  var parIni = new URLSearchParams(location.search);
  var OPCAO_ATIVO = /^[abc]$/.test(parIni.get("ativo") || "") ? parIni.get("ativo") : "a";
  var MARCA_LATERAL = parIni.get("marca") === "lateral";
  raiz.classList.add("v3-ativo-" + OPCAO_ATIVO);

  function criar(tag, classe, html) {
    var el = document.createElement(tag);
    if (classe) el.className = classe;
    if (html) el.innerHTML = html;   // só textos fixos deste arquivo
    return el;
  }
  function svg(caminhos) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + caminhos + "</svg>"; }
  var urlSegura = function (u) { return typeof u === "string" && (/^https:\/\//.test(u) || /^\/(?!\/)/.test(u)); };
  var ICONE = {
    menu: '<path d="M4 6.5h16M4 12h16M4 17.5h16"/>',
    inicio: '<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h4.5v-5.5h3V20H18V9.5"/>',
    editor: '<path d="M9.6 6.4a2.4 2.4 0 1 1 3.4 2.2c-.6.3-1 .9-1 1.6v.8"/><path d="M12 11 3.2 17.1c-.9.6-.5 1.9.6 1.9h16.4c1.1 0 1.5-1.3.6-1.9L12 11z"/>',
    catalogo: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
    favoritos: '<path d="M12 20s-7.5-4.6-7.5-10.1A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>',
    visuais: '<rect x="4.5" y="3" width="15" height="16.5" rx="1.5"/><path d="M12 3v16.5M10 10.5v2M14 10.5v2M7 19.5V21M17 19.5V21"/>',
    cubos: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
    caixas: '<rect x="3.5" y="8.5" width="17" height="4" rx="1"/><path d="M5 12.5v7.5h14v-7.5M12 8.5V20M12 8.5c-1.2-2.8-5.5-3.6-5.5-1.2 0 1.6 3 1.2 5.5 1.2zM12 8.5c1.2-2.8 5.5-3.6 5.5-1.2 0 1.6-3 1.2-5.5 1.2z"/>',
    fechar: '<path d="M6 6l12 12M18 6 6 18"/>',
    lixeira: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 10.5v6M14 10.5v6"/>',
    expandir: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>',
    cadeado: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3"/>',
    escudo: '<path d="M12 3 19 6v5.5c0 4.3-2.9 7.7-7 9.5-4.1-1.8-7-5.2-7-9.5V6z"/><path d="m9 12 2 2 4-4"/>',
    seta: '<path d="M5 12h13M13 6l6 6-6 6"/>',
    cima: '<path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/>',
    sacolaVazia: '<path d="M8.5 8V6.5a3.5 3.5 0 0 1 7 0V8"/><path d="M5.2 7h13.6c.6 0 1 .4 1.1 1l1 12.3c.1.9-.6 1.7-1.5 1.7H4.6c-.9 0-1.6-.8-1.5-1.7l1-12.3c.1-.6.5-1 1.1-1z"/>'
  };

  // "Entrar com Discord" volta para a v3 depois do login.
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href="/api/login-discord"]');
    if (a) a.setAttribute("href", "/api/login-discord?volta=v3");
  }, true);

  // ======================= 5. Coração em SVG (cards e página do item) =======================
  // Mesmo lugar e mesmo comportamento do catálogo (data-fav, aria-pressed); só o desenho muda.
  if (typeof window.coracaoHTML === "function") {
    var CORACAO_SVG = '<svg class="coracao-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.1A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/></svg>';
    var coracaoOriginal = window.coracaoHTML;
    window.coracaoHTML = function () {
      return String(coracaoOriginal.apply(this, arguments)).replace('<span class="coracao-icone">♥</span>', '<span class="coracao-icone">' + CORACAO_SVG + "</span>");
    };
  }

  // ======================= Navegação: Início × Catálogo =======================
  // O catálogo desenha o início e a coleção na rota "". Na v3, /v3/ mostra o início (com a vitrine de 3
  // itens) e /v3/?catalogo mostra só a coleção (com cat, ordem e q no endereço).
  function rotaAtual() { return location.hash.replace(/^#\/?/, "").split("/")[0]; }
  function parametros() { return new URLSearchParams(location.search); }
  function modoCatalogo() {
    if (rotaAtual() !== "") return false;
    var e = v3Catalogo.ler();
    return parametros().has("catalogo") || !!(e && e.termo.trim());
  }
  function aplicarModo() {
    var rota = rotaAtual(), cat = modoCatalogo();
    raiz.classList.toggle("v3-modo-catalogo", cat);
    raiz.classList.toggle("v3-modo-inicio", rota === "" && !cat);
    marcarAtual();
  }
  function gravarFiltros() {
    if (rotaAtual() !== "") return;
    var e = v3Catalogo.ler();
    if (!e) return;
    var p = parametros();
    if (!p.has("catalogo") && !e.termo.trim()) return;
    p.set("catalogo", "");
    p.set("cat", e.aba);
    p.set("ordem", e.ordem);
    if (e.termo.trim()) p.set("q", e.termo.trim().slice(0, 80)); else p.delete("q");
    p.delete("ativo"); p.delete("marca");
    var url = location.pathname + "?" + p.toString().replace(/(^|&)catalogo=(?=&|$)/, "$1catalogo");
    if (url !== location.pathname + location.search) history.replaceState(history.state, "", url + location.hash);
  }
  // Filtros do endereço: só valores conhecidos entram; a busca é cortada em 80 letras.
  function lerFiltros() {
    var p = parametros(), e = v3Catalogo.ler();
    if (!p.has("catalogo") || !e) return false;
    var mud = {}, c = p.get("cat"), o = p.get("ordem"), q = (p.get("q") || "").slice(0, 80);
    if (c && v3Catalogo.abas().indexOf(c) >= 0 && c !== e.aba) mud.aba = c;
    if (o && v3Catalogo.ordens().indexOf(o) >= 0 && o !== e.ordem) mud.ordem = o;
    if (q !== e.termo) { mud.termo = q; if (busca) busca.value = q; }
    if (!Object.keys(mud).length) return false;
    return v3Catalogo.por(mud);
  }
  function aoTopo() { setTimeout(function () { window.scrollTo(0, 0); }, 0); }   // depois da rolagem que o catálogo agenda
  function irCatalogo(cat) {
    fecharMenu();
    if (cat && v3Catalogo.abas().indexOf(cat) >= 0) v3Catalogo.por({ aba: cat });
    if (rotaAtual() !== "" || !parametros().has("catalogo")) novaEntrada(URL_INICIO + "?catalogo");
    v3Catalogo.desenhar();
    aplicarModo();
    gravarFiltros();
    aoTopo();
  }
  function irInicio() {
    fecharMenu();
    var e = v3Catalogo.ler();
    if (e && e.termo) { v3Catalogo.por({ termo: "" }); if (busca) busca.value = ""; }
    if (location.search || location.hash) novaEntrada(URL_INICIO);
    v3Catalogo.desenhar();
    aplicarModo();
    aoTopo();
  }

  // ======================= 9. Voltar: volta para a página anterior do site =======================
  // Cada entrada do histórico criada dentro do site ganha um número (v3n). Com número > 0, existe uma página
  // anterior do site e o "Voltar" usa history.back(); sem ela (entrou direto pelo link), vai para o início.
  var passo = 0;
  if (!(history.state && typeof history.state.v3n === "number")) history.replaceState({ v3n: 0 }, "", location.href);
  else passo = history.state.v3n;
  function novaEntrada(url) { passo++; history.pushState({ v3n: passo }, "", url); }
  window.addEventListener("hashchange", function () {
    // link com #algo cria uma entrada sem número: numera
    if (!(history.state && typeof history.state.v3n === "number")) { passo++; history.replaceState({ v3n: passo }, "", location.href); }
    else passo = history.state.v3n;
    aplicarModo();
  });
  function voltar() {
    if (history.state && history.state.v3n > 0) history.back();
    else irInicio();
  }
  // o clique é tratado antes do "onclick" de cada tela (que ia sempre para o catálogo)
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("#app .voltar");
    if (!b || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    voltar();
  }, true);
  function arrumarVoltar() {
    app.querySelectorAll(".voltar:not([data-v3])").forEach(function (b) {
      b.setAttribute("data-v3", "");
      var ico = b.querySelector("svg");
      b.textContent = "Voltar";
      if (ico) b.insertBefore(ico, b.firstChild);
    });
  }

  // cliques que levam ao início ou ao catálogo (com Ctrl/⌘ ou botão do meio, o navegador abre outra aba)
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var sac = e.target.closest && e.target.closest("#authArea a.botao-sacola,.v3-lateral a[href='#sacola']");
    if (sac) { e.preventDefault(); e.stopPropagation(); abrirSacola(sac); return; }
    var add = e.target.closest && e.target.closest("[data-sacola-card],.cta[data-sacola]");
    if (add) { var sl = add.dataset.sacolaCard || add.dataset.sacola; pendenteSacola = { slug: sl, t: Date.now(), tinha: v3Catalogo.naSacola(sl) }; }
    // plaquinha do quarto que leva a uma categoria: o catálogo faz o personagem falar e troca a categoria
    // (550 ms); logo depois a v3 abre a tela do catálogo, já na categoria escolhida
    var placa = e.target.closest && e.target.closest(".heroi-arte [data-sala]");
    if (placa) {
      var d = placa.dataset.sala;
      if (v3Catalogo.abas().indexOf(d) >= 0 || d === "tema") setTimeout(function () { irCatalogo(); }, 620);
      return;
    }
    var alvo = e.target.closest && e.target.closest(".v3-ir-inicio,.v3-ir-catalogo,.v3-lateral .marca,header.topo .marca,[data-ver-aba],[data-ir-todos],#catMenu button[data-cat],.v3-lateral button[data-cat]");
    if (!alvo) return;
    e.preventDefault();
    e.stopPropagation();   // o catálogo não trata este clique (ele rolaria a página até a lista)
    if (alvo.matches("#catMenu button[data-cat],.v3-lateral button[data-cat]")) {
      var m = document.getElementById("catMenu"), bt = document.getElementById("catBtn");
      if (m) m.hidden = true;
      if (bt) bt.setAttribute("aria-expanded", "false");
      irCatalogo(alvo.dataset.cat);
    }
    else if (alvo.hasAttribute("data-ver-aba")) { v3Catalogo.por({ ordem: "recentes" }); irCatalogo(alvo.dataset.verAba); }
    else if (alvo.matches(".v3-ir-catalogo,[data-ir-todos]")) irCatalogo();
    else irInicio();
  }, true);
  // buscar a partir do início leva ao catálogo (com uma entrada no histórico, para o "voltar" funcionar)
  document.addEventListener("input", function (e) {
    if (e.target !== busca || parametros().has("catalogo") || rotaAtual() !== "") return;
    novaEntrada(URL_INICIO + "?catalogo");
  }, true);
  window.addEventListener("popstate", function () {
    if (history.state && typeof history.state.v3n === "number") passo = history.state.v3n;
    // voltou para o início: a busca que estava aberta no catálogo não vale mais
    var e = v3Catalogo.ler();
    if (!parametros().has("catalogo") && rotaAtual() === "" && e && e.termo) {
      v3Catalogo.por({ termo: "" });
      if (busca) busca.value = "";
      v3Catalogo.desenhar();
    }
    if (lerFiltros()) v3Catalogo.desenhar();
    aplicarModo();
  });

  // ======================= 4. "Toda a coleção" no início: 3 itens + "ver o catálogo completo" =======================
  function cardVerMais(artes, total) {
    var a = criar("div", "v3-vitrine-mais");
    var pilha = criar("span", "v3-vitrine-pilha");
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
    var sub = criar("span", "v3-vitrine-mais-sub");
    sub.textContent = "Mobis, visuais, balões de fala, emblemas, efeitos e pets.";
    var ir = criar("a", "v3-botao v3-ir-catalogo");
    ir.href = URL_INICIO + "?catalogo";
    ir.textContent = "Ver o catálogo completo";
    ir.insertAdjacentHTML("beforeend", svg(ICONE.seta));
    a.appendChild(pilha);
    a.appendChild(qtd);
    a.appendChild(sub);
    a.appendChild(ir);
    return a;
  }
  function arrumarInicio() {
    var inicio = app.querySelector(":scope > .inicio");
    if (!inicio) return;
    var bloco = app.querySelector(":scope > .v3-explorar");
    if (!bloco) {
      bloco = criar("section", "v3-explorar");
      bloco.setAttribute("aria-labelledby", "v3ExplorarTitulo");
      var cab = criar("div", "titulo-todos v3-explorar-cab");
      var pix = criar("span", "titulo-pix");
      pix.textContent = "▣ catálogo";
      var h = criar("h2");
      h.id = "v3ExplorarTitulo";
      h.textContent = "Toda a coleção";
      var p = criar("p", "v3-explorar-sub");
      cab.appendChild(pix);
      cab.appendChild(h);
      cab.appendChild(p);
      bloco.appendChild(cab);
      bloco.appendChild(criar("div", "v3-vitrine"));
      inicio.parentNode.insertBefore(bloco, inicio.nextSibling);
    }
    var grade = bloco.querySelector(".v3-vitrine");
    if (!grade.children.length) {
      var v = v3Catalogo.maisCurtidos(3);   // HTML dos cards do próprio catálogo (cardsHTML já escapa os dados)
      if (v) {
        grade.innerHTML = v.html;
        var sub = bloco.querySelector(".v3-explorar-sub");
        sub.textContent = (v.curtidos ? "Os mais curtidos pela comunidade." : "Alguns destaques da coleção.") + " Veja todos no catálogo completo.";
        grade.appendChild(cardVerMais(v.artes, v3Catalogo.total()));
        v3Catalogo.ligarCards();
      }
    }
  }
  // na tela do catálogo o título é "Catálogo" (ou "Resultados da busca")
  function arrumarColecao() {
    var tit = app.querySelector("#todos");
    if (tit && !tit.hasAttribute("data-v3")) {
      tit.setAttribute("data-v3", "");
      var h = tit.querySelector("h2");
      if (h) h.textContent = "Catálogo completo";
    }
    var barra = app.querySelector(".barra-abas");
    if (barra && !app.querySelector("#todos") && !app.querySelector(".v3-titulo-busca")) {
      var t = criar("div", "titulo-todos v3-titulo-busca");
      var h2 = criar("h2");
      h2.textContent = "Resultados da busca";
      t.appendChild(h2);
      barra.parentNode.insertBefore(t, barra);
    }
  }

  // ======================= 11. Voltar ao topo =======================
  var botaoTopo = criar("button", "v3-topo", svg(ICONE.cima));
  botaoTopo.type = "button";
  botaoTopo.setAttribute("aria-label", "Voltar ao topo");
  botaoTopo.title = "Voltar ao topo";
  botaoTopo.hidden = true;
  botaoTopo.addEventListener("click", function () {
    var calmo = matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: calmo ? "auto" : "smooth" });
    var alvo = busca && busca.getClientRects().length ? busca : null;
    if (alvo) setTimeout(function () { alvo.focus({ preventScroll: true }); }, calmo ? 0 : 400);
  });
  document.body.appendChild(botaoTopo);
  function atualizarTopo() {
    botaoTopo.hidden = window.scrollY < Math.max(500, innerHeight * .8);
    var abas = document.querySelector(".botao-abas");
    raiz.classList.toggle("v3-com-abas", !!(abas && !abas.hidden));
  }
  addEventListener("scroll", atualizarTopo, { passive: true });
  addEventListener("resize", atualizarTopo);
  // o menu ≡ já tinha "Voltar ao topo": na v3 o botão próprio faz isso, então a linha sai do menu
  var menuAbas = document.querySelector(".menu-abas");
  if (menuAbas) new MutationObserver(function () {
    var t = menuAbas.querySelector("[data-ir-topo]");
    if (t) t.remove();
  }).observe(menuAbas, { childList: true });

  // ======================= 8. Notificações: interruptor "Alertas na tela" =======================
  // Ligado (padrão) = como hoje. Desligado = os avisos (preço de favorito, venda, Cubos) não aparecem no
  // canto da tela; ficam só na lista do sino. A escolha fica neste navegador (preferência de tela).
  var CHAVE_ALERTAS = "nftse_alertas";
  function alertasLigados() { try { return localStorage.getItem(CHAVE_ALERTAS) !== "0"; } catch (e) { return true; } }
  if (typeof window.mostrarAviso === "function") {
    var avisoOriginal = window.mostrarAviso;
    window.mostrarAviso = function () { if (alertasLigados()) return avisoOriginal.apply(this, arguments); };
  }
  function colocarInterruptor(painel) {
    if (!painel || painel.querySelector(".v3-alertas")) return;
    var caixa = criar("div", "v3-alertas");
    var b = criar("button", "v3-alertas-botao");
    b.type = "button";
    b.setAttribute("role", "switch");
    var txt = criar("span", "v3-alertas-txt");
    var t1 = criar("b");
    t1.textContent = "Alertas na tela";
    var t2 = criar("small");
    t2.textContent = "Desligados, os avisos ficam só aqui no sino.";
    txt.appendChild(t1);
    txt.appendChild(t2);
    b.appendChild(txt);
    b.appendChild(criar("span", "v3-interruptor"));
    b.setAttribute("aria-checked", alertasLigados() ? "true" : "false");
    b.addEventListener("click", function (e) {
      e.stopPropagation();   // o clique não pode fechar o sino
      var ligar = b.getAttribute("aria-checked") !== "true";
      try { localStorage.setItem(CHAVE_ALERTAS, ligar ? "1" : "0"); } catch (er) {}
      b.setAttribute("aria-checked", ligar ? "true" : "false");
      if (!ligar) { var pilha = document.getElementById("avisosPilha"); if (pilha) pilha.replaceChildren(); }
    });
    caixa.appendChild(b);
    var topoSino = painel.querySelector(".sino-topo");   // logo abaixo do título, antes da lista
    if (topoSino) topoSino.after(caixa); else painel.insertBefore(caixa, painel.firstChild);
  }
  var painelVisto = null, obsPainel = null;
  function acompanharSino() {
    var painel = document.getElementById("sinoPainel");
    if (painel && painel !== painelVisto) {
      painelVisto = painel;
      if (obsPainel) obsPainel.disconnect();
      // o catálogo redesenha a lista a cada abertura: o interruptor volta logo depois
      obsPainel = new MutationObserver(function () { colocarInterruptor(painel); obsPainel.takeRecords(); });
      obsPainel.observe(painel, { childList: true });
      colocarInterruptor(painel);
    }
  }

  // ======================= 7. Gaveta da sacola =======================
  // A sacola abre compacta ao lado (computador) ou de baixo para cima (celular), sem sair da página.
  // "Ver sacola completa" abre a página #sacola de sempre. Mostra só o preço de referência (o mesmo dos
  // cards); o valor cobrado é calculado no servidor.
  var gaveta = criar("section", "v3-gaveta");
  gaveta.id = "v3Gaveta";
  gaveta.hidden = true;
  gaveta.setAttribute("role", "dialog");
  gaveta.setAttribute("aria-modal", "true");
  gaveta.setAttribute("aria-labelledby", "v3GavetaTitulo");
  var veu = criar("div", "v3-veu");
  veu.hidden = true;
  veu.addEventListener("click", function () { fecharSacola(true); });
  var gavetaCab = criar("div", "v3-gaveta-cab");
  var gavetaTitulo = criar("h2");
  gavetaTitulo.id = "v3GavetaTitulo";
  gavetaTitulo.tabIndex = -1;
  gavetaTitulo.textContent = "Sua sacola";
  var verCompleta = criar("a", "v3-gaveta-completa", svg(ICONE.expandir));
  verCompleta.href = "#sacola";
  var vc = criar("span");
  vc.textContent = "Ver sacola completa";
  verCompleta.appendChild(vc);
  verCompleta.addEventListener("click", function () { fecharSacola(false); });
  var gavetaFechar = criar("button", "v3-gaveta-fechar", svg(ICONE.fechar));
  gavetaFechar.type = "button";
  gavetaFechar.setAttribute("aria-label", "Fechar sacola");
  gavetaFechar.title = "Fechar";
  gavetaFechar.addEventListener("click", function () { fecharSacola(true); });
  gavetaCab.appendChild(gavetaTitulo);
  gavetaCab.appendChild(verCompleta);
  gavetaCab.appendChild(gavetaFechar);
  var gavetaCorpo = criar("div", "v3-gaveta-corpo");
  var gavetaPe = criar("div", "v3-gaveta-pe");
  gaveta.appendChild(gavetaCab);
  gaveta.appendChild(gavetaCorpo);
  gaveta.appendChild(gavetaPe);
  var anunciador = criar("div", "v3-so-leitor");
  anunciador.setAttribute("role", "status");
  gaveta.appendChild(anunciador);
  function anunciar(texto) { anunciador.textContent = ""; setTimeout(function () { anunciador.textContent = texto; }, 50); }
  document.body.appendChild(veu);
  document.body.appendChild(gaveta);
  var focoAntesGaveta = null, pendenteSacola = null;

  function abrirSacola(origem) {
    if (v3Catalogo.visitante()) { v3Catalogo.convite("sacola"); return; }
    fecharMenu();
    esconderAviso();
    focoAntesGaveta = origem || document.activeElement;
    montarGaveta();
    gaveta.hidden = false;
    veu.hidden = false;
    raiz.classList.add("v3-gaveta-aberta");
    setTimeout(function () { gavetaTitulo.focus({ preventScroll: true }); }, 30);
  }
  function fecharSacola(devolverFoco) {
    if (gaveta.hidden) return;
    gaveta.hidden = true;
    veu.hidden = true;
    raiz.classList.remove("v3-gaveta-aberta");
    if (devolverFoco && focoAntesGaveta && document.contains(focoAntesGaveta)) focoAntesGaveta.focus({ preventScroll: true });
  }
  window.addEventListener("hashchange", function () { fecharSacola(false); });

  function montarGaveta() {
    gavetaCorpo.textContent = "";
    gavetaPe.textContent = "";
    var itens = v3Catalogo.sacola();
    gavetaTitulo.textContent = itens.length ? "Sua sacola (" + itens.length + ")" : "Sua sacola";
    if (!itens.length) {
      var vazio = criar("div", "v3-gaveta-vazio", svg(ICONE.sacolaVazia));
      var pe0 = criar("p");
      pe0.textContent = "Sua sacola está vazia. Use o + nos cards ou “Adicionar à sacola” na página do item.";
      vazio.appendChild(pe0);
      var explorar = criar("button", "v3-botao");
      explorar.type = "button";
      explorar.textContent = "Explorar o catálogo";
      explorar.addEventListener("click", function () { fecharSacola(false); irCatalogo(); });
      vazio.appendChild(explorar);
      gavetaCorpo.appendChild(vazio);
      return;
    }
    var lista = criar("ul", "v3-gaveta-lista");
    var total = 0, consultar = 0, unidades = 0;
    itens.forEach(function (it, i) {
      var li = criar("li");
      var arte = v3Catalogo.arte(it);
      var moldura = criar("span", "v3-gaveta-arte");
      if (urlSegura(arte)) { var img = criar("img"); img.alt = ""; img.loading = "lazy"; img.src = arte; moldura.appendChild(img); }
      li.appendChild(moldura);
      var info = criar("div", "v3-gaveta-info");
      var nome = criar("a", "v3-gaveta-nome");
      nome.textContent = it.pt;
      if (/^[a-z0-9-]{1,80}$/.test(it.slug)) nome.href = "#item/" + it.slug;
      info.appendChild(nome);
      var tipo = v3Catalogo.tipo(it);
      if (tipo) { var s = criar("small"); s.textContent = tipo; info.appendChild(s); }
      var p = v3Catalogo.preco(it), pr = criar("span", "v3-gaveta-preco");
      if (p) { pr.textContent = p.texto + (p.qtd > 1 ? " · " + p.qtd + " unidades" : ""); total += p.valor; unidades += p.qtd; }
      else { pr.textContent = "Preço a consultar"; consultar++; unidades++; }
      info.appendChild(pr);
      li.appendChild(info);
      var tirar = criar("button", "v3-gaveta-tirar", svg(ICONE.lixeira));
      tirar.type = "button";
      tirar.setAttribute("aria-label", "Tirar " + it.pt + " da sacola");
      tirar.title = "Tirar da sacola";
      tirar.addEventListener("click", function () {
        tirar.disabled = true;
        v3Catalogo.tirar(it.slug).then(function () {
          if (gaveta.hidden) return;
          montarGaveta();
          anunciar(it.pt + " saiu da sacola.");
          var botoes = gavetaCorpo.querySelectorAll(".v3-gaveta-tirar");
          var alvo = botoes[Math.min(i, botoes.length - 1)] || gavetaCorpo.querySelector(".v3-botao") || gavetaTitulo;
          alvo.focus({ preventScroll: true });
        });
      });
      li.appendChild(tirar);
      lista.appendChild(li);
    });
    gavetaCorpo.appendChild(lista);

    var resumo = criar("div", "v3-gaveta-resumo");
    var q = criar("span");
    q.textContent = "Total (" + unidades + (unidades === 1 ? " item)" : " itens)");
    var tot = criar("b");
    tot.textContent = v3Catalogo.dinheiro(total);
    resumo.appendChild(q);
    resumo.appendChild(tot);
    gavetaPe.appendChild(resumo);
    var nota = criar("p", "v3-gaveta-nota");
    nota.textContent = (consultar ? "+ " + consultar + (consultar === 1 ? " item" : " itens") + " com preço a consultar. " : "") +
      "Valor estimado no Pix; o total final aparece no pagamento.";
    gavetaPe.appendChild(nota);
    var online = v3Catalogo.pagamentoOnline() && total > 0;
    if (online) {
      var pagar = criar("button", "v3-botao v3-gaveta-pagar", svg(ICONE.cadeado));
      pagar.type = "button";
      var pagarTxt = criar("span", "v3-pagar-txt");
      var pagarRot = criar("span");
      pagarRot.textContent = "Pagar online";
      var pagarDica = criar("small");
      pagarDica.textContent = "Pix ou cartão · mais rápido";
      pagarTxt.appendChild(pagarRot);
      pagarTxt.appendChild(pagarDica);
      pagar.appendChild(pagarTxt);
      pagar.addEventListener("click", function () { v3Catalogo.marcarTudo(); fecharSacola(false); location.hash = "sacola"; });
      gavetaPe.appendChild(pagar);
      var seguro = criar("p", "v3-gaveta-seguro", svg(ICONE.escudo));
      var st = criar("span");
      st.textContent = "Compra 100% segura via Mercado Pago";
      seguro.appendChild(st);
      gavetaPe.appendChild(seguro);
    }
    var discord = criar("button", (online ? "v3-botao-sec" : "v3-botao") + " v3-gaveta-discord");
    discord.type = "button";
    // logo do Discord (só para identificar o canal de atendimento)
    discord.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" stroke="none" d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.44.87-.6 1.25a18.27 18.27 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.74 19.74 0 0 0-4.88 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.05 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .09-.03c.46-.63.87-1.3 1.22-1.99a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1-.01.13 12.3 12.3 0 0 1-1.87.89.08.08 0 0 0-.04.11c.36.7.77 1.36 1.22 1.99a.08.08 0 0 0 .09.03 19.84 19.84 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42s.96-2.42 2.16-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.15-1.09-2.15-2.42s.95-2.42 2.15-2.42c1.21 0 2.18 1.1 2.16 2.42 0 1.33-.95 2.42-2.16 2.42z"/></svg>';
    var dt = criar("span");
    dt.textContent = v3Catalogo.pagamentoOnline() ? "Comprar pelo Discord" : "Perguntar o preço pelo Discord";
    discord.appendChild(dt);
    discord.addEventListener("click", function () { comprarPeloDiscord(discord); });
    gavetaPe.appendChild(discord);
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
      var p = gavetaPe.querySelector(".v3-gaveta-erro") || criar("p", "v3-gaveta-erro");
      p.textContent = msg;
      gavetaPe.insertBefore(p, botao);
    };
    v3Catalogo.comprarDiscord().then(function (res) {
      if (!res.ok) return falhou((res.dados && typeof res.dados.erro === "string" && res.dados.erro.slice(0, 200)) || "Não consegui enviar agora. Tente de novo em instantes.");
      var bot = res.dados.modo === "bot", link = linkSeguro(res.dados.link);
      var copia = bot || !navigator.clipboard ? Promise.resolve(false)
        : navigator.clipboard.writeText(res.texto).then(function () { return true; }, function () { return false; });
      return copia.then(function (copiou) {
        gavetaPe.textContent = "";
        var ok = criar("div", "v3-gaveta-ok");
        ok.tabIndex = -1;
        var b = criar("b");
        b.textContent = bot ? "Pronto! Seu ticket foi aberto no Discord." : "Enviamos a sua lista para o atendimento da NFT-SE!";
        var p = criar("p");
        p.textContent = bot ? "A equipe vai te responder por lá." :
          "Agora é só abrir um ticket no Discord" + (copiou ? " e colar a lista (ela já está copiada)." : " e colar a lista abaixo.");
        ok.appendChild(b);
        ok.appendChild(p);
        if (!bot && !copiou) {
          var area = criar("textarea", "v3-gaveta-lista-texto");
          area.readOnly = true;
          area.rows = 5;
          area.value = res.texto;
          area.setAttribute("aria-label", "Lista de itens para colar no ticket");
          ok.appendChild(area);
        }
        gavetaPe.appendChild(ok);
        if (link) {
          var ir = criar("a", "v3-botao");
          ir.href = link;
          ir.target = "_blank";
          ir.rel = "noopener";
          ir.textContent = bot ? "Ir para o ticket" : "Abrir o canal de tickets";
          gavetaPe.appendChild(ir);
        }
        ok.focus({ preventScroll: true });
        anunciar(b.textContent + " " + p.textContent);
      });
    }).catch(function () { falhou("Não consegui enviar agora. Tente de novo em instantes."); });
  }

  // Aviso curto ao adicionar pelo "+" (a gaveta não abre sozinha: quem escolhe vários itens segue em frente)
  var aviso = criar("div", "v3-aviso");
  aviso.setAttribute("role", "status");
  aviso.hidden = true;
  var avisoTexto = criar("span");
  var avisoVer = criar("button", "v3-aviso-ver");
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
  aviso.addEventListener("pointerenter", function () { clearTimeout(timerAviso); });
  aviso.addEventListener("pointerleave", function () { timerAviso = setTimeout(esconderAviso, 2500); });
  aviso.addEventListener("focusin", function () { clearTimeout(timerAviso); });
  aviso.addEventListener("focusout", function () { timerAviso = setTimeout(esconderAviso, 2500); });
  // chamado quando a área da conta muda (o catálogo atualiza o número da sacola)
  function sacolaMudou() {
    if (pendenteSacola && Date.now() - pendenteSacola.t < 8000) {
      var agora = v3Catalogo.naSacola(pendenteSacola.slug);
      if (agora !== pendenteSacola.tinha) {
        var it = v3Catalogo.item(pendenteSacola.slug), nomeIt = it ? it.pt : "Item";
        var n = v3Catalogo.sacola().length;
        avisar(agora ? nomeIt + " foi para a sacola (" + n + (n === 1 ? " item)" : " itens)") : nomeIt + " saiu da sacola", agora);
        pendenteSacola = null;
      }
    }
    if (!gaveta.hidden && !gaveta.contains(document.activeElement)) montarGaveta();
  }

  // ======================= 2/3. Menu lateral (computador) =======================
  // Sempre fechado (só os ícones). Abre ao clicar no ☰ (ou num espaço vazio da coluna), por cima da página,
  // e fecha sozinho quando o mouse sai, com Esc ou ao escolher um item. Os ícones funcionam com o menu fechado.
  var lateral = criar("nav", "v3-lateral");
  lateral.setAttribute("aria-label", "Menu principal");
  lateral.id = "v3Lateral";
  var abrirBtn = criar("button", "v3-lat-abrir", svg(ICONE.menu));
  abrirBtn.type = "button";
  abrirBtn.setAttribute("aria-expanded", "false");
  abrirBtn.setAttribute("aria-controls", "v3Lateral");
  abrirBtn.setAttribute("aria-label", "Abrir menu");
  var abrirTxt = criar("span", "v3-lat-txt");
  abrirTxt.textContent = "Menu";
  abrirBtn.appendChild(abrirTxt);
  lateral.appendChild(abrirBtn);
  var marcaTopo = topoInt.querySelector(".marca");
  if (MARCA_LATERAL && marcaTopo) {
    raiz.classList.add("v3-marca-lateral");
    var caixaMarca = criar("div", "v3-lat-marca");
    caixaMarca.appendChild(marcaTopo);   // a marca muda de lugar (o mesmo elemento, o mesmo clique)
    lateral.appendChild(caixaMarca);
  }
  var listaLat = criar("ul", "v3-lat-lista");
  function itemLat(classe, href, icone, rotulo, extra) {
    var li = criar("li");
    var a = criar("a", "v3-lat-link " + classe, svg(ICONE[icone]));
    a.href = href;
    a.title = rotulo;
    var t = criar("span", "v3-lat-txt");
    t.textContent = rotulo;
    a.appendChild(t);
    if (extra) a.appendChild(extra);
    li.appendChild(a);
    listaLat.appendChild(li);
    return { li: li, a: a };
  }
  var linkInicio = itemLat("v3-ir-inicio", URL_INICIO, "inicio", "Início").a;
  var seloEditor = criar("span", "v3-lat-selo");
  seloEditor.textContent = "Crie o seu";
  var linkEditor = itemLat("v3-lat-editor", "#editor", "editor", "Editor de Visuais", seloEditor).a;
  var grupoCat = itemLat("v3-ir-catalogo", URL_INICIO + "?catalogo", "catalogo", "Catálogo");
  var linkCat = grupoCat.a;
  var subCat = criar("ul", "v3-lat-sub");
  v3Catalogo.listaAbas().forEach(function (a) {
    var li = criar("li");
    var b = criar("button", "v3-lat-cat" + (a.tema ? " v3-lat-cat-tema" : ""));
    b.type = "button";
    b.dataset.cat = a.id;
    b.textContent = a.rotulo;
    li.appendChild(b);
    subCat.appendChild(li);
  });
  grupoCat.li.appendChild(subCat);
  var linksConta = [
    itemLat("", "#favoritos", "favoritos", "Favoritos").a,
    itemLat("", "#visuais", "visuais", "Meus visuais").a,
    itemLat("", "#cubos", "cubos", "Meus Cubos").a,
    itemLat("", "#recompensas", "caixas", "Caixas Misteriosas").a
  ];
  lateral.appendChild(listaLat);
  document.body.appendChild(lateral);

  function menuAberto() { return raiz.classList.contains("v3-lateral-aberta"); }
  function abrirMenu() {
    if (CELULAR.matches) return;
    raiz.classList.add("v3-lateral-aberta");
    abrirBtn.setAttribute("aria-expanded", "true");
    abrirBtn.setAttribute("aria-label", "Fechar menu");
  }
  var timerFechar = 0;
  function fecharMenu() {
    clearTimeout(timerFechar);
    if (!menuAberto()) return;
    raiz.classList.remove("v3-lateral-aberta");
    abrirBtn.setAttribute("aria-expanded", "false");
    abrirBtn.setAttribute("aria-label", "Abrir menu");
  }
  abrirBtn.addEventListener("click", function () { if (menuAberto()) fecharMenu(); else abrirMenu(); });
  // espaço vazio da coluna também abre
  lateral.addEventListener("click", function (e) {
    if (!menuAberto() && (e.target === lateral || e.target === listaLat)) abrirMenu();
  });
  // fecha quando o mouse sai (uma pausa curta para não fechar num tremido do mouse)
  lateral.addEventListener("pointerleave", function (e) {
    if (e.pointerType !== "mouse") return;
    clearTimeout(timerFechar);
    timerFechar = setTimeout(fecharMenu, 250);
  });
  lateral.addEventListener("pointerenter", function () { clearTimeout(timerFechar); });
  // teclado: o foco saiu do menu = fecha
  lateral.addEventListener("focusout", function (e) { if (!lateral.contains(e.relatedTarget)) fecharMenu(); });
  lateral.addEventListener("click", function (e) { if (e.target.closest("a")) setTimeout(fecharMenu, 0); });

  function marcarAtual() {
    var rota = rotaAtual(), cat = modoCatalogo(), inicio = rota === "" && !cat;
    function destacar(el, sim) { if (sim) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current"); }
    destacar(linkInicio, inicio);
    destacar(linkCat, cat);
    destacar(linkEditor, rota === "editor");
    linksConta.forEach(function (a) { destacar(a, rota !== "" && a.getAttribute("href") === "#" + rota); });
    var e = v3Catalogo.ler();
    subCat.querySelectorAll("button[data-cat]").forEach(function (b) {
      if (cat && e && b.dataset.cat === e.aba) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
  }
  // visitante: os itens da conta pedem login (o convite do catálogo explica)
  lateral.addEventListener("click", function (e) {
    var a = e.target.closest("a");
    if (!a || !v3Catalogo.visitante()) return;
    var h = a.getAttribute("href");
    if (h === "#favoritos" || h === "#visuais" || h === "#cubos" || h === "#recompensas") { e.preventDefault(); v3Catalogo.convite(h === "#favoritos" ? "favoritos" : "padrao"); }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (!gaveta.hidden) fecharSacola(true);
    else if (menuAberto()) { fecharMenu(); abrirBtn.focus(); }
  });
  // Foco preso dentro da gaveta: Tab e Shift+Tab dão a volta lá dentro.
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Tab" || gaveta.hidden) return;
    var focaveis = [].slice.call(gaveta.querySelectorAll('a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])'))
      .filter(function (x) { return x.getClientRects().length > 0; });
    if (!focaveis.length) return;
    var primeiro = focaveis[0], ultimo = focaveis[focaveis.length - 1], ativo = document.activeElement;
    if (!gaveta.contains(ativo)) { e.preventDefault(); primeiro.focus(); }
    else if (e.shiftKey && (ativo === primeiro || ativo === gavetaTitulo)) { e.preventDefault(); ultimo.focus(); }
    else if (!e.shiftKey && ativo === ultimo) { e.preventDefault(); primeiro.focus(); }
  });

  // ---------- acompanha a área da conta (o catálogo redesenha ela) ----------
  var auth = document.getElementById("authArea");
  function acompanharConta() { acompanharSino(); sacolaMudou(); }
  if (auth) new MutationObserver(acompanharConta).observe(auth, { childList: true, subtree: true, characterData: true });

  // Arruma a tela depois de cada render() do catálogo. As mudanças feitas aqui são descartadas (takeRecords),
  // senão o observador se chamaria de novo para sempre.
  var obsApp = new MutationObserver(function () {
    arrumarVoltar(); arrumarInicio(); arrumarColecao(); aplicarModo(); gravarFiltros(); atualizarTopo();
    obsApp.takeRecords();
  });
  obsApp.observe(app, { childList: true, subtree: true });

  // ---------- começo ----------
  if (lerFiltros()) v3Catalogo.desenhar();
  arrumarVoltar();
  arrumarInicio();
  arrumarColecao();
  aplicarModo();
  gravarFiltros();
  acompanharConta();
  atualizarTopo();
})();
