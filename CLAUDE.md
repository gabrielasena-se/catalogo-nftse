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
