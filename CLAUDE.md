# NFT-SE — instruções para o Claude

## Segurança e proteção de dados (obrigatório)

Toda tarefa neste repositório segue o skill **`seguranca`** (`.claude/skills/seguranca/SKILL.md`):
- carregue o skill antes de alterar código, configuração, dependências, páginas, pagamento (Mercado Pago) ou dados pessoais;
- antes de dizer que terminou, rode `npm run seguranca` e informe o resultado (APROVADO/REPROVADO e avisos);
- nunca afrouxe uma regra do verificador, nem desligue os ganchos de `.claude/settings.json`, sem pedido explícito de quem cuida do projeto.

Os ganchos de `.claude/settings.json` fazem isso valer automaticamente: o `UserPromptSubmit` lembra o
padrão a cada pedido, e o `Stop` roda o verificador e impede encerrar com item reprovado. O mesmo
verificador roda no GitHub Actions (`.github/workflows/seguranca.yml`).

Achados, decisões e pendências de segurança: `docs/seguranca.md`.

## Experiência do usuário, acessibilidade e design system da v2 (obrigatório na v2)

Toda mudança de interface da v2 (`/v2/`, arquivos em `public/v2/`) segue o skill **`ux-acessibilidade`**
(`.claude/skills/ux-acessibilidade/SKILL.md`):
- passa pelo design system: valores novos viram tokens e padrões novos viram componentes no `public/v2/ds.css`;
- mexeu em token ou componente? rode `npm run ux:doc` para atualizar a documentação viva (`/v2/design-system.html`);
- antes de dizer que terminou, rode `npm run ux` e informe o resultado (APROVADO/REPROVADO e avisos) e o roteiro manual de acessibilidade;
- não afrouxe uma regra do verificador sem pedido explícito de quem cuida do projeto.

Os ganchos `lembrete-ux` e `portao-ux` de `.claude/settings.json` fazem isso valer, e o GitHub Actions roda o mesmo
verificador (`.github/workflows/ux.yml`). Achados, decisões e pendências: `docs/ux.md`.
