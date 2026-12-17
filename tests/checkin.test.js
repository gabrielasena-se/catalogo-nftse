// Check-in diário (lib/checkin.js): um por dia, dia do servidor, Cubos uma vez só, pulou um dia volta ao Dia 1.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

const dados = new Map();
const exec = ([c, k, ...r]) => {
  if (c === 'HGET') return (dados.get(k) || {})[r[0]] ?? null;
  if (c === 'HSETNX') { const h = dados.get(k) || {}; if (r[0] in h) return 0; h[r[0]] = r[1]; dados.set(k, h); return 1; }
  throw new Error('comando inesperado: ' + c);
};
mock.module('../lib/redis.js', { exports: { redis: async (...c) => exec(c) } });
const { CUBOS_POR_DIA, estadoCheckin, fazerCheckin } = await import('../lib/checkin.js');

const BR = (iso) => Date.parse(iso + '-03:00'), DIA = 864e5;
const cubos = (id) => Object.values(dados.get('cubinhos:mov:' + id) || {}).reduce((s, m) => s + JSON.parse(m).cubinhos, 0);

test('a sequência inteira soma 20 Cubos', () => {
  assert.equal(CUBOS_POR_DIA.length, 7);
  assert.equal(CUBOS_POR_DIA.reduce((a, b) => a + b, 0), 20);
});

test('começa em qualquer dia da semana, vai do Dia 1 ao 7 e recomeça', async (c) => {
  const t0 = BR('2026-12-17T21:30:00');   // quinta à noite (em UTC já é sexta)
  c.mock.timers.enable({ apis: ['Date'], now: t0 });
  const ganhos = [];
  for (let i = 0; i < 8; i++) { c.mock.timers.setTime(t0 + i * DIA); ganhos.push((await fazerCheckin('111111')).ganhou); }
  assert.deepEqual(ganhos, [1, 2, 2, 3, 3, 4, 5, 1]);
  assert.equal(cubos('111111'), 21);
});

test('o dia vira à meia-noite de Brasília', async (c) => {
  c.mock.timers.enable({ apis: ['Date'], now: BR('2026-12-20T23:59:00') });
  assert.equal((await fazerCheckin('333333')).ganhou, 1);
  c.mock.timers.setTime(BR('2026-12-20T23:59:59'));
  assert.equal((await fazerCheckin('333333')).ganhou, 0);
  c.mock.timers.setTime(BR('2026-12-21T00:00:01'));
  assert.deepEqual(await estadoCheckin('333333'), { dia: 2, feito: false, cubos: CUBOS_POR_DIA, hoje: '2026-12-21' });
  assert.equal((await fazerCheckin('333333')).ganhou, 2);
});

test('pular um dia volta para o Dia 1 e não tira o que já ganhou', async (c) => {
  const t0 = BR('2026-12-17T10:00:00');
  c.mock.timers.enable({ apis: ['Date'], now: t0 });
  for (let i = 0; i < 3; i++) { c.mock.timers.setTime(t0 + i * DIA); await fazerCheckin('444444'); }
  c.mock.timers.setTime(t0 + 4 * DIA);
  assert.equal((await estadoCheckin('444444')).dia, 1);
  assert.equal((await fazerCheckin('444444')).ganhou, 1);
  assert.equal(cubos('444444'), 6);
});

test('ataque: repetir ou disparar vários toques juntos paga uma vez só', async (c) => {
  c.mock.timers.enable({ apis: ['Date'], now: BR('2026-12-22T10:00:00') });
  const r = await Promise.all(Array.from({ length: 20 }, () => fazerCheckin('222222')));
  assert.equal(r.reduce((s, x) => s + x.ganhou, 0), 1);
  for (let i = 0; i < 10; i++) assert.equal((await fazerCheckin('222222')).ganhou, 0);
  assert.equal(cubos('222222'), 1);
});

test('ataque: conta com formato inválido não grava nada', async () => {
  const antes = dados.size;
  await assert.rejects(fazerCheckin('1:*'), (e) => e.publico === true);
  assert.equal(await estadoCheckin('__proto__'), null);
  assert.equal(dados.size, antes);
});
