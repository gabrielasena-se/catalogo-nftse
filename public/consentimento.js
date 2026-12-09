/* AVISO DE COOKIES E CONSENTIMENTO (LGPD)
 *
 * O site não grava cookies próprios; usa o armazenamento do navegador (localStorage e
 * sessionStorage), que a lei trata do mesmo jeito. Categorias (veja /cookies.html):
 *   necessarios   sempre ligados: sessão do login, sacola, preferências da tela, a própria escolha
 *   estatisticas  opcional: número aleatório que conta visitantes da prévia (funil do painel)
 *
 * A escolha fica em localStorage "nftse_consentimento" = { v, estatisticas, data }.
 * Mudou a política de um jeito que exige novo aceite? Suba VERSAO: o aviso aparece de novo.
 *
 * Para o resto do site:
 *   NFTSE_CONSENTIMENTO.permitido("estatisticas")  -> true | false
 *   NFTSE_CONSENTIMENTO.abrir()                     -> abre as preferências (link "Preferências de cookies")
 *   evento "nftse:consentimento" no window quando a pessoa escolhe
 *
 * Sem HTML montado com texto vindo de fora: tudo por createElement/textContent (CSP e XSS).
 */
(function () {
  "use strict";
  if (window.NFTSE_CONSENTIMENTO) return;

  var VERSAO = 1;
  var CHAVE = "nftse_consentimento";
  var OPCIONAIS_LOCAIS = { estatisticas: ["nftse_visitante"] };

  function ler() {
    try {
      var c = JSON.parse(localStorage.getItem(CHAVE) || "null");
      return c && c.v === VERSAO ? c : null;
    } catch (e) { return null; }
  }

  function gravar(estatisticas) {
    var c = { v: VERSAO, estatisticas: !!estatisticas, data: new Date().toISOString() };
    try { localStorage.setItem(CHAVE, JSON.stringify(c)); } catch (e) {}
    // recusou: apaga o que a categoria já tinha guardado
    if (!c.estatisticas) OPCIONAIS_LOCAIS.estatisticas.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
    try { window.dispatchEvent(new CustomEvent("nftse:consentimento", { detail: c })); } catch (e) {}
    return c;
  }

  function permitido(categoria) {
    if (categoria === "necessarios") return true;
    var c = ler();
    return !!(c && c[categoria] === true);
  }

  // ---------- interface ----------
  var CSS =
    "#nftseCookies{position:fixed;left:16px;right:16px;bottom:16px;z-index:2147483000;max-width:760px;margin:0 auto;" +
    "background:#1b1638;color:#e8e4f7;border:1px solid #3d3470;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.5);" +
    "font:14px/1.5 'Nunito Sans',-apple-system,'Segoe UI',sans-serif;padding:16px 18px}" +
    "#nftseCookies h2{margin:0 0 6px;font-size:16px;color:#fff}" +
    "#nftseCookies p{margin:0 0 12px}" +
    "#nftseCookies a{color:#7fd8ff}" +
    "#nftseCookies .nc-botoes{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}" +
    "#nftseCookies button{font:700 13px 'Nunito Sans',sans-serif;border-radius:999px;padding:9px 16px;cursor:pointer;border:1px solid #5b4fa0;background:transparent;color:#fff}" +
    "#nftseCookies button.nc-pri{background:linear-gradient(90deg,#3fd8ff,#7aaef2);color:#0b1530;border:0}" +
    "#nftseCookies button:focus-visible{outline:2px solid #fff;outline-offset:2px}" +
    "#nftseCookies .nc-cat{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-top:1px solid #2e2858}" +
    "#nftseCookies .nc-cat input{margin-top:4px;width:18px;height:18px}" +
    "#nftseCookies .nc-cat b{color:#fff}" +
    "#nftseCookies .nc-cat small{display:block;color:#b9b2d6}";

  var caixa = null;

  function el(tag, props, filhos) {
    var e = document.createElement(tag);
    if (props) for (var k in props) {
      if (k === "texto") e.textContent = props[k];
      else if (k === "classe") e.className = props[k];
      else e.setAttribute(k, props[k]);
    }
    (filhos || []).forEach(function (f) { e.appendChild(typeof f === "string" ? document.createTextNode(f) : f); });
    return e;
  }

  function fechar() { if (caixa) { caixa.remove(); caixa = null; } }

  function montar(detalhes) {
    fechar();
    if (!document.getElementById("nftseCookiesCss")) {
      var st = el("style", { id: "nftseCookiesCss" }); st.textContent = CSS; document.head.appendChild(st);
    }
    var atual = ler();
    caixa = el("section", { id: "nftseCookies", role: "dialog", "aria-live": "polite", "aria-label": "Aviso de cookies" });
    caixa.appendChild(el("h2", { texto: "Cookies e privacidade" }));
    caixa.appendChild(el("p", null, [
      "Usamos o armazenamento do seu navegador para o site funcionar (login, sacola e preferências) e, se você permitir, para contar visitas de forma anônima. Saiba mais na ",
      el("a", { href: "/cookies.html", texto: "Política de Cookies" }),
      " e na ",
      el("a", { href: "/privacidade.html", texto: "Política de Privacidade" }),
      "."
    ]));

    var chkEst = null;
    if (detalhes) {
      var necess = el("input", { type: "checkbox", id: "ncNec", checked: "", disabled: "" });
      caixa.appendChild(el("label", { classe: "nc-cat", for: "ncNec" }, [necess, el("span", null, [
        el("b", { texto: "Necessários (sempre ligados)" }),
        el("small", { texto: "Sessão do login com o Discord, sacola, quantidade dos itens, preferências da tela e esta escolha. Sem eles o site não funciona." })
      ])]));
      chkEst = el("input", { type: "checkbox", id: "ncEst" });
      if (atual && atual.estatisticas) chkEst.checked = true;
      caixa.appendChild(el("label", { classe: "nc-cat", for: "ncEst" }, [chkEst, el("span", null, [
        el("b", { texto: "Estatísticas" }),
        el("small", { texto: "Um número aleatório, sem ligação com o seu nome, para contarmos quantas pessoas abrem a prévia do catálogo e quantas entram. Guardado por até 70 dias." })
      ])]));
    }

    var botoes = el("div", { classe: "nc-botoes" });
    var recusar = el("button", { type: "button", texto: "Só os necessários" });
    recusar.onclick = function () { gravar(false); fechar(); };
    botoes.appendChild(recusar);
    if (detalhes) {
      var salvar = el("button", { type: "button", texto: "Salvar escolhas" });
      salvar.onclick = function () { gravar(chkEst && chkEst.checked); fechar(); };
      botoes.appendChild(salvar);
    } else {
      var pers = el("button", { type: "button", texto: "Personalizar" });
      pers.onclick = function () { montar(true); };
      botoes.appendChild(pers);
    }
    var aceitar = el("button", { type: "button", classe: "nc-pri", texto: "Aceitar todos" });
    aceitar.onclick = function () { gravar(true); fechar(); };
    botoes.appendChild(aceitar);
    caixa.appendChild(botoes);

    document.body.appendChild(caixa);
  }

  function iniciar() {
    // links "Preferências de cookies" em qualquer página
    document.addEventListener("click", function (ev) {
      var a = ev.target && ev.target.closest && ev.target.closest("[data-preferencias-cookies]");
      if (a) { ev.preventDefault(); montar(true); }
    });
    if (!ler()) montar(false);
  }

  window.NFTSE_CONSENTIMENTO = { permitido: permitido, abrir: function () { montar(true); }, versao: VERSAO };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
