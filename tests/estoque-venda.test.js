// Finanças × Estoque (api/admin.js): venda registrada com "Item do estoque" dá baixa em 1 unidade,
// apagar a venda devolve o item, e a ligação com o estoque nunca vem do navegador.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

// Redis em memória só com os comandos de hash que estas ações usam
const hashes = new Map();
const h = (k) => hashes.get(k) || hashes.set(k, new Map()).get(k);
async function redis(cmd, chave, ...args) {
  switch (cmd.toUpperCase()) {
    case 'HSET': for (let i = 0; i < args.length; i += 2) h(chave).set(args[i], String(args[i + 1])); return 1;
    case 'HGET': return h(chave).get(args[0]) ?? null;
    case 'HDEL': return h(chave).delete(args[0]) ? 1 : 0;
    case 'HGETALL': return [...h(chave)].flat();
    case 'GET': return null;
    default: return null;
  }
}
mock.module('../lib/redis.js', { exports: { redis, transacao: async (cs) => Promise.all(cs.map((c) => redis(...c))), lerJSON: async () => null, gravarJSON: async () => true } });
mock.module('../api/_admin.js', { exports: { exigirAdmin: async () => ({ discordUserId: '1' }), temCargoAdmin: async () => true } });

const { default: handler } = await import('../api/admin.js');

async function chamar(body) {
  let status = 0, json = null;
  const res = { status(s) { status = s; return this; }, json(j) { json = j; return this; }, setHeader() {}, end() {} };
  await handler({ method: 'POST', body, headers: {} }, res);
  return { status, json };
}
const est = (id) => JSON.parse(h('estoque:registros').get(id) || 'null');
const venda = (extra = {}) => ({ tipo: 'venda', data: '2026-12-10', valor: 50, custo: 20, descricao: 'x', ...extra });

test('venda de item com 1 unidade marca o item como vendido', async () => {
  h('estoque:registros').set('itemum01', JSON.stringify({ id: 'itemum01', nome: 'Dragão', qtd: 1, pago: 20, data: '2026-11-01' }));
  const r = await chamar({ acao: 'financas-salvar', registro: venda(), baixaEstoque: 'itemum01' });
  assert.equal(r.status, 200);
  assert.equal(r.json.registro.estoqueId, 'itemum01');
  const e = est('itemum01');
  assert.equal(e.vendido, true); assert.equal(e.venda, 50); assert.equal(e.dataVenda, '2026-12-10'); assert.equal(e.financa, r.json.registro.id);
  // vender de novo o mesmo item: recusa
  const r2 = await chamar({ acao: 'financas-salvar', registro: venda(), baixaEstoque: 'itemum01' });
  assert.equal(r2.status, 400);
  // apagar a venda: volta para o estoque
  await chamar({ acao: 'financas-apagar', id: r.json.registro.id });
  assert.equal(est('itemum01').vendido, false);
});

test('venda de registro com várias unidades separa 1 unidade com o custo dela, e apagar devolve', async () => {
  h('estoque:registros').set('itemtres', JSON.stringify({ id: 'itemtres', nome: 'Trono', qtd: 3, pago: 90, cambios: 0, comprado: 30, data: '2026-10-01' }));
  const r = await chamar({ acao: 'financas-salvar', registro: venda({ valor: 45 }), baixaEstoque: 'itemtres' });
  assert.equal(r.status, 200);
  const novo = est(r.json.registro.estoqueId), orig = est('itemtres');
  assert.notEqual(novo.id, 'itemtres');
  assert.deepEqual([novo.qtd, novo.pago, novo.comprado, novo.vendido, novo.origem], [1, 30, 10, true, 'itemtres']);
  assert.deepEqual([orig.qtd, orig.pago, orig.comprado, !!orig.vendido], [2, 60, 20, false]);
  await chamar({ acao: 'financas-apagar', id: r.json.registro.id });
  const volta = est('itemtres');
  assert.deepEqual([volta.qtd, volta.pago, volta.comprado], [3, 90, 30]);
  assert.equal(est(novo.id), null);
});

test('estoqueId enviado pelo navegador é ignorado (a ligação é só do servidor)', async () => {
  h('estoque:registros').set('itemoutro', JSON.stringify({ id: 'itemoutro', nome: 'Pato', qtd: 1, pago: 5 }));
  const r = await chamar({ acao: 'financas-salvar', registro: venda({ estoqueId: 'itemoutro' }) });
  assert.equal(r.status, 200);
  assert.equal(r.json.registro.estoqueId, undefined);
  await chamar({ acao: 'financas-apagar', id: r.json.registro.id });
  assert.equal(!!est('itemoutro').vendido, false);
});

test('baixa com id de estoque inválido é recusada', async () => {
  const r = await chamar({ acao: 'financas-salvar', registro: venda(), baixaEstoque: '__proto__' });
  assert.equal(r.status, 400);
});
