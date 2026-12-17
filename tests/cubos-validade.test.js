// Validade dos Cubos (lib/cubinhos.js): 365 dias a partir do recebimento, mais antigos gastos primeiro.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

const hashes = new Map();
mock.module('../lib/redis.js', { exports: { redis: async (cmd, chave) => { assert.equal(cmd, 'HGETALL'); return Object.entries(hashes.get(chave) || {}).flat(); } } });
const { aplicarValidade, contaCubinhos, INICIO_VALIDADE, VALIDADE_DIAS } = await import('../lib/cubinhos.js');

const DIA = 864e5, BR = (iso) => Date.parse(iso + '-03:00');
const ganho = (t, n) => ({ t, cubinhos: n }), gasto = (t, n) => ({ t, cubinhos: -n });
const soma = (lista) => lista.reduce((s, x) => s + x.cubinhos, 0);

test('vale até o fim do 365º dia em Brasília e sai do saldo na virada', () => {
  const e = [ganho(BR('2027-03-10T15:30:00'), 100)];
  const antes = aplicarValidade(e, BR('2028-03-09T23:59:59'));
  assert.deepEqual(antes.vencimentos, [{ dia: '2028-03-09', cubinhos: 100 }]);
  assert.equal(antes.expirados.length, 0);
  const depois = aplicarValidade(e, BR('2028-03-10T00:00:00'));
  assert.equal(soma(depois.expirados), -100);
  assert.deepEqual(depois.vencimentos, []);
  assert.equal(depois.expirados[0].data, '2028-03-09');
});

test('compras antigas contam a partir do início da regra', () => {
  const r = aplicarValidade([ganho(BR('2024-01-05T12:00:00'), 300), ganho(BR('2026-11-01T12:00:00'), 50)], INICIO_VALIDADE);
  assert.deepEqual(r.vencimentos, [{ dia: new Date(INICIO_VALIDADE - 3 * 3600e3 + VALIDADE_DIAS * DIA).toISOString().slice(0, 10), cubinhos: 350 }]);
  assert.equal(r.expirados.length, 0);
});

test('gasta os mais antigos primeiro, e o que foi gasto não expira', () => {
  const a = BR('2027-01-10T12:00:00'), b = BR('2027-06-10T12:00:00');
  const e = [gasto(BR('2027-07-01T12:00:00'), 120), ganho(b, 100), ganho(a, 100)];
  const r = aplicarValidade(e, BR('2027-08-01T00:00:00'));
  assert.deepEqual(r.vencimentos, [{ dia: '2028-06-09', cubinhos: 80 }]);
  assert.equal(soma(aplicarValidade(e, a + 400 * DIA).expirados), 0);
  assert.equal(soma(aplicarValidade(e, b + 400 * DIA).expirados), -80);
});

test('um ganho novo não renova os Cubos antigos, e gasto depois do vencimento usa só os novos', () => {
  const a = BR('2027-01-10T12:00:00'), b = BR('2027-12-01T12:00:00'), g = BR('2028-02-01T12:00:00');
  const r = aplicarValidade([ganho(a, 100), ganho(b, 100), gasto(g, 60)], g + DIA);
  assert.equal(soma(r.expirados), -100);
  assert.equal(soma(r.vencimentos), 40);
});

test('gasto sem saldo vira dívida e o saldo continua igual à soma do extrato', () => {
  const a = BR('2027-01-10T12:00:00');
  const e = [gasto(a, 50), ganho(a + DIA, 30), ganho(a + 2 * DIA, 70)];
  const r = aplicarValidade(e, a + 3 * DIA);
  assert.equal(soma(r.vencimentos), 50);
  assert.equal(soma(e) + soma(r.expirados), 50);
});

test('contas sorteadas: extrato somado = Cubos que ainda vão vencer, e nunca expira o que foi gasto', () => {
  let s = 7; const alea = (n) => { s = (s * 48271) % 2147483647; return s % n; };
  for (let k = 0; k < 300; k++) {
    let t = BR('2026-06-01T09:00:00'); const e = [];
    for (let i = 0; i < 40; i++) {
      t += alea(40) * DIA + alea(86400) * 1000;
      const parcial = soma(e) + soma(aplicarValidade(e, t).expirados);
      e.push(alea(3) ? ganho(t, 1 + alea(200)) : gasto(t, alea(Math.max(1, parcial + 1))));
    }
    const r = aplicarValidade(e, t);
    assert.equal(soma(e) + soma(r.expirados), soma(r.vencimentos));
    assert.ok(r.vencimentos.every((v) => v.cubinhos > 0));
  }
});

test('contaCubinhos: saldo já sem os vencidos, linha no extrato e nível intacto', async (c) => {
  hashes.set('financas:registros', { v1: JSON.stringify({ id: 'v1', tipo: 'venda', discordId: '123456', valor: 600.9, data: '2026-12-20', criadoEm: BR('2026-12-20T10:00:00') }) });
  hashes.set('cubinhos:mov:123456', { m1: JSON.stringify({ id: 'm1', t: BR('2027-12-01T10:00:00'), cubinhos: 40 }) });
  c.mock.timers.enable({ apis: ['Date'], now: BR('2028-01-05T10:00:00') });
  const conta = await contaCubinhos('123456');
  assert.equal(conta.saldo, 40);
  assert.equal(conta.nivel.id, 'colecionador');
  assert.deepEqual(conta.extrato.map((x) => [x.tipo, x.cubinhos]), [['expirado', -600], ['bonus', 40], ['compra', 600]]);
  assert.deepEqual(conta.vencimentos, [{ dia: '2028-11-30', cubinhos: 40 }]);
});
