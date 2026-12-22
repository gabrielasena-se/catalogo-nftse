// "Destaques da loja" (página inicial): a escolha do admin só aceita 8 códigos de item no formato certo, sem repetir, e grava com prazo.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

const gravados = [];
const redis = async (...c) => { if (c[0] === 'SET') gravados.push(c); return null; };
let admin = true;
mock.module('../lib/redis.js', { exports: { redis, transacao: async () => [], lerJSON: async () => null, gravarJSON: async () => true } });
mock.module('../api/_admin.js', { exports: { exigirAdmin: async (req, res) => { if (admin) return { discordUserId: '1' }; res.status(403).json({ erro: 'Só a equipe.' }); return null; }, temCargoAdmin: async () => admin } });
const { default: handler } = await import('../api/admin.js');

async function salvar(slugs) {
  let status = 0, json = null;
  const res = { status(s) { status = s; return this; }, json(j) { json = j; return this; }, setHeader() {}, end() {} };
  await handler({ method: 'POST', body: { acao: 'destaques-salvar', slugs }, headers: {} }, res);
  return { status, json };
}
const oito = ['aquario', 'heli-drone', '', '', '', '', '', ''];

test('grava os 8 destaques, com prazo no Redis', async () => {
  const r = await salvar(oito);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.slugs, oito);
  assert.deepEqual(gravados, [['SET', 'site:destaques', JSON.stringify(oito), 'EX', String(400 * 86400)]]);
});

test('recusa repetido, quantidade errada, código estranho e quem não é da equipe', async () => {
  gravados.length = 0;
  const com = (x) => [x, ...oito.slice(1)];
  for (const ruim of [com('heli-drone'), oito.slice(1), [...oito, ''], com('<img src=x>'), com('__proto__'), com({ a: 1 }), com(null), com('a'.repeat(81)), 'aquario', undefined]) {
    assert.equal((await salvar(ruim)).status, 400);
  }
  admin = false;
  assert.equal((await salvar(oito)).status, 403);
  assert.equal(gravados.length, 0);
});
