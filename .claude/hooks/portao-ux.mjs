#!/usr/bin/env node
// GANCHO "Stop" DO CLAUDE CODE — portão de UX, acessibilidade e design system da v2.
// Quando há arquivos alterados da v2 (public/v2/) ou do próprio verificador, roda scripts/ux/verificar.mjs.
// Se reprovar, devolve {"decision":"block"} com o motivo: o Claude precisa corrigir antes de terminar.
// Na segunda tentativa seguida (stop_hook_active), só avisa, para não prender a sessão num laço.
// Configurado em .claude/settings.json. Explicação: .claude/skills/ux-acessibilidade/SKILL.md.

import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
let entrada = {};
try { entrada = JSON.parse(readFileSync(0, "utf8") || "{}"); } catch {}

let alterados = [];
try {
  alterados = execFileSync("git", ["status", "--porcelain"], { cwd: RAIZ, encoding: "utf8" })
    .split("\n").map((l) => l.slice(3).trim().replace(/^"|"$/g, "")).filter(Boolean);
} catch { process.exit(0); }

const RELEVANTE = /^public\/v2\/|^scripts\/ux\/|^\.claude\/(hooks\/portao-ux|skills\/ux-acessibilidade\/)/;
if (!alterados.some((f) => RELEVANTE.test(f))) process.exit(0);

const r = spawnSync(process.execPath, ["scripts/ux/verificar.mjs"], { cwd: RAIZ, encoding: "utf8", timeout: 60000 });
const saida = ((r.stdout || "") + (r.stderr || "")).trim();
if (r.status === 0) process.exit(0);

if (entrada.stop_hook_active) {
  process.stderr.write("[ux] Verificação ainda REPROVADA. Informe o usuário:\n" + saida + "\n");
  process.exit(0);
}

process.stdout.write(JSON.stringify({
  decision: "block",
  reason: "Portão de UX e acessibilidade (skill `ux-acessibilidade`) REPROVOU as alterações da v2. Corrija os itens ✖ abaixo seguindo .claude/skills/ux-acessibilidade/SKILL.md (se mexeu em token ou componente, rode `npm run ux:doc`), rode `npm run ux` de novo e só então encerre.\n\n" + saida
}));
process.exit(0);
