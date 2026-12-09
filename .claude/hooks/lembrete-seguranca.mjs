#!/usr/bin/env node
// GANCHO "UserPromptSubmit" — a cada pedido, lembra o Claude do padrão de segurança do projeto.
// O texto impresso aqui entra no contexto da conversa.
process.stdout.write(
  "[Padrão do projeto NFT-SE] Toda tarefa neste repositório segue o skill `seguranca` " +
  "(.claude/skills/seguranca/SKILL.md): carregue-o antes de alterar código, configuração, dependências, " +
  "páginas, pagamento ou dados pessoais, e termine com `npm run seguranca` aprovado, informando o resultado ao usuário.\n"
);
