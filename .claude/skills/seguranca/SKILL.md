---
name: seguranca
description: Padrão obrigatório de segurança da informação e proteção de dados (LGPD) do site NFT-SE. Use em TODA tarefa que crie, altere ou revise código, configuração, dependências, rotas da API, páginas, pagamento (Mercado Pago), cookies/armazenamento no navegador ou dados pessoais, e antes de dizer que qualquer entrega está pronta. Também quando pedirem auditoria, CSP, XSS, injeção, DDoS, CVE, política de privacidade ou de cookies.
---

# Segurança e proteção de dados — padrão de entrega NFT-SE

Este projeto recebe pagamentos (Pix e cartão, pelo Mercado Pago) e guarda dados pessoais
(ID do Discord, nick, IP, carteira, pedidos). Nenhuma entrega está pronta sem passar por aqui.
O gancho `Stop` em `.claude/settings.json` roda o verificador automaticamente. Mesmo assim,
siga o roteiro e cite o resultado na resposta final.

Referências: `docs/seguranca.md` (achados, decisões e pendências), `scripts/seguranca/verificar.mjs`
(o verificador), `scripts/seguranca/rotas-publicas.json` (inventário das rotas sem login) e
`tests/seguranca.test.js` (casos de ataque).

## 1. Antes de mexer: classifique a mudança

| Se a mudança toca… | Leia/verifique também |
|---|---|
| `api/*.js`, `lib/*.js` | seções 2, 3 e 4 |
| `privado/catalogo.html`, `public/*` | seções 3 e 6 |
| pagamento: `api/sacola.js`, `lib/pix.js`, `lib/precos.js` | seção 5 (inteira) |
| `package.json` ou lockfile | seção 7 |
| dados novos de pessoas, `localStorage`/`sessionStorage`, serviço de terceiros | seção 6 (LGPD) |
| `vercel.json`, origem externa nova (script, fonte, API, imagem) | seção 8 (CSP) |

## 2. Rotas da API (autenticação, autorização e abuso)

- Toda rota exige `exigirSessao` (membro) ou `exigirAdmin` (equipe). Rota ou ramo **sem login**
  só pode existir registrado em `scripts/seguranca/rotas-publicas.json`, com motivo e proteção.
- Rota aberta que grava no Redis, chama API externa ou faz trabalho pesado precisa de
  `dentroDoLimite(req, "<rota>", { max, segundos })` (`lib/limite.js`) e, se for de alto volume,
  de uma regra no Firewall da Vercel (veja `docs/seguranca.md`).
- Recurso de uma pessoa: a dona é sempre `sessao.discordUserId`, **nunca** um ID vindo do corpo.
  Ao ler por ID (pedido, visual), confira se pertence à sessão (veja `statusPedidoPix`).
- Ação de admin: confira o cargo no servidor; esconder um botão na tela não protege nada.
- O limite da Vercel é de 12 funções em `api/`: rota nova entra como `acao` de uma existente.
- Erros não devolvem `e.message`, stack nem resposta de terceiros ao navegador. Use `console.error`.

## 3. Injeção (o "SQL Injection" deste projeto) e XSS

Não há SQL: o banco é o Redis (Upstash REST), e cada comando vai como array JSON. Por isso não
existe injeção de comando, mas existe **injeção em chave e em estrutura**:
- Todo dado do usuário que vira parte de chave, campo de hash ou membro de conjunto precisa de
  formato fixo antes: slug `^[a-z0-9-]{1,80}$`, ID do Discord `^\d{5,25}$`, pedido
  `^P[0-9a-z]{6,30}$`, carteira `^0x[0-9a-fA-F]{40}$`. Barre também `__proto__` e `constructor`.
- Limite tamanho e quantidade de tudo (textos com `.slice`, listas com `.slice(0, N)`, conjuntos com `SCARD`).
- Regex: confira o escape (`\d`, `\.`). Já houve `-d{1,6}` no lugar de `-\d{1,6}`.
- Se um dia entrar um banco SQL, use **só** consultas parametrizadas, nunca concatenação.

XSS no catálogo (`privado/catalogo.html`):
- Todo dado vindo de API, URL, storage ou admin entra no HTML por `esc()` ou por `textContent`.
- `esc()` **não** escapa aspas simples: nunca coloque `${…}` dentro de atributo com aspas
  simples nem dentro de `on…="…"`. Guarde o valor em `data-*` e leia `this.dataset`.
- URLs vindas de dados (`href`, `src`) só aceitam `https://` ou caminho `/…`, validados também no servidor.
- Proibido: `eval`, `new Function`, `setTimeout("texto")`, `document.write` (exceção: `public/index.html`).
- JSON embutido em `<script>` precisa de `.replace(/</g, "\\u003c")` (veja `api/app.js`).

## 4. Sessão e segredos

- Token de sessão: compare e revogue pelo `lib/bot/catalogo/repo.js`, e nunca registre o token em log.
- Senhas e assinaturas: compare com `timingSafeEqual` (veja `api/_admin.js` e `lib/pix.js`).
- Segredos ficam **só** nas variáveis de ambiente da Vercel e nos Secrets do GitHub. Nunca vão
  para o código, o chat, o Discord, os logs ou o `.env` versionado. O verificador procura tokens
  do Mercado Pago e do Discord, chaves privadas e URLs de webhook.

## 5. Pagamento (Mercado Pago) — regras inegociáveis

1. **O preço é calculado no servidor** (`lerPrecos`). Valor, desconto ou total vindos do navegador são ignorados.
2. **Dado de cartão nunca passa pelo nosso servidor.** Cartão só no Checkout Pro (redirecionamento)
   ou, no futuro, pelos Bricks/SDK oficiais, que tokenizam no navegador. Se adotar Bricks, atualize
   a CSP (seção 8) e a Política de Cookies.
3. **O webhook confere a assinatura** (`assinaturaWebhookValida`, HMAC-SHA256 com `MP_WEBHOOK_SECRET`)
   e **reconsulta** o pedido no Mercado Pago. Aviso nenhum libera item sozinho.
4. Pago a menos fica como `"conferir"`, não é liberado. Efeitos do pagamento (ticket, Cubos,
   Finanças) acontecem uma vez só (`SET NX`).
5. Toda criação de cobrança usa `X-Idempotency-Key`.
6. Modo teste (`MP_PRODUCAO` ausente) nunca pode ficar visível para todos, e o produção nunca pode
   ser ligado sem o roteiro de `ROTEIRO-PRODUCAO.md`.
7. Mudou algo aqui? Acrescente o caso de ataque em `tests/seguranca.test.js`.

## 6. LGPD: dados pessoais, cookies e políticas

- Dado pessoal novo (o que é, para quê, por quanto tempo, com quem é compartilhado) ⇒ atualize
  `public/privacidade.html` (tabela da seção 2 e prazos da seção 6).
- Chave nova em `localStorage`/`sessionStorage` ⇒ liste em `public/cookies.html` e classifique:
  - **necessário** (sem isso o serviço pedido não funciona): pode gravar direto;
  - **estatística, marketing ou rastreamento**: só depois de `NFTSE_CONSENTIMENTO.permitido("estatisticas")`
    (ou de uma categoria nova em `public/consentimento.js`, subindo a `VERSAO`).
- Serviço de terceiros novo (script, pixel, API, fonte) ⇒ seção 4 da Política de Privacidade,
  seção 2 da Política de Cookies e CSP.
- Mudança relevante nas políticas ⇒ suba "Versão" e a data no topo da página. Se a mudança exigir
  novo aceite, suba `VERSAO` em `consentimento.js`.
- Minimização: não guarde o que não vai usar, e todo dado novo no Redis precisa de prazo (`EX`).

## 7. Dependências e CVE

- `npm audit --omit=dev` sem nenhuma vulnerabilidade **alta ou crítica**. O verificador reprova se houver.
- Antes de adicionar um pacote, confira se é mantido, quem publica e quantos downloads tem.
  Prefira não adicionar nada.
- Correção: `npm audit fix` (sem `--force`, salvo decisão explícita), depois `npm test`.

## 8. CSP e cabeçalhos (`vercel.json`)

- Origem nova vai na diretiva **mínima** (ex.: só `connect-src https://api.exemplo.com`).
  Nunca use `*`, `https:` ou `data:` em `script-src`, `connect-src`, `frame-src` ou `form-action`.
  (`img-src https:` é aceito, por causa das imagens dos itens.)
- Proibido `'unsafe-eval'`. O `'unsafe-inline'` em `script-src` é dívida conhecida: não crie
  script inline novo nem `on…=` novo. Prefira `addEventListener` (plano em `docs/seguranca.md`).
- Mudou a CSP? Teste no deploy de pré-visualização da Vercel: abra o catálogo deslogado e logado,
  o editor de visuais, a sacola, um Pix de teste e o painel de admin, com o console do navegador
  aberto, procurando "Refused to…".

## 9. Portão de entrega (obrigatório antes de dizer "pronto")

```
npm run seguranca        # tudo: cabeçalhos, CVE, segredos, rotas, padrões, pagamento, LGPD e testes
npm test                 # suíte completa
```

Na resposta final, informe:
1. resultado do `npm run seguranca` (APROVADO ou REPROVADO e os avisos);
2. riscos que a mudança cria ou fecha, e testes de ataque acrescentados;
3. o que depende de ação humana (variável na Vercel, regra no Firewall, texto jurídico).

Se o verificador reprovar, corrija. Não contorne: não afrouxe a regra, não adicione exceção e não
desligue o gancho. Uma regra só muda com o pedido explícito de quem cuida do projeto, e a mudança
fica registrada em `docs/seguranca.md`.
