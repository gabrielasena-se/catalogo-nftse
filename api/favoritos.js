// FAVORITOS / CURTIDAS
//
// Coloque este arquivo na pasta  api . Usa as variáveis de ambiente
// UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN (banco dos favoritos)
// e a sessão do Discord (veja _sessao.js).
//
// Os favoritos de cada pessoa ficam guardados pelo ID do Discord dela
// (favoritos:discord:<id>), que não muda mesmo se o nick do Habbo mudar.
//
// Aqui também ficam as peças que a pessoa ocultou no Editor de Visuais
// (ocultas:discord:<id>, conjunto de "tp-123"):
//   GET  ?ocultas=1                      lista as peças ocultas
//   POST { ocultar: "hr-123", mostrar }  oculta (ou volta a mostrar, com mostrar: true)

import { redis } from "../lib/redis.js";
import { exigirSessao } from "./_sessao.js";

export default async function handler(req, res) {
  const sessao = await exigirSessao(req, res);
  if (!sessao) return;
  const chaveFavoritos = `favoritos:discord:${sessao.discordUserId}`;

  const chaveOcultas = `ocultas:discord:${sessao.discordUserId}`;
  if (req.method === "GET" && req.query && req.query.ocultas) {
    const lista = await redis("SMEMBERS", chaveOcultas);
    return res.status(200).json({ ocultas: Array.isArray(lista) ? lista : [] });
  }
  if (req.method === "POST" && req.body && req.body.ocultar !== undefined) {
    const peca = String(req.body.ocultar);
    if (!/^[a-z]{2}-\d{1,6}$/.test(peca)) return res.status(400).json({ erro: "Peça inválida." });
    if (req.body.mostrar) await redis("SREM", chaveOcultas, peca);
    else {
      if ((await redis("SCARD", chaveOcultas)) >= 5000) return res.status(400).json({ erro: "Limite de peças ocultas." });
      await redis("SADD", chaveOcultas, peca);
    }
    return res.status(200).json({ ok: true });
  }

  // Contagens de todo mundo + os favoritos de quem está pedindo
  if (req.method === "GET") {
    const bruto = await redis("HGETALL", "contagens");
    const contagens = {};
    if (Array.isArray(bruto)) {
      for (let i = 0; i < bruto.length; i += 2) {
        contagens[bruto[i]] = parseInt(bruto[i + 1], 10) || 0;
      }
    }

    const lista = await redis("SMEMBERS", chaveFavoritos);
    const meus = Array.isArray(lista) ? lista : [];

    return res.status(200).json({ contagens, meus });
  }

  // Favoritar/desfavoritar
  if (req.method === "POST") {
    const { slug } = req.body || {};
    // slug validado: vira campo do hash "contagens", que é lido por todo mundo e pelo painel
    if (typeof slug !== "string" || !/^[a-z0-9-]{1,80}$/.test(slug)) return res.status(400).json({ erro: "Informe o item." });

    const jaTinha = await redis("SISMEMBER", chaveFavoritos, slug);

    let novaContagem;
    if (jaTinha) {
      await redis("SREM", chaveFavoritos, slug);
      novaContagem = await redis("HINCRBY", "contagens", slug, -1);
    } else {
      await redis("SADD", chaveFavoritos, slug);
      novaContagem = await redis("HINCRBY", "contagens", slug, 1);
    }

    return res.status(200).json({
      ok: true,
      favoritado: !jaTinha,
      contagem: Math.max(0, novaContagem)
    });
  }

  return res.status(405).json({ erro: "Método não permitido." });
}
