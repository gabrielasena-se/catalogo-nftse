// POST /api/sessao/sair     — encerra a sessão. O navegador apaga o token dele ao receber
//                             limparToken: true (mesmo se o banco estiver fora do ar).
// POST /api/sessao/validar  — o navegador manda { token } e recebe de quem é.
//                             Devolve só habboName, discordUserId e o estado; nunca o IP nem o token.
// POST /api/sessao/cubinhos — saldo, nível e extrato de Cubinhos de quem está logado (lib/cubinhos.js).
//
// As rotas ficam num arquivo só ([acao] = "sair" ou "validar") porque o plano da Vercel
// aceita no máximo 12 funções em /api.

import { encerrarSessao, exigirSessao, semCache, tokenDaRequisicao } from "../_sessao.js";
import { contaCubinhos } from "../../lib/cubinhos.js";

export default async function handler(req, res) {
  semCache(res);
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, erro: "Método não permitido." });
  }

  const acao = String((req.query && req.query.acao) || "");

  if (acao === "sair") {
    await encerrarSessao(tokenDaRequisicao(req));
    return res.status(200).json({ ok: true, limparToken: true });
  }

  if (acao === "validar") {
    const sessao = await exigirSessao(req, res);
    if (!sessao) return;
    return res.status(200).json({
      ok: true,
      estado: "ATIVA",
      habboName: sessao.habboName,
      discordUserId: sessao.discordUserId
    });
  }

  if (acao === "cubinhos") {
    const sessao = await exigirSessao(req, res);
    if (!sessao) return;
    const conta = await contaCubinhos(String(sessao.discordUserId));
    conta.extrato = conta.extrato.map(({ id, ...x }) => x);   // o id interno do bônus fica só no admin
    return res.status(200).json({ ok: true, ...conta });
  }

  return res.status(404).json({ ok: false, erro: "Rota não encontrada." });
}
