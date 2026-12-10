---
name: ux-acessibilidade
description: Padrão obrigatório de experiência do usuário, acessibilidade (WCAG 2.2 AA) e design system da v2 do NFT-SE (/v2/, public/v2/). Use em TODA tarefa que crie ou altere interface da v2 (ds.css, sidebar.css, sidebar.js, design-system.html), ou que mude no catálogo algo que aparece na v2. Use também quando pedirem revisão de UX, acessibilidade, contraste, design system, tokens, componentes ou documentação do design system, e antes de dizer que uma entrega visual da v2 está pronta.
---

# UX, acessibilidade e design system — padrão de entrega da v2

A v2 é uma proposta nova de interface: bonita, mas funcional e intuitiva. Toda mudança visual passa pelo design
system. Isso vale para token novo, componente novo ou ajuste de componente: depois da mudança, a documentação viva
precisa estar em dia e o verificador precisa aprovar.

O gancho `Stop` (`.claude/hooks/portao-ux.mjs`) roda o verificador sozinho quando algo em `public/v2/` muda. Mesmo
assim, siga o roteiro e cite o resultado na resposta final.

**Referências:**

| Arquivo | O que é |
|---|---|
| `public/v2/ds.css` | Os tokens (bloco `html.v2{}`) e os componentes (cabeçalhos `/* C<n>. … */`). |
| `public/v2/design-system.html` | A documentação viva. A parte "Referência gerada" é montada pelo `npm run ux:doc`. |
| `scripts/ux/verificar.mjs` | O verificador. |
| `docs/ux.md` | Achados, decisões e pendências, com a análise geral do fluxo. |
| `scripts/v2-gerar-achatamento.mjs` | Gera a lista de sombras e bordas herdadas do catálogo que a v2 desliga. |

## 1. Princípios (o "porquê" de cada regra)

1. **Identidade mantida:** céu azul-marinho, ciano de ação e roxo de destaque. Sora nos títulos, Nunito Sans no texto
   e nos rótulos, Orbitron só na marca.
2. **Plano:** a hierarquia vem do tom da superfície (`--ds-fundo` → `--ds-sup-0..3`). Sombra só no que flutua (menus,
   folhas, modais, avisos). Borda só em campo e separador.
3. **Um comportamento por papel:** todo botão primário, chip, card e campo reage igual ao hover, ao foco, ao toque e
   ao desabilitado.
4. **Calmo e estável:** nada se move sob o cursor. Hover muda cor, tom ou contorno, nunca posição nem tamanho. Sem
   brilho e sem pulo.
5. **Uma forma só:** tudo que se toca tem cantos de 12 px (`--ds-raio-m`), e os pequenos usam 8 px. Círculo só para
   foto de perfil, cápsula só para contador.
6. **Dedão primeiro:** no celular, as ações principais ficam embaixo e todo alvo tem pelo menos 44 px
   (`--ds-toque`).
7. **Acessível por padrão:** WCAG 2.2 AA. Contraste de pelo menos 4,5:1, teclado em tudo, nome acessível em tudo e
   movimento opcional.

## 2. Antes de mexer: onde a mudança entra

| Se a mudança… | Faça |
|---|---|
| precisa de uma cor, tamanho, raio, sombra ou duração que não existe | Crie um **token** no bloco `html.v2{}` do `ds.css`, com um comentário `/* uso */` na mesma linha, porque esse comentário vira a coluna "Uso" na documentação. Nunca coloque o valor cru numa regra. |
| cria um padrão visual novo (bloco, painel, carrossel…) | Crie um **componente** no `ds.css` com o cabeçalho `/* C<n>. Nome: o que é, quando usar, como reage. */`. O cabeçalho vira a entrada na documentação. |
| ajusta um elemento do catálogo só na v2 | Use uma regra `html.v2 …` no `ds.css`. Se precisar mexer no HTML, use o `sidebar.js`, reaproveitando os elementos do catálogo para que os cliques continuem os dele. |
| muda o comportamento (teclado, foco, leitor de tela) | Siga a seção 4 e registre a decisão em `docs/ux.md`. |
| corrige um achado de `docs/ux.md` | Atualize a coluna "Situação" do achado. |

A página oficial `/` não muda por causa da v2. Se algo precisar ir para o catálogo, pergunte antes, porque essa
mudança afeta todos.

## 3. Regras que o verificador cobra (`npm run ux`)

- **Cores só por token:** nada de `#hex`, `rgb()` ou `hsl()` fora do bloco de tokens, nem nos arquivos CSS da v2.
- **Contraste AA:** todo par texto × superfície do design system precisa ter pelo menos 4,5:1. A lista fica em
  `PARES_EXTRA` e `TEXTOS`/`SUPERFICIES` no verificador. Par novo de cor (texto sobre fundo novo) entra nessa lista.
- **Raio:** só `var(--ds-raio-p|m|g|capsula)`, `50%`, `0` ou até 4 px (detalhes como a alça da folha).
- **Espaço entre letras:** no máximo .04em (ou .5px). Overline usa exatamente .04em.
- **Fonte:** só `var(--ds-fonte-titulo|texto|marca|rotulo)`.
- **Sombra:** só `var(--ds-sombra-flutuante)` ou um anel de estado `0 0 0 Npx var(--ds-…)`. `text-shadow` não é
  permitido.
- **Movimento:** todo arquivo com animação tem `@media(prefers-reduced-motion:reduce)` que a desliga.
- **Tokens:** todo `var(--ds-…)` usado precisa existir.
- **JavaScript:**
  - todo botão criado tem texto ou `aria-label`;
  - nenhum `div`/`span` com clique (use `<button>` ou `<a>`).
- **Documentação:** a "Referência gerada" de `design-system.html` precisa bater com o `ds.css`. Rode `npm run ux:doc`.
  A página precisa ter `lang="pt-BR"` e viewport e carregar o `ds.css`.

**Avisos (não bloqueiam, mas responda a eles):**

- token sem uso;
- componente sem descrição no cabeçalho;
- `outline:none` fora de campo;
- armazenamento no navegador, que também é assunto do skill `seguranca`.

## 4. Roteiro manual (o que o verificador não enxerga)

Antes de entregar, passe por cada item. Na resposta final, diga quais foram conferidos e quais ficaram
*(confirmar)*.

**Teclado e foco**

- Tudo que se clica é alcançável com Tab, na ordem visual, e ativa com Enter ou Espaço.
- O foco fica visível (contorno ciano) e nunca fica escondido atrás da barra fixa ou de uma folha.
- **Janela ou folha:** ao abrir, o foco vai para dentro (primeiro item ou "Fechar"). O Tab fica preso dentro, o Esc
  fecha e o foco volta para quem abriu.
- Quando a tela é redesenhada, o foco não se perde. Se o elemento focado for recriado, devolva o foco a ele (veja a
  busca do painel em `sidebar.js`).

**Leitor de tela**

- Ícone sozinho tem `aria-label`, e ícone decorativo tem `aria-hidden="true"`.
- Estado vai em atributo, não só em cor: `aria-current="page"`, `aria-expanded`, `aria-pressed` e `aria-selected`
  só em abas de verdade.
- Mudança de resultado (busca, filtro, contagem) é anunciada por `aria-live="polite"`.
- Imagem que informa tem `alt`, e imagem decorativa tem `alt=""`.
- Informação nunca vai só por cor: raridade tem o nome escrito, e erro tem texto.

**Toque e celular**

- Alvo de pelo menos 44 × 44 px, mesmo com o desenho menor (aumente com padding ou pseudo-elemento).
- A ação principal fica ao alcance do dedão: barra de baixo, folha ou botão no fim da tela.
- Campo de texto com 16 px ou mais (o iOS não dá zoom), com `type`/`inputmode`/`autocomplete` certos.
- Nada depende de hover. Tudo que aparece no hover também aparece no toque ou no foco.

**Movimento e tempo**

- Nada se move sob o cursor (o hover não muda posição nem tamanho).
- Conteúdo que passa sozinho (carrossel) pausa no hover e no foco e tem um controle de pausa (WCAG 2.2.2).
- Animação contínua tem motivo, e "reduzir movimento" a desliga.

**Clareza (o lado "intuitivo")**

- Cada tela tem um título claro e uma ação principal, que é o único botão primário ciano.
- Rótulos dizem o que acontece ("Adicionar à sacola", não "OK").
- Estados vazios, de carregando e de erro explicam o que houve e o que fazer.
- Números e textos para gente, sem jargão: "1.523 itens", "há 2 dias".

## 5. Portão de entrega (obrigatório)

```
npm run ux:doc     # se mexeu em token ou componente: atualiza a documentação viva
npm run ux         # tokens, contraste, forma, fonte, sombra, movimento, JS acessível e documentação
npm run seguranca  # continua obrigatório (skill seguranca)
```

Na resposta final, informe:

1. o resultado do `npm run ux` (APROVADO ou REPROVADO e os avisos);
2. os tokens e componentes criados ou alterados, e que a documentação foi regenerada;
3. o roteiro manual: o que foi conferido, o que ficou *(confirmar)* no aparelho real e os achados novos ou resolvidos
   em `docs/ux.md`.

Se o verificador reprovar, corrija. Não afrouxe uma regra nem adicione exceção sem um pedido explícito de quem cuida
do projeto. Quando a regra mudar, registre a mudança em `docs/ux.md` ("Decisões").
