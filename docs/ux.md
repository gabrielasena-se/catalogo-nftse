# Experiência do usuário e acessibilidade da v2

Achados, decisões e pendências de UX e acessibilidade da v2 (`/v2/`). Esta página funciona para UX como o
`docs/seguranca.md` funciona para segurança.

- **Regras:** `.claude/skills/ux-acessibilidade/SKILL.md`.
- **Verificador:** `npm run ux` (`scripts/ux/verificar.mjs`).
- **Documentação viva:** `https://nft-se.com/v2/design-system.html`, cuja parte "Referência gerada" vem do
  `public/v2/ds.css` via `npm run ux:doc`.

## Análise geral do fluxo (2026-12-10)

**Como foi feita:**

- **Método:** leitura do código da v2 e do catálogo (`privado/catalogo.html`, `public/v2/*`) e contraste calculado dos tokens.
- **O que não foi feito:** nenhum teste com navegador, leitor de tela ou pessoas, porque o Chrome headless travava a
  máquina de desenvolvimento.
- **Validação manual pendente:** os itens marcados *(confirmar)* dependem de teste manual.

**Fluxo analisado:** início (quarto, Novos, depoimentos) → coleção (busca, categorias, ordem) → item → sacola →
pagamento (Pix/cartão) → conta (perfil, visuais, favoritos, Cubos, recompensas). Em cada etapa, a análise considerou o
computador (menu lateral) e o celular (barra de baixo e folhas).

### O que já está bom

- **Contraste:** o texto principal tem 13,9:1 sobre os cards, o secundário 7,9:1 e o ciano 9,4:1. São níveis AAA.
- **Foco de teclado:** contorno ciano visível em todo `:focus-visible`.
- **Movimento:** "Reduzir movimento" do sistema é respeitado, com animações e transições desligadas.
- **Celular:** as ações principais ficam ao alcance do dedão, na barra de baixo com alvos de 44 px. As folhas fecham
  com Esc e com toque no véu, e o foco volta ao botão que as abriu.
- **Nomes acessíveis:** todos os botões só de ícone criados pela v2 têm `aria-label`. A página declara `lang="pt-BR"`.
- **Consistência:** uma forma (12 px), um comportamento por papel e superfícies no lugar de sombras.
- **Busca:** a busca do painel e a do menu são a mesma, e o foco e o cursor sobrevivem ao redesenho da tela.

### Achados, por prioridade

| # | Prio. | Onde | Achado | Proposta | Situação |
|---|---|---|---|---|---|
| 1 | Alta | tokens | `--ds-texto-3` tinha 4,3:1 sobre cards e 3,8:1 no hover. Ele é usado na categoria do card, no "Ordenar" e na legenda, e o mínimo AA é 4,5:1. | Clarear o token. | **Corrigido**: `#8a9abc`, com 4,9:1 no pior caso. O verificador agora calcula os pares. |
| 2 | Alta | depoimentos | O carrossel passa sozinho a cada 7 s. Ele pausa com o mouse em cima, mas não com o foco do teclado, e não tem botão de pausar (WCAG 2.2.2). O leitor de tela vê o conteúdo mudar sem aviso. | Pausar também com o foco dentro da seção e adicionar um botão pausar/continuar ao lado das setas. Ou passar sozinho só uma vez. | Pendente |
| 3 | Alta | janelas do catálogo ("Ler mais", convites) | A janela abre sem levar o foco para dentro, não prende o Tab e não devolve o foco ao fechar. Teclado e leitor de tela ficam perdidos atrás do véu. | Ao abrir, focar o "Fechar". Prender o Tab dentro da janela e, ao fechar, devolver o foco a quem abriu. | Pendente |
| 4 | Alta | folhas do celular | As folhas têm `aria-modal`, mas o Tab escapa para a página por trás. | Prender o Tab na folha aberta, ou marcar o resto como `inert`. | Resolvido (Tab preso na folha da conta e na gaveta da sacola) |
| 5 | Média | coleção | Quando a busca muda o resultado, o leitor de tela não ouve nada. O contador não tem `aria-live`. | Colocar `aria-live="polite"` no contador ("1.523 itens"). | Pendente |
| 6 | Média | coleção | O contador diz "1523 itens exibidos" enquanto só 12 aparecem na tela. | Trocar por "1.523 itens", com separador de milhar. | Pendente |
| 7 | Média | abas de categoria | As abas usam `role="tab"` sem painel e sem setas do teclado. O leitor anuncia "aba 2 de 8", mas elas se comportam como botões. | Botões com `aria-pressed`, ou implementar o padrão completo de abas. | Pendente |
| 8 | Média | alvos de toque | Bolinhas dos depoimentos com 8 px, setas dos depoimentos com 36 px e "+" da sacola no card *(confirmar)*. O próprio DS pede 44 px. | Área de toque de 44 px, mesmo com o desenho pequeno (padding ou pseudo-elemento). | Pendente |
| 9 | Média | card | O card é um `div` focável com Enter. O link de dentro tem `tabindex=-1`, então o leitor anuncia algo genérico. | O link com o nome do item recebe o foco, e o "+" fica como botão à parte. | Pendente |
| 10 | Média | computador | Há duas buscas na tela inicial (lupa do menu e campo do painel). Elas são a mesma busca, mas parecem duas. | Na tela inicial, a lupa do menu leva ao campo do painel. Nas outras telas, a lupa continua no menu. | **Resolvido em parte**: o início não tem mais o painel. No catálogo, as duas buscas continuam a mesma. |
| 11 | Média | telas internas | Item, sacola, pagamento, perfil, Cubos, recompensas, editor e admin só herdam os tokens, sem revisão de hierarquia e botões. Sacola e pagamento são o caminho da compra. | Revisar primeiro item → sacola → pagamento e depois a conta. | Pendente |
| 12 | Baixa | quarto | As plaquinhas boiam sem parar, e só "reduzir movimento" desliga. | Boiar alguns ciclos ao aparecer e parar. | Pendente |
| 13 | Baixa | geral | A tela inteira é redesenhada a cada mudança (aba, ordem, busca). A v2 contorna isso na busca, mas o leitor de tela perde a posição. | Fica para quando o catálogo for dividido em componentes. | Registro |

## Decisões

- **Overline** (título pequeno acima do título da seção): MAIÚSCULAS, 12 px, Nunito Sans 700, 0,04em. Rótulos
  repetidos, como a categoria no card, levam só a inicial maiúscula.
- **Fonte pixel:** fora da v2, porque atrapalhava a leitura em tamanho pequeno.
- **Hover:** nada se move sob o cursor (estabilidade). O destaque é feito por cor, tom de superfície e contorno.
- **Cores fixas na ilustração** (balões e plaquinhas brancas): viraram tokens `--ds-papel*`.
- **Seleção (C12):** o `<select>` nativo abria com fundo branco e texto claro (ilegível) e não segue o visual. A v2 usa uma seleção própria no padrão "combobox só de seleção" do WAI-ARIA: o foco fica no botão, as setas andam pelas opções, Enter escolhe e Esc fecha. No celular a lista abre como folha de baixo. O `<select>` original continua escondido e recebe a escolha.
- **Início × Catálogo (C13):** o início é a vitrine e o catálogo é uma tela própria (`/v2/?catalogo`), que abre direto no painel de busca. Categoria, ordem e busca ficam no endereço, então o "voltar" e os links compartilhados reabrem a mesma lista. Buscar de qualquer tela leva ao catálogo. No menu, as categorias ficam dentro de "Catálogo": o nome leva à página e a seta mostra ou oculta as categorias (aberta no catálogo, fechada nas outras telas, nada guardado no navegador). No celular, a aba "Categorias" virou "Catálogo" e a folha de categorias saiu. Tudo vale só na v2; o catálogo oficial não mudou.

- **Sacola em gaveta (C15).** A sacola abre ao lado (computador) ou de baixo para cima (celular), sem sair do lugar: dá para revisar, tirar itens e voltar a explorar de onde parou. Duas formas de comprar na gaveta: **"Pagar online"** (Pix ou cartão, mais rápido, em destaque) leva à página de finalização (`#sacola`, que na v2 se chama "Finalizar compra"); **"Comprar pelo Discord"** abre o ticket direto da gaveta (mesma chamada `/api/sacola` "perguntar" da página). A gaveta **não** abre sozinha ao adicionar: o + dá um aviso curto ("Ver sacola", `role=status`) e o número da sacola pulsa, para não interromper quem escolhe vários itens. É uma janela de verdade: foco no título, Tab preso, Esc/véu/"voltar" do celular fecham e o foco volta a quem abriu; ao tirar um item, o foco vai para o item seguinte. Mostra só o preço de referência; o valor cobrado é calculado no servidor.

- **Container único (C17).** Todas as telas da v2 usam `--ds-pagina` (1200px) e `--ds-margem-pagina` (24px; 16px no celular). Dentro do início, novidades e convite ocupam a largura toda, alinhados com o hero.
- **Destaques em carrossel (C16).** Fidelidade e Caixas Misteriosas saíram do meio do início e viraram um carrossel baixo no topo: um por vez, troca a cada 6 s, pausa com mouse/foco, botão de pausar, começa pausado com "reduzir movimento"; só o slide visível recebe foco. No menu, "Fidelidade" e "Caixas Misteriosas" ganham o selo "Novo" (`.v2-novo`) e aparecem também para visitante, que recebe o convite para entrar.
- **Barra de cima e ritmo (computador).** Conta, sacola, Cubos e notificações ficam numa barra fixa alinhada ao mesmo container das páginas (`--ds-pagina`); no início, os destaques ocupam a esquerda dessa barra e trocam na vertical (mais suave numa faixa baixa). Seções do início separadas por `--ds-secao` (40px; 32px no celular); o hero deixou de forçar 600px de altura. "Toda a coleção" mostra 4 itens e o botão "Ver o catálogo completo".
- **Ajustes da barra e da vitrine.** Destaques sem botão de pausar (pausam com mouse/foco; clicar num ponto escolhe o destaque e para a troca; com "reduzir movimento" não trocam sozinhos). A faixa inteira da barra de cima só existe quando há destaques (início); nas outras telas ficam só os botões da direita, no mesmo lugar, com um fundinho. "Toda a coleção" mostra 3 cards e, no 4º lugar, um card "ver mais" (miniaturas de outros itens, total e "Ver o catálogo completo" com seta), para ler como continuação da fileira.
- **Catálogo começa em "Todos" (só v2).** Aba "Todos" primeiro; abrir o catálogo sem categoria (menu, busca a partir do início, "Ver o catálogo completo") mostra a coleção inteira. Com categoria ou busca ativa, "Limpar filtros" no painel volta para Todos. Busca sem resultado na categoria: aviso, botão "Ver os N resultados em Todos" e até 8 sugestões de Todos. No catálogo (privado/catalogo.html) isso fica atrás de `EM_V2`, então o `/` não muda. Cards: preço e "+" sempre no pé do card.
- **Pé do menu lateral (C19).** Cartão do momento (hoje: a temporada no ar, com "Ver itens de …") que some quando não há nada; rodapé com "Servidor no Discord" e Privacidade · Cookies · Preferências. Recolhido: só o ícone do Discord. Botão de recolher com ícone de painel lateral (não se confunde com "Voltar").

- **Destaques no celular viram faixa compacta (dez/2026).** Faixa enxuta (ícone pequeno, título com selo Novo, frase curta e seta; sem botão grande). Título e frase quebram linha em vez de cortar: quem usa celular recebe a mesma informação do computador. A faixa inteira é o link. As duas mensagens se revezam esmaecendo, sem bolinhas; tocar ou arrastar para a troca automática, e quem pede menos movimento não tem troca automática. O computador segue com a faixa na barra de cima.

- **Cartão de temporada fechável (dez/2026).** O cartão do pé do menu ganha um "×"; fechar guarda o id da temporada em `nftse_v2_temporada_fechada` (localStorage, preferência de tela listada na Política de Cookies), então a próxima temporada volta a aparecer. O foco vai para o link do Discord. O título do catálogo passa a começar a uma seção (`--ds-secao`) do topo, em vez de ficar centrado na altura da barra.

- **Cartão de Natal com neve pixelada (dez/2026).** Tokens `--ds-neve*` (fundo azul-clarinho, texto escuro, link azul); faixa de neve no topo e montinhos em pixel (SVG fixo com `crispEdges`, sem dado de fora), um escorrendo no canto direito, e dois flocos discretos. Contraste dos pares de neve entrou no verificador (`PARES_EXTRA`).
- **Neve em pixel de verdade (dez/2026).** 1 quadradinho = 1px, contorno preto (`--ds-neve-contorno`), branco por dentro e última linha azul-clara; arte feita à mão (`public/v2/neve-natal.png`, 222×18 em 1x, recortada da versão de 260px num ponto sem emenda para caber no cartão de 216px), com montinhos, pingos e as laterais escorrendo.
- **Neve nítida em qualquer escala (dez/2026).** Pixel art de 1px distorce em 125%/150% do Windows. A neve (arte 260×18 em `public/v2/neve-natal.png`) passa a ser pintada em canvas na resolução real da tela, 1 pixel da arte = k pixels da tela (k inteiro), encaixada na grade da tela; a largura se ajusta ao cartão tirando ou repetindo trechos entre colunas iguais (sem emenda). O floquinho segue o mesmo caminho.
- **Menu com o degradê do botão (dez/2026).** Hover e item ativo usam `--ds-gradiente-menu-ativo`: azul, rosa e amarelo do botão primário a 30% sobre o fundo do menu, com texto e ícone brancos (contraste de 7:1 ou mais, calculado sobre `--ds-sup-0`). Entra e sai em .45s; desliza só durante o hover.
- **Menu com o degradê idêntico ao do botão (dez/2026).** Substitui a versão a 30%: hover e item ativo usam `--ds-gradiente-botao` (o mesmo token do hover dos botões), com texto e ícone em `--ds-primaria-texto`, como no botão. Contraste já coberto pelos pares primaria-texto × gradiente-azul/rosa/amarelo.
- **Item da temporada no menu (dez/2026).** Não usa o degradê dos botões (a cor branca do item vencia a do hover e o texto sumia): hover e ativo no papel de neve (`--ds-neve`, texto `--ds-neve-texto`, ícone `--ds-neve-link`), selo "temporada" branco.
- **Notificações na barra de baixo + interruptor C20 (dez/2026).** No celular, a aba Favoritos vira Notificações (Favoritos continua no menu da conta): abre o mesmo painel do sino, com o contador de não lidas; o sino do topo some no celular. No painel (celular e computador), logo abaixo do título, o interruptor "Alertas na tela" (`role="switch"`): desligado, os avisos do canto não aparecem e ficam só na lista. Preferência em `nftse_v2_alertas`, listada na Política de Cookies.
- **Destaques no celular em carrossel de arrastar (dez/2026).** Substitui a faixa que esmaecia: cartões de 86% lado a lado, trilho até a borda (o próximo aparece na beirada), troca automática deslizando para o lado (para ao tocar; sem troca para quem pede menos movimento). Bolinhas pequenas só de posição (`aria-hidden`, sem clique), dentro da margem de baixo que já existia.
- **Sino no celular escurece o fundo (dez/2026).** Com a lista de notificações aberta, o véu das folhas cobre a página (a barra de cima, onde a lista mora, sobe acima dele); tocar no véu fecha a lista e devolve o foco à aba Notificações.

- **11/12/2026 — Aviso de cookies na v2 segue o C1.** Os botões do `/consentimento.js` (o mesmo do site oficial) eram cápsulas com borda roxa e um degradê próprio. Na v2, só por CSS no `ds.css` (o site oficial não muda): "Aceitar todos" vira botão primário (com o degradê de hover dos primários) e "Só os necessários", "Personalizar" e "Salvar escolhas" viram secundários: mesma altura de toque, raio, fonte e foco dos outros botões.

## v3 (`/v3/`) — a principal com as ideias aprovadas da v2 (2026-12-11)

Página de comparação: o catálogo principal com uma camada própria (`public/v3/v3.css` e `public/v3/v3.js`, ligados
pelo `public/index.html` só em `/v3/`). Não usa o design system da v2: mantém o visual, as fontes, o avatar, os
ícones da barra, o efeito dos cards e o selo "Já tenho" da principal. A v2 continua igual.

O que a v3 traz (numeração do plano da Gabriela): 1. início sem as propagandas dos Cubos e das Caixas;
2/3. menu lateral sempre fechado, que abre ao clicar, por cima da página, e fecha quando o mouse sai (só no
computador), com Editor de Visuais em destaque e Categorias; 4. "Toda a coleção" no início com 3 itens + card do
catálogo completo (`/v3/?catalogo`); 5. bordas de raridade mais finas e coração em SVG; 6. categorias no formato
de botões da v2, sem "Todos"; 7. sacola em gaveta lateral com "Ver sacola completa"; 8. interruptor "Alertas na
tela" no sino (`nftse_alertas`); 9. botão "Voltar" que volta à página anterior; 11. botão "Voltar ao topo".
O item 10 (janelas) ficou só no comparativo de prints, sem mudança.

Prévia de opções, só para comparar (não fica gravado): `/v3/?ativo=a|b|c` (destaque do item ativo do menu:
barrinha ciano, contorno lilás ou fundo ciano suave) e `/v3/?marca=lateral` (marca NFT-SE no menu lateral).
Quando uma ideia for aprovada, ela vai para `privado/catalogo.html` e sai da camada da v3.
