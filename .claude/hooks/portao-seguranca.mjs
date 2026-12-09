#!/usr/bin/env node
// GANCHO "Stop" DO CLAUDE CODE — portão de segurança.
// Quando o Claude vai encerrar uma resposta e há arquivos alterados que importam (código,
// páginas, configuração, dependências), roda scripts/seguranca/verificar.mjs. Se reprovar,
// devolve {"decision":"block"} com o motivo: o Claude precisa corrigir antes de terminar.
// Na segunda tentativa seguida (stop_hook_active), só avisa, para não prender a sessão num laço.
// Configurado em .claude/settings.json. Explicação: .claude/skills/seguranca/SKILL.md.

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

const RELEVANTE = /^(api|lib|privado|scripts|tests|\.github)\/|^public\/.*\.(html|js|json|css)$|^vercel\.json$|^package(-lock)?\.json$|^\.claude\/(settings\.json|hooks\/|skills\/seguranca\/)/;
const importantes = alterados.filter((f) => RELEVANTE.test(f));
if (!importantes.length) process.exit(0);

const rapido = !importantes.some((f) => /^package(-lock)?\.json$/.test(f));
const r = spawnSync(process.execPath, ["scripts/seguranca/verificar.mjs", ...(rapido ? ["--rapido"] : [])], { cwd: RAIZ, encoding: "utf8", timeout: 170000 });
const saida = ((r.stdout || "") + (r.stderr || "")).trim();

if (r.status === 0) process.exit(0);

if (entrada.stop_hook_active) {
  // já bloqueou uma vez nesta rodada: avisa sem prender
  process.stderr.write("[seguranca] Verificação ainda REPROVADA. Informe o usuário:\n" + saida + "\n");
  process.exit(0);
}

process.stdout.write(JSON.stringify({
  decision: "block",
  reason: "Portão de segurança (skill `seguranca`) REPROVOU as alterações. Corrija os itens ✖ abaixo seguindo .claude/skills/seguranca/SKILL.md, rode `npm run seguranca` de novo e só então encerre. Se algum item depender de decisão humana, explique ao usuário.\n\n" + saida
}));
process.exit(0);
