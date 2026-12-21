// Loja de recompensas (lib/recompensas.js): a data das novas ofertas e os últimos esgotados.
// A data só vem do admin, sempre com prazo no Redis; a página mostra todos os esgotados da leva (itens ainda na loja), os mais recentes primeiro.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

const dados = new Map();
const h = (k) => { if (!dados.has(k)) dados.set(k, {}); return dados.get(k); };
const prazos = new Map();
const exec = ([c, k, ...r]) => {
  if (c === 'GET') return dados.get(k) ?? null;
  if (c === 'SET') { assert.ok(r.includes('EX'), 'chave nova sem prazo: ' + k); prazos.set(k, Number(r[r.indexOf('EX') + 1])); dados.set(k, r[0]); return 'OK'; }
  if (c === 'DEL') { prazos.delete(k); return dados.delete(k) ? 1 : 0; }
  if (c === 'HGET') return (dados.get(k) || {})[r[0]] ?? null;
  if (c === 'HGETALL') return Object.entries(dados.get(k) || {}).flat();
  if (c === 'HSET') { h(k)[r[0]] = r[1]; return 1; }
  if (c === 'HDEL') { delete h(k)[r[0]]; return 1; }
  if (c === 'MGET') return r.map(() => null);
  throw new Error('comando inesperado: ' + c);
};
mock.module('../lib/redis.js', { exports: { redis: async (...c) => exec(c) } });
mock.module('../lib/bot/ticket/abrir.js', { exports: { abrirTicket: async () => null } });
const { adminRecompensas, paginaRecompensas } = await import('../lib/recompensas.js');

const publico = (e) => e.publico === true;
const DIA = 864e5;

test('data das novas ofertas: grava com prazo, aparece na página e some ao tirar', async () => {
  const quando = Date.now() + 10 * DIA;
  const r = await adminRecompensas({ acao: 'recompensas-renova', quando });
  assert.equal(r.renova, quando);
  // o prazo no Redis vai até 1 dia depois da data
  assert.ok(Math.abs(prazos.get('recompensas:loja-renova') - (10 * DIA / 1000 + 86400)) < 5);
  assert.equal((await paginaRecompensas(null)).lojaRenova, quando);
  assert.equal((await adminRecompensas({ acao: 'recompensas' })).renova, quando);
  await adminRecompensas({ acao: 'recompensas-renova', quando: 0 });
  assert.equal((await paginaRecompensas(null)).lojaRenova, 0);
});

test('data das novas ofertas: recusa passado, mais de um ano e lixo', async () => {
  for (const quando of [Date.now() - DIA, Date.now() + 400 * DIA, 'amanhã', -5, Number.MAX_SAFE_INTEGER, { $gt: 0 }]) {
    if (quando === 'amanhã' || (typeof quando === 'object')) {
      // texto ou objeto vira 0 (tira a contagem), nunca uma data estranha
      const r = await adminRecompensas({ acao: 'recompensas-renova', quando });
      assert.equal(r.renova, 0);
      continue;
    }
    await assert.rejects(adminRecompensas({ acao: 'recompensas-renova', quando }), publico);
  }
  assert.equal(dados.get('recompensas:loja-renova') ?? null, null);
});

test('página: itens à venda e os esgotados da leva, do mais recente ao mais antigo; escondido não aparece', async () => {
  dados.set('recompensas:itens', {}); dados.set('recompensas:vendidos', {}); dados.set('recompensas:esgotou', {});
  const item = (id, estoque, vendidos, esgotou) => {
    h('recompensas:itens')[id] = JSON.stringify({ id, nome: 'Item ' + id, preco: 100, estoque, ativo: true });
    h('recompensas:vendidos')[id] = String(vendidos);
    if (esgotou) h('recompensas:esgotou')[id] = String(esgotou);
  };
  item('a', 2, 1); item('b', 3, 0);
  for (let i = 1; i <= 7; i++) item('e' + i, 1, 1, 1000 * i);
  item('velho', 1, 1);   // esgotou antes de existir a data: fica por último
  h('recompensas:itens').antigo = JSON.stringify({ id: 'antigo', nome: 'Leva passada', preco: 100, estoque: 1, ativo: false }); h('recompensas:vendidos').antigo = '1';
  const { loja } = await paginaRecompensas(null);
  assert.deepEqual(loja.filter((x) => x.restam > 0).map((x) => x.id).sort(), ['a', 'b']);
  assert.deepEqual(loja.filter((x) => x.restam <= 0).map((x) => x.id), ['e7', 'e6', 'e5', 'e4', 'e3', 'e2', 'e1', 'velho']);
  assert.ok(loja.filter((x) => x.restam > 0).every((x) => !('esgotouEm' in x)));
});

test('apagar o item apaga também a data em que esgotou', async () => {
  h('recompensas:esgotou').zz = '123';
  await adminRecompensas({ acao: 'recompensas-item-apagar', id: 'zz' });
  assert.equal(h('recompensas:esgotou').zz, undefined);
});
