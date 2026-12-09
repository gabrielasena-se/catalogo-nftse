// Textos do ticket de "perguntar o preço". Mesma ideia dos outros módulos: tom num lugar só.

import { COR_NFT, button, buttonRow } from '../discord/responses.js';
import { fecharId } from './session.js';

const TIPOS = { roupa: 'Visual', furni: 'Mobi', balao: 'Balão' };

// Limite de uma descrição de embed no Discord.
const MAX_DESCRICAO = 4096;

// O nick e os nomes vêm do site: sem isto, um "*" ou "`" num nome bagunçaria a formatação.
const semMarkdown = (texto) => String(texto || '').replace(/[*_`~|>\\[\]]/g, '');

function linhaDoItem(item) {
  const ingles = item.nomeIngles ? ` (${semMarkdown(item.nomeIngles)})` : '';
  const tipo = TIPOS[item.tipo] ? ` · ${TIPOS[item.tipo]}` : '';
  const preco = item.preco ? ` — **${semMarkdown(item.preco)}**` : '';
  return `• **${semMarkdown(item.nome)}**${ingles}${tipo}${preco} — [ver no catálogo](${item.link})`;
}

/** Junta as linhas até caber no embed; o que sobrar vira "… e mais N". */
function listaDeItens(itens) {
  const linhas = [];
  let tamanho = 0;
  for (const [i, item] of itens.entries()) {
    const linha = linhaDoItem(item);
    const resto = `\n… e mais ${itens.length - i} ${itens.length - i === 1 ? 'item' : 'itens'}`;
    if (tamanho + linha.length + 1 + resto.length > MAX_DESCRICAO) {
      linhas.push(resto.trim());
      break;
    }
    linhas.push(linha);
    tamanho += linha.length + 1;
  }
  return linhas.join('\n');
}

/**
 * Mensagem que o bot posta no ticket com os itens da sacola. Menciona a pessoa (para ela
 * ser avisada) e os cargos da equipe (para alguém responder).
 */
export function pedidoDePreco({ discordUserId, habboName, itens, motivo }, staffRoleIds) {
  const cargos = staffRoleIds.map((id) => `<@&${id}>`).join(' ');
  const comprar = motivo === 'COMPRAR';
  const quantos = itens.length === 1 ? 'o item abaixo' : `os ${itens.length} itens abaixo`;
  const quantosPreco = itens.length === 1 ? 'do item abaixo' : `dos ${itens.length} itens abaixo`;
  return {
    content: `<@${discordUserId}> ${cargos}`.trim(),
    embeds: [
      {
        title: comprar ? '🛒 Quero comprar pelo Discord' : '🛍️ Pedido de preço',
        description: comprar
          ? `**${semMarkdown(habboName) || 'Alguém'}** quer comprar ${quantos} com atendimento (preços do site agora):\n\n${listaDeItens(itens)}`
          : `**${semMarkdown(habboName) || 'Alguém'}** quer saber o preço ${quantosPreco}:\n\n${listaDeItens(itens)}`,
        color: COR_NFT,
        footer: { text: 'Enviado pela sacola do catálogo NFT-SE' },
      },
    ],
    components: [buttonRow(button({ customId: fecharId(discordUserId), label: 'Encerrar conversa', style: 'secondary', emoji: '❌' }))],
    allowed_mentions: { users: [discordUserId], roles: staffRoleIds },
  };
}

/** Pedido pago no site (Pix ou cartão): avisa a pessoa e a equipe no ticket. */
export function pedidoPago({ discordUserId, habboName, itens, pago }, staffRoleIds) {
  const cargos = staffRoleIds.map((id) => `<@&${id}>`).join(' ');
  const nick = semMarkdown(habboName) || 'você';
  return {
    content: `<@${discordUserId}> ${cargos}`.trim(),
    embeds: [
      {
        title: (pago.teste ? '🧪 TESTE · ' : '') + '✅ Pedido recebido!',
        description:
          `Oi, **${nick}** 👋 Obrigada pela compra! O pagamento do pedido \`${pago.id}\` foi aprovado (**${pago.total} no ${pago.metodo}**).\n` +
          `Agora é com a gente: vamos separar os itens e enviar para a sua carteira. Assim que estiver tudo lá, avisamos aqui. Se tiver qualquer dúvida, é só escrever neste canal 💜\n\n` +
          `${listaDeItens(itens)}\n\n**Carteira:** \`${semMarkdown(pago.carteira)}\`` +
          (pago.teste ? '\n\n🧪 *Pagamento de teste: não entregar.*' : ''),
        color: COR_NFT,
        footer: { text: 'Compra feita pelo site da NFT-SE' },
      },
    ],
    components: [buttonRow(button({ customId: fecharId(discordUserId), label: 'Encerrar conversa', style: 'secondary', emoji: '❌' }))],
    allowed_mentions: { users: [discordUserId], roles: staffRoleIds },
  };
}

/** Recompensa para entregar: troca na loja de Cubos ou prêmio de sorteio (lib/recompensas.js). */
export function recompensa({ discordUserId, habboName, itens, recompensa: r }, staffRoleIds) {
  const cargos = staffRoleIds.map((id) => `<@&${id}>`).join(" ");
  const nick = semMarkdown(habboName) || "você";
  const sorteio = r.tipo === "sorteio", caixa = r.tipo === "caixa";
  return {
    content: `<@${discordUserId}> ${cargos}`.trim(),
    embeds: [
      {
        title: sorteio ? "🏆 Você ganhou o sorteio!" : caixa ? "📦 Prêmio da Caixa Misteriosa!" : "🎁 Troca de Cubos",
        description:
          (sorteio
            ? `Parabéns, **${nick}**! 🎉 Você ganhou o sorteio da NFT-SE com **${r.bilhetes} ${r.bilhetes === 1 ? "bilhete" : "bilhetes"}** (de ${r.total} no total).`
            : caixa
            ? `Parabéns, **${nick}**! 🎉 Você abriu a **${semMarkdown(r.caixa || "Caixa Misteriosa")}** e tirou um item NFT.`
            : `Oi, **${nick}** 👋 Recebemos a sua troca de **${r.cubos} Cubos**.`) +
          `

${listaDeItens(itens)}

` +
          `📦 Vamos enviar o item para a sua carteira **em até ${r.prazo} ${r.prazo === 1 ? "dia" : "dias"}**. ` +
          `Para isso, confirme aqui embaixo o endereço da sua carteira da Immutable. Se tiver qualquer dúvida, é só escrever neste canal 💜`,
        color: COR_NFT,
        footer: { text: sorteio ? "Sorteio das Recompensas da NFT-SE" : "Recompensas da NFT-SE (nft-se.com/#recompensas)" },
      },
    ],
    components: [buttonRow(button({ customId: fecharId(discordUserId), label: "Encerrar conversa", style: "secondary", emoji: "❌" }))],
    allowed_mentions: { users: [discordUserId], roles: staffRoleIds },
  };
}

/** Logo depois do pedido pago: quantos Cubos a compra rendeu. */
export function cubosGanhos({ discordUserId, pago }) {
  const n = pago.cubos;
  return {
    content: `🧊 E tem mais, <@${discordUserId}>: essa compra rendeu **${n} ${n === 1 ? 'Cubo' : 'Cubos'}** para você!` +
      (typeof pago.saldo === 'number' ? ` Seu saldo agora é de **${pago.saldo} Cubos**.` : '') +
      `\nAcompanhe o seu extrato em https://nft-se.com/#cubos`,
    allowed_mentions: { users: [discordUserId] },
  };
}

export function fechando(quemFechou) {
  return `❌ Conversa encerrada por <@${quemFechou}>. Este canal será apagado em alguns segundos.`;
}

export const SEM_PERMISSAO_PARA_FECHAR =
  '❌ Só quem abriu o ticket ou a equipe pode encerrar a conversa.';

export const NAO_ENTENDI = '🤔 Não reconheci esse botão.';
