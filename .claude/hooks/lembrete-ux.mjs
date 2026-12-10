#!/usr/bin/env node
// GANCHO "UserPromptSubmit" — a cada pedido, lembra o Claude do padrão de UX e design system da v2.
// O texto impresso aqui entra no contexto da conversa.
process.stdout.write(
  "[Padrão da v2 do NFT-SE] Mudança de interface na v2 (public/v2/ ou algo do catálogo que aparece em /v2/) segue o skill " +
  "`ux-acessibilidade` (.claude/skills/ux-acessibilidade/SKILL.md): passa pelo design system (tokens e componentes do ds.css), " +
  "atualiza a documentação com `npm run ux:doc` e termina com `npm run ux` aprovado e o roteiro manual de acessibilidade informado ao usuário.\n"
);
