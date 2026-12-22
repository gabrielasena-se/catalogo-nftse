# Segurança e proteção de dados — NFT-SE

Atualizado em 09/12/2026. É a referência do skill `.claude/skills/seguranca`. Quem mudar uma
regra, aceitar um risco ou fechar uma pendência registra aqui.

## 1. Como o padrão funciona

| Peça | Papel |
|---|---|
| `.claude/skills/seguranca/SKILL.md` | Roteiro que o Claude segue em toda tarefa |
| `.claude/settings.json` (ganchos) | `UserPromptSubmit` lembra o padrão a cada pedido; `Stop` roda o verificador e não deixa o Claude encerrar com item reprovado |
| `npm run seguranca` (`scripts/seguranca/verificar.mjs`) | Cabeçalhos/CSP, CVEs (`npm audit`), segredos, rotas sem login, padrões de XSS/injeção, regras de pagamento, LGPD e testes |
| `tests/seguranca.test.js` | Casos de ataque: webhook forjado, limite por IP, slugs maliciosos, imagem `javascript:` etc. |
| `scripts/seguranca/rotas-publicas.json` | Inventário das entradas sem login e a proteção de cada uma |
| `.github/workflows/seguranca.yml` | Mesmo verificador em todo push/PR e toda segunda-feira (CVEs novas) |

## 2. Auditoria de 09/12/2026: achados e situação

| # | Severidade | Achado | Situação |
|---|---|---|---|
| 1 | Crítica | `cross-spawn` 7.0.6 (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f) e `zod` <4.6.6 (GHSA-mrhx-c7xc-m3w5), via `@vercel/functions` | **Corrigido:** `npm audit fix`. `@vercel/functions` foi para 3.12.2 e o audit não acusa nenhuma vulnerabilidade |
| 2 | Alta | Webhook do Mercado Pago sem conferência de assinatura: qualquer pessoa fazia o site consultar a API do MP e o Redis (amplificação/DoS) | **Corrigido no código:** HMAC `x-signature` com `timingSafeEqual`, resposta 401 e limite por IP enquanto a chave não existir. **Falta configurar `MP_WEBHOOK_SECRET` (seção 6)** |
| 3 | Média | XSS armazenado: o `img` de item cadastrado pelo admin entrava num `onerror='…'` com aspas simples (`esc()` não escapa `'`). Executaria em todos os visitantes | **Corrigido:** servidor só aceita `https://` ou `/`; handlers usam `data-fallback`; o verificador proíbe `on…="${…}"` |
| 4 | Média | `api/favoritos.js` aceitava qualquer texto como slug: vira campo do hash global `contagens` (crescimento sem limite, lixo no ranking) | **Corrigido:** formato `^[a-z0-9-]{1,80}$` |
| 5 | Média | Rotas sem login gravando no Redis sem limite (`/api/registro` prévia, início do login com `state`) | **Corrigido:** `lib/limite.js` (30/min e 20/min por IP) |
| 6 | Baixa | Senha antiga de admin comparada com `===` (ataque de tempo) | **Corrigido:** `timingSafeEqual` |
| 7 | Baixa | `api/catalogo.js` (admin) gravava `pt/en/desc/peca` sem limite e slug sem formato (`__proto__`) | **Corrigido** |
| 8 | Baixa | `/api/figuredata` devolvia a mensagem interna do erro | **Corrigido** |
| 9 | Baixa | `/api/habbo` sem limite no tamanho do nick | **Corrigido** |
| 10 | Bug | Regex `-d{1,6}` sem a barra em `favoritos.js` (ocultar peça sempre dava 400) e `admin.js` (figura do quarto sempre descartada) | **Corrigido:** as duas funções voltam a funcionar |
| 11 | Média | Token de sessão chega por `/?token=` e fica no `localStorage`: um XSS rouba a sessão | **Aceito por ora:** a URL é limpa na hora e o `Referrer-Policy` está ativo. Plano: cookie `HttpOnly; Secure; SameSite=Lax` |
| 12 | Média | CSP com `'unsafe-inline'` em `script-src` | **Aceito por ora** (seção 4) |
| 13 | — | Sem cabeçalhos de segurança | **Corrigido:** CSP, HSTS, nosniff, X-Frame-Options, Referrer-Policy, COOP e Permissions-Policy |

### SQL Injection
O projeto **não usa SQL**. O banco é o Upstash Redis pela API REST, e cada comando vai como array
JSON (`["SET", chave, valor]`), então não há como "fechar aspas" e injetar outro comando. O risco
equivalente é dado do usuário virar **chave ou campo**. Todas as rotas foram revisadas: as chaves
usam `sessao.discordUserId` (do servidor) e IDs validados por regex. A única falha (favoritos) foi
corrigida. A regra continua no skill (seção 3) e o verificador barra `redis(…${req.…})`.

### XSS
Foram revisados os 133 pontos de `innerHTML` do catálogo. Dado de membro ou visitante (nome de
visual, nick, depoimentos, log de páginas, perfil do Habbo, hash da URL, avisos) sempre passa por
`esc()` ou `textContent`. Os dois casos exploráveis vinham de dado gravado pelo admin (achado 3).

## 3. DDoS e abuso de requisições

Entradas sem login (detalhes em `scripts/seguranca/rotas-publicas.json`):

| Rota | Custo por chamada | Proteção hoje |
|---|---|---|
| `GET /api/app?visitante=1` | HTML de ~1 MB + 3–4 comandos no Redis | memória (5–10 min); **falta regra no Firewall** |
| `POST /api/sessao/recompensas` | 3+ leituras no Redis | **falta regra no Firewall** |
| `POST /api/sacola?webhook=mp` | 1 chamada ao MP + Redis | assinatura HMAC (com a chave) ou passe do robô (60/min/IP), senão 60/min/IP |
| `POST /api/registro` (prévia) | 4 comandos no Redis | 30/min/IP + consentimento |
| `GET /api/login-discord` | 1 gravação no Redis | 20/min/IP |
| `GET /api/catalogo?publico=1` | Redis | cache de CDN 120 s |
| `POST /api/discord` | — | assinatura Ed25519 antes de tudo |
| Rotas com login e token inventado | 1 leitura no Redis | nenhuma: **coberto pela regra geral do Firewall** |

O Upstash cobra por comando, então o risco real é **"negação de carteira"**, não só a queda do site.
O limite no código é a segunda linha de defesa. A primeira é o **Firewall da Vercel**, que barra
antes de a função rodar. Regras sugeridas (Vercel → projeto → Firewall → Add Rule → Rate Limit, por IP):

1. `/api/app` com query `visitante`: 30 requisições / 60 s → bloquear por 5 min.
2. `/api/sessao/recompensas`: 30 / 60 s.
3. Qualquer `/api/*`: 300 / 60 s (regra geral; um usuário real fica bem abaixo disso).
4. Ligar o **Attack Challenge Mode** só durante um ataque, porque ele desafia todos os visitantes.

## 4. CSP

Configurada em `vercel.json`. Ela vale também para o catálogo, porque `public/index.html` monta a
página com `document.write` e a política da página de entrada continua valendo.

```
default-src 'self';
script-src 'self' 'unsafe-inline';
style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
font-src 'self' data: https://fonts.gstatic.com;
img-src 'self' data: blob: https:;               imagens de itens vêm de vários hosts do Habbo/admin
media-src 'self' data: blob:;
connect-src 'self' https://economia.awesomeapi.com.br https://www.habbo.com.br
            https://images.habbo.com https://nft-tokens.habbo.com;
worker-src 'self' blob:;
frame-src 'none'; object-src 'none'; base-uri 'self';
form-action 'self' https://www.mercadopago.com.br;
frame-ancestors 'none'; upgrade-insecure-requests
```

**Antes de publicar em produção:** teste no deploy de pré-visualização. Abra, com o console do
navegador aberto procurando "Refused to…": a prévia deslogada, o login, o editor de visuais
(inclusive "Baixar PNG" e a busca por nick), a página de um mobi animado, a sacola com um Pix de
teste, o cartão (redirecionamento ao Mercado Pago), a calculadora (cotação do dólar) e o painel de admin.

**Plano para tirar o `'unsafe-inline'` de `script-src`** (refatoração média):
1. Trocar os 14 `onerror="…"` por um único `document.addEventListener("error", …, true)` que leia `data-*`.
2. Mover o script principal de `privado/catalogo.html` para um `.js` estático e passar os dados da
   sessão em `<script type="application/json" id="dados">`.
3. Fazer o mesmo com `public/index.html` e a barra de manutenção de `api/app.js`.
4. Trocar para `script-src 'self'` e rodar a bateria de testes do parágrafo anterior.

**Se adotar o Payment Brick / SDK JS do Mercado Pago** (cartão dentro do site): acrescentar
`https://sdk.mercadopago.com` e `https://http2.mlstatic.com` em `script-src`; `https://api.mercadopago.com`
e `https://api.mercadolibre.com` em `connect-src`; e `https://www.mercadopago.com.br` em `frame-src`.
Confira a lista na documentação do Mercado Pago na época.

## 5. LGPD: cookies e políticas

- Aviso de cookies: `public/consentimento.js` (no catálogo e nas páginas das políticas).
  Categorias: **Necessários** (sempre) e **Estatísticas** (opcional; hoje só `nftse_visitante`, do funil).
- **Impacto:** o funil da prévia no painel passa a contar só quem aceitou estatísticas, então os números vão cair.
- Políticas: `public/privacidade.html` e `public/cookies.html`, com o inventário real do que o código trata.

## 6. Pendências que dependem de ação humana

1. **`MP_WEBHOOK_SECRET`:** Mercado Pago → Suas integrações → Site NFT-SE → Webhooks → copiar a
   "Assinatura secreta" (uma para Teste e outra para Produção) → criar a variável na Vercel → Redeploy.
   Está nos Passos 1 e 3 de `ROTEIRO-PRODUCAO.md`. O robô de conferência (`scripts/pix-conferir.mjs`) não tem a
   assinatura: desde 16/12/2026 ele entra com um passe de uso único (`mp:passe:<64 hex>` no Redis, 60 s, preso
   ao pedido, lido com GETDEL). Antes disso, ligar a chave fazia o site recusar o robô com 401.
2. **Identificação na Política de Privacidade — risco aceito em 09/12/2026.** Por decisão de quem
   cuida do projeto, a política identifica só "NFT-SE" e o e-mail `contato@nft-se.com`, sem nome ou
   razão social, CPF/CNPJ e endereço. Riscos registrados: falta de transparência (LGPD arts. 6º, VI,
   e 9º, que pode tornar questionável o consentimento de estatísticas, art. 9º, § 1º); descumprimento
   do Decreto 7.962/2013, art. 2º (identificação do vendedor em comércio eletrônico), sujeito a
   Procon/CDC; e defesa mais fraca em estornos de cartão. Para reverter, incluir os dados na seção 1 e
   no rodapé do catálogo. Recomendado: **revisão por advogado(a)**.
3. **Firewall da Vercel:** criar as regras da seção 3.
4. **Guarda de logs de acesso por 6 meses (Marco Civil, art. 15):** os logs da Vercel não ficam tanto
   tempo no plano atual. Configure um *Log Drain* ou ajuste a política.
5. **Avisos de navegação no Discord:** cada página aberta por um membro vira mensagem num canal da
   equipe. Está declarado na política como legítimo interesse, mas vale avaliar se é necessário
   (princípio da necessidade, art. 6º, III). Uma alternativa é avisar só a entrada no site.
6. **Pagador no Mercado Pago:** em produção vai `cliente-<ID do Discord>@nft-se.com`. Para antifraude
   e para o comprovante, o Mercado Pago recomenda o e-mail real. Se for coletado, atualizar a política.
7. **Google Fonts:** baixar as fontes para `/public` elimina o envio do IP ao Google e simplifica a CSP.
8. **Menores de idade:** a política (v8, 22/12/2026) diz que o site e as compras são só para maiores de 18 anos. Avalie
   uma caixa de confirmação no checkout.
9. **Senha antiga de admin (`ADMIN_SECRET`):** apagar a variável quando todos usarem o cargo do Discord.

## 7. Teste na produção (nft-se.com), 09/12/2026

Testes externos, sem login, não destrutivos (~120 requisições, sem pagamento e sem dados de teste no banco).

**Passou:**
- HTTP redireciona para HTTPS (308).
- CSP, HSTS, X-Frame-Options, nosniff, Referrer-Policy e Permissions-Policy presentes.
- Nenhum arquivo interno exposto: `.env`, `.git`, `package.json`, `privado/`, `lib/`, `docs/`, `.claude/`, `api/_*` (todos 404).
- Todas as rotas com login recusam sem token e com token inventado (401). A senha antiga de admin sozinha não passa.
- CORS fechado: nenhuma origem externa é liberada. TRACE é recusado.
- `/api/discord` recusa requisição sem assinatura Ed25519 (401).
- Entradas maliciosas recusadas (path traversal em `salaimg`, eventos inválidos no funil, JSON quebrado sem stack).
- O login não tem open redirect, e um `state` inventado é recusado.
- Rotas públicas (`catalogo?publico=1`, `sessao/recompensas`) não trazem ID do Discord, e-mail nem carteira.
- Caixas Misteriosas: sorteio no servidor com `crypto.randomInt`, cartas só reveladas depois da escolha, trava contra gasto duplo.
- Limite por IP do login: 24 acessos em 4 s resultaram em 20 aceitos e 4 barrados.

**Achados:**
| Severidade | Achado | Ação |
|---|---|---|
| Alta | `nft-se.com` **sem registro MX**: `contato@nft-se.com` (canal da Política de Privacidade) não recebe e-mail | Configurar recebimento de e-mail no DNS |
| Alta | Sem **SPF** e sem **DMARC**: qualquer pessoa manda e-mail como `@nft-se.com` (phishing de pagamento) | Publicar SPF e DMARC |
| Alta | Webhook do Mercado Pago aceita aviso **sem assinatura** (sem `MP_WEBHOOK_SECRET`) e consulta a API do MP a cada aviso; o limite de 60/min/IP só reduz | Criar `MP_WEBHOOK_SECRET` na Vercel |
| Média | `www.nft-se.com` serve o site (200) em vez de redirecionar: segunda origem, com login e armazenamento separados | Redirecionar www → nft-se.com em Vercel → Domains |
| Média | Rotas públicas pesadas ainda sem regra no Firewall da Vercel (seção 3) | Criar as regras |
| Info | `Server: Vercel` e `X-Vercel-Id` revelam a hospedagem | Não controlável na Vercel; sem impacto relevante |
