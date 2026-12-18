// POST /api/sessao/sair     — encerra a sessão. O navegador apaga o token dele ao receber
//                             limparToken: true (mesmo se o banco estiver fora do ar).
// POST /api/sessao/validar  — o navegador manda { token } e recebe de quem é.
//                             Devolve só habboName, discordUserId e o estado; nunca o IP nem o token.
// POST /api/sessao/cubinhos — saldo, nível e extrato de Cubinhos de quem está logado (lib/cubinhos.js).
// POST /api/sessao/recompensas — loja, sorteio e vencedores (aberto a visitantes; logado vem com o saldo).
// POST /api/sessao/resgatar  { codigo }          — código de campanha vira Cubos.
// POST /api/sessao/trocar    { item }            — troca Cubos por um item da loja (abre ticket).
// POST /api/sessao/bilhetes  { sorteio, qtd }    — compra bilhetes do sorteio com Cubos.
// POST /api/sessao/checkin                     — marca o check-in de hoje (a data é a do servidor).
// POST /api/sessao/missao    { missao }          — recebe os Cubos de uma missão já cumprida (quem confere é o servidor).
//                            { passeio }         — anota que a pessoa viu aquela parte do site (não paga nada).
// POST /api/sessao/caixa     { caixa }           — paga e abre uma Caixa Misteriosa (3 cartas de costas).
// POST /api/sessao/carta     { abertura, carta } — escolhe a carta (0, 1 ou 2): é o prêmio; as outras são reveladas.
//
// As rotas ficam num arquivo só ([acao] = "sair" ou "validar") porque o plano da Vercel
// aceita no máximo 12 funções em /api.

import { encerrarSessao, exigirSessao, semCache, tokenDaRequisicao, validarSessao } from "../_sessao.js";
import { contaCubinhos } from "../../lib/cubinhos.js";
import { estadoCheckin, fazerCheckin } from "../../lib/checkin.js";
import { estadoMissoes, marcarPasseio, passeiosQueFaltam, receberMissao } from "../../lib/missoes.js";
import { bonusAutomaticos } from "../../lib/bonus-auto.js";
import { minhaColecao, salvarCarteira } from "../../lib/colecao.js";
import { abrirCaixa, comprarBilhetes, escolherCarta, paginaRecompensas, resgatarCodigo, saldoParaGastar, trocarItem, verificarSorteios } from "../../lib/recompensas.js";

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
    await bonusAutomaticos(sessao.discordUserId);   // login, verificado, convidado, impulso (1x cada)
    await verificarSorteios();   // quem ganhou um sorteio em Cubos já vê o prêmio no saldo
    const conta = await contaCubinhos(String(sessao.discordUserId));
    conta.extrato = conta.extrato.map(({ id, ...x }) => x);   // o id interno do bônus fica só no admin
    conta.checkin = await estadoCheckin(sessao.discordUserId).catch(() => null);   // pop-up do dia, ao abrir o site
    conta.passeios = await passeiosQueFaltam(sessao.discordUserId).catch(() => null);   // missões de passeio ainda por fazer
    // missões concluídas: as ainda não recebidas o site avisa no sininho (uma vez por missão); o total vira o número da coroa
    const ms = await estadoMissoes(sessao.discordUserId).catch(() => null);
    conta.missoesProntas = ms ? ms.filter(m => !m.recebida && m.feito >= m.meta).map(({ id, cubos }) => ({ id, cubos })) : null;
    conta.missoesConcluidas = ms ? ms.filter(m => m.recebida || m.feito >= m.meta).map(m => m.id) : null;
    return res.status(200).json({ ok: true, ...conta });
  }

  if (acao === "recompensas") {
    const s = tokenDaRequisicao(req) ? await validarSessao(req) : null;
    if (s && s.estado === "ATIVA") await bonusAutomaticos(s.discordUserId);
    return res.status(200).json(await paginaRecompensas(s && s.estado === "ATIVA" ? s : null));
  }

  // Meu perfil: carteira e NFTs da pessoa (selo "Já tenho" no catálogo)
  if (acao === "colecao" || acao === "carteira") {
    const sessao = await exigirSessao(req, res);
    if (!sessao) return;
    const corpo = req.body || {};
    try {
      if (acao === "carteira") return res.status(200).json(await salvarCarteira(sessao.discordUserId, corpo.carteira));
      return res.status(200).json(await minhaColecao(sessao.discordUserId, { atualizar: !!corpo.atualizar }));
    } catch (e) {
      if (e.publico) return res.status(400).json({ ok: false, erro: e.message });
      console.error("[colecao]", e);
      return res.status(500).json({ ok: false, erro: "Não deu certo agora. Tente de novo em instantes." });
    }
  }

  // a conta é sempre a da sessão, e o corpo do pedido é ignorado
  if (acao === "checkin") {
    const sessao = await exigirSessao(req, res);
    if (!sessao) return;
    try {
      const r = await fazerCheckin(sessao.discordUserId);
      const s = r.ganhou ? await saldoParaGastar(String(sessao.discordUserId)) : null;
      const missoes = r.ganhou ? await estadoMissoes(sessao.discordUserId).catch(() => null) : null;   // as missões de check-in andam junto
      return res.status(200).json({ ok: true, ...r, ...(s ? { saldo: s.saldo, livre: s.livre } : {}), ...(missoes ? { missoes } : {}) });
    } catch (e) {
      if (e.publico) return res.status(400).json({ ok: false, erro: e.message });
      console.error("[checkin]", e);
      return res.status(500).json({ ok: false, erro: "Não deu certo agora. Tente de novo em instantes." });
    }
  }

  // a conta é sempre a da sessão; do corpo só vem o nome da missão, conferido numa lista fechada
  if (acao === "missao") {
    const sessao = await exigirSessao(req, res);
    if (!sessao) return;
    try {
      const corpo = req.body || {};
      if (corpo.passeio !== undefined) return res.status(200).json({ ok: true, ...await marcarPasseio(sessao.discordUserId, corpo.passeio) });
      const r = await receberMissao(sessao.discordUserId, corpo.missao);
      const s = r.ganhou ? await saldoParaGastar(String(sessao.discordUserId)) : null;
      return res.status(200).json({ ok: true, ...r, ...(s ? { saldo: s.saldo, livre: s.livre } : {}) });
    } catch (e) {
      if (e.publico) return res.status(400).json({ ok: false, erro: e.message });
      console.error("[missoes]", e);
      return res.status(500).json({ ok: false, erro: "Não deu certo agora. Tente de novo em instantes." });
    }
  }

  if (acao === "resgatar" || acao === "trocar" || acao === "bilhetes" || acao === "caixa" || acao === "carta") {
    const sessao = await exigirSessao(req, res);
    if (!sessao) return;
    const corpo = req.body || {};
    try {
      if (acao === "resgatar") return res.status(200).json(await resgatarCodigo(sessao, corpo.codigo));
      if (acao === "caixa") return res.status(200).json(await abrirCaixa(sessao, corpo.caixa));
      if (acao === "carta") return res.status(200).json(await escolherCarta(sessao, corpo.abertura, corpo.carta));
      if (acao === "trocar") return res.status(200).json(await trocarItem(sessao, corpo.item));
      return res.status(200).json(await comprarBilhetes(sessao, corpo.sorteio, corpo.qtd));
    } catch (e) {
      if (e.publico) return res.status(400).json({ ok: false, erro: e.message });
      console.error("[recompensas]", e);
      return res.status(500).json({ ok: false, erro: "Não deu certo agora. Tente de novo em instantes." });
    }
  }

  return res.status(404).json({ ok: false, erro: "Rota não encontrada." });
}
