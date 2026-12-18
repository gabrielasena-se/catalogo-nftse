// Missões (lib/missoes.js): o servidor confere se foi cumprida, paga uma vez só por conta e cada carteira vale uma vez.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';

const dados = new Map();
let quebrarMov = false;
const h = (k) => { if (!dados.has(k)) dados.set(k, {}); return dados.get(k); };
const exec = ([c, k, ...r]) => {
  if (c === 'GET') return dados.get(k) ?? null;
  if (c === 'SET') { if (r.includes('NX') && dados.has(k)) return null; assert.ok(r.includes('EX'), 'chave nova sem prazo: ' + k); dados.set(k, r[0]); return 'OK'; }
  if (c === 'HMGET') return r.map((f) => (dados.get(k) || {})[f] ?? null);
  if (c === 'HGET') return (dados.get(k) || {})[r[0]] ?? null;
  if (c === 'HKEYS') return Object.keys(dados.get(k) || {});
  if (c === 'HVALS') return Object.values(dados.get(k) || {});
  if (c === 'HGETALL') return Object.entries(dados.get(k) || {}).flat();
  if (c === 'HLEN') return Object.keys(dados.get(k) || {}).length;
  if (c === 'SCARD') return (dados.get(k) || new Set()).size;
  if (c === 'HDEL') { delete h(k)[r[0]]; return 1; }
  if (c === 'HSET') { if (quebrarMov) throw new Error('banco fora do ar'); h(k)[r[0]] = r[1]; return 1; }
  if (c === 'HSETNX') { const o = h(k); if (r[0] in o) return 0; o[r[0]] = r[1]; return 1; }
  throw new Error('comando inesperado: ' + c);
};
mock.module('../lib/redis.js', { exports: { redis: async (...c) => exec(c) } });
const { MISSOES, estadoMissoes, marcarPasseio, passeiosQueFaltam, receberMissao } = await import('../lib/missoes.js');

const W1 = '0x' + 'aB'.repeat(20), W2 = '0x' + '12'.repeat(20);
const cubos = (id) => Object.values(dados.get('cubinhos:mov:' + id) || {}).reduce((s, m) => s + JSON.parse(m).cubinhos, 0);
const publico = (e) => e.publico === true;

const PASSEIOS = ['visuais', 'quarto', 'efeitos', 'baloes'];
const das = async (id, ids) => { const e = await estadoMissoes(id); return ids.map((x) => e.find((m) => m.id === x)); };

test('valores combinados: 23 missões, 245 Cubos no total', () => {
  assert.deepEqual(MISSOES.map((m) => [m.id, m.cubos, m.meta]), [...['site', 'servidor', 'checkin1', 'verificacao', ...PASSEIOS, 'sacola'].map((x) => [x, 5, 1]),
    ['carteira', 20, 1], ['visual', 10, 1], ['favoritos', 10, 5],
    ['depoimento', 10, 1], ['compra', 30, 1], ['bilhete', 5, 1], ['caixacomum', 5, 1], ['caixarara', 10, 1], ['caixaepica', 15, 1], ['caixalendaria', 20, 1],
    ['checkin5', 5, 5], ['checkin10', 10, 10], ['checkin20', 20, 20], ['checkin30', 30, 30]]);
  assert.equal(MISSOES.reduce((s, m) => s + m.cubos, 0), 245);
  assert.deepEqual(MISSOES.filter((m) => m.passeio).map((m) => m.id), PASSEIOS);
});

test('quem acabou de entrar já tem duas concluídas; verificação e sacola dependem do banco', async () => {
  const id = '777777';
  assert.deepEqual((await estadoMissoes(id)).filter((m) => m.feito >= m.meta).map((m) => m.id), ['site', 'servidor']);
  assert.equal((await receberMissao(id, 'site')).ganhou, 5);
  assert.equal((await receberMissao(id, 'site')).ganhou, 0);
  for (const m of ['verificacao', 'sacola']) await assert.rejects(receberMissao(id, m), publico);
  h('cubinhos:auto:' + id).verificado = '1';
  dados.set('sacola:discord:' + id, new Set(['a']));
  for (const m of ['verificacao', 'sacola']) assert.equal((await receberMissao(id, m)).ganhou, 5);
  assert.equal(cubos(id), 15);
});

test('check-in: conta dias seguidos; pular um recomeça, mas a meta já alcançada fica', async (ctx) => {
  const id = '121212', mov = h('cubinhos:mov:' + id), c = (d) => { mov['ck-2027-01-' + String(d).padStart(2, '0')] = JSON.stringify({ cubinhos: 1 }); };
  const hoje = (d) => ctx.mock.timers.setTime(Date.parse('2027-01-01T23:30:00-03:00') + (d - 1) * 864e5);   // 23h30 em Brasília: em UTC já é o dia seguinte
  const feitos = async () => (await das(id, ['checkin1', 'checkin5', 'checkin10', 'checkin20', 'checkin30'])).map((m) => m.feito);
  ctx.mock.timers.enable({ apis: ['Date'] });
  hoje(1);
  Object.assign(mov, { 'ms-checkin5': '{"cubinhos":0}', abc123: '{"cubinhos":0}', 'ck-': '{"cubinhos":0}', 'ck-2027-99-99': '{"cubinhos":0}' });   // outros lançamentos não contam
  assert.deepEqual(await feitos(), [0, 0, 0, 0, 0]);
  for (const d of [1, 2, 3, 4]) c(d);
  hoje(4); assert.deepEqual(await feitos(), [1, 4, 4, 4, 4]);
  hoje(5); assert.deepEqual(await feitos(), [1, 4, 4, 4, 4]);   // ainda dá tempo de marcar hoje
  hoje(6); assert.deepEqual(await feitos(), [1, 0, 0, 0, 0]);   // pulou o dia 5
  for (const d of [6, 8, 9]) c(d);
  hoje(9); assert.deepEqual(await feitos(), [1, 2, 2, 2, 2]);   // 7 dias no total, só 2 seguidos
  for (const m of ['checkin5', 'checkin10', 'checkin20', 'checkin30']) await assert.rejects(receberMissao(id, m), publico);
  for (const d of [10, 11, 12]) c(d);
  hoje(20); assert.deepEqual(await feitos(), [1, 5, 0, 0, 0]);   // fez 5 seguidos e parou: a missão de 5 continua por receber
  assert.equal((await receberMissao(id, 'checkin5')).ganhou, 5);
  assert.equal((await receberMissao(id, 'checkin5')).ganhou, 0);
  await assert.rejects(receberMissao(id, 'checkin10'), publico);
  for (let d = 1; d <= 30; d++) c(d);
  hoje(30); assert.deepEqual(await feitos(), [1, 5, 10, 20, 30]);
  assert.equal((await receberMissao(id, 'checkin30')).ganhou, 30);
  await assert.rejects(marcarPasseio(id, 'checkin20'), publico);
});

test('passeio: avisar só anota, paga uma vez no Receber', async () => {
  const id = '888888';
  assert.deepEqual(await passeiosQueFaltam(id), PASSEIOS);
  await assert.rejects(receberMissao(id, 'quarto'), publico);
  const r = await Promise.all(Array.from({ length: 10 }, () => marcarPasseio(id, 'quarto')));
  assert.equal(r.filter((x) => x.concluida).length, 1);
  assert.equal(cubos(id), 0);
  assert.deepEqual(await passeiosQueFaltam(id), ['visuais', 'efeitos', 'baloes']);
  const p = await Promise.all(Array.from({ length: 10 }, () => receberMissao(id, 'quarto')));
  assert.equal(p.reduce((s, x) => s + x.ganhou, 0), 5);
  assert.equal(cubos(id), 5);
});

test('ataque: o aviso de passeio não conclui as outras missões nem cria campo novo', async () => {
  const antes = dados.size;
  for (const m of ['carteira', 'visual', 'favoritos', 'verificacao', 'sacola', 'verificado', '__proto__', '', null, { id: 'quarto' }, ['quarto']]) await assert.rejects(marcarPasseio('999999', m), publico);
  await assert.rejects(marcarPasseio('1:*', 'quarto'), publico);
  assert.deepEqual(await passeiosQueFaltam('__proto__'), []);
  assert.equal(dados.size, antes);
});

test('mostra o andamento e paga cada missão cumprida', async () => {
  const id = '111111';
  dados.set('carteira:discord:' + id, W1);
  h('visuais:discord:' + id).a = '{}';
  dados.set('favoritos:discord:' + id, new Set(['a', 'b', 'c']));
  assert.deepEqual((await das(id, ['carteira', 'visual', 'favoritos'])).map((m) => [m.feito, m.recebida]), [[1, false], [1, false], [3, false]]);
  assert.equal((await receberMissao(id, 'carteira')).ganhou, 20);
  assert.equal((await receberMissao(id, 'visual')).ganhou, 10);
  await assert.rejects(receberMissao(id, 'favoritos'), publico);
  dados.set('favoritos:discord:' + id, new Set(['a', 'b', 'c', 'd', 'e', 'f']));
  const r = await receberMissao(id, 'favoritos');
  assert.equal(r.ganhou, 10);
  assert.ok(r.missoes.filter((m) => m.recebida).length === 3 && r.missoes.filter((m) => m.recebida).every((m) => m.feito === m.meta));
  assert.equal(cubos(id), 40);
});

test('ataque: pedir a missão sem ter cumprido não paga', async () => {
  for (const m of ['carteira', 'visual', 'favoritos', 'verificacao', 'sacola', ...PASSEIOS]) await assert.rejects(receberMissao('222222', m), publico);
  dados.set('carteira:discord:222222', 'minha carteira');
  await assert.rejects(receberMissao('222222', 'carteira'), publico);
  assert.equal(cubos('222222'), 0);
});

test('ataque: vários toques juntos, ou desfazer e refazer, paga uma vez só', async () => {
  const id = '333333';
  h('visuais:discord:' + id).a = '{}';
  const r = await Promise.all(Array.from({ length: 20 }, () => receberMissao(id, 'visual')));
  assert.equal(r.reduce((s, x) => s + x.ganhou, 0), 10);
  dados.delete('visuais:discord:' + id);
  assert.equal((await das(id, ['visual']))[0].recebida, true);
  h('visuais:discord:' + id).b = '{}';
  assert.equal((await receberMissao(id, 'visual')).ganhou, 0);
  dados.delete('cubinhos:mov:' + id);   // o admin desfez o lançamento
  assert.equal((await receberMissao(id, 'visual')).ganhou, 0);
  assert.equal(cubos(id), 0);
});

test('ataque: a mesma carteira em outra conta não paga de novo', async () => {
  dados.set('carteira:discord:444444', W1.toLowerCase());   // mesma carteira da conta 111111, só mudou maiúscula/minúscula
  await assert.rejects(receberMissao('444444', 'carteira'), publico);
  assert.equal(cubos('444444'), 0);
  dados.set('carteira:discord:444444', W2);
  assert.equal((await receberMissao('444444', 'carteira')).ganhou, 20);
  assert.ok(![...dados.keys()].some((k) => k.startsWith('missao:') && k.toLowerCase().includes(W2.slice(2))), 'a carteira não fica escrita na chave');
});

test('ataque: missão ou conta inventada não grava nada', async () => {
  const antes = dados.size;
  for (const m of ['__proto__', 'constructor', '', null, undefined, { id: 'carteira' }, ['visual']]) await assert.rejects(receberMissao('555555', m), publico);
  await assert.rejects(receberMissao('1:*', 'visual'), publico);
  assert.equal(await estadoMissoes('__proto__'), null);
  assert.equal(dados.size, antes);
});

test('se o banco falhar ao lançar os Cubos, a missão continua por receber', async () => {
  const id = '666666';
  h('visuais:discord:' + id).a = '{}';
  quebrarMov = true;
  await assert.rejects(receberMissao(id, 'visual'));
  quebrarMov = false;
  assert.equal((await receberMissao(id, 'visual')).ganhou, 10);
  assert.equal(cubos(id), 10);
});

const mov = (id, m) => { h('cubinhos:mov:' + id)[m.id] = JSON.stringify({ t: Date.now(), dourados: 0, ...m }); };
const feitas = async (id, ids) => (await das(id, ids)).map((m) => m.feito >= m.meta);

test('depoimento: só conta depois de aprovado (marca do admin ou lista da página)', async () => {
  const id = '818181', antigo = '828282';
  await assert.rejects(receberMissao(id, 'depoimento'), publico);
  h('cubinhos:auto:' + id).depoimento = '1';   // o que o admin grava ao aprovar
  assert.equal((await receberMissao(id, 'depoimento')).ganhou, 10);
  dados.set('site:depoimentos', JSON.stringify([{ id: 'x', de: antigo, nick: 'A', texto: 't' }, { id: 'y', nick: 'Sem conta', texto: 't' }]));
  assert.equal((await receberMissao(antigo, 'depoimento')).ganhou, 10);
  await assert.rejects(receberMissao('838383', 'depoimento'), publico);   // depoimento sem "de" não vale para ninguém
});

test('primeira compra: pelo Discord da venda paga no site ou pelo nome ligado no Finanças', async () => {
  const id = '848484', outro = '858585';
  await assert.rejects(receberMissao(id, 'compra'), publico);
  h('financas:registros').v1 = JSON.stringify({ tipo: 'venda', discordId: id, valor: 10 });
  h('financas:registros').v2 = JSON.stringify({ tipo: 'despesa', discordId: outro, valor: 10 });   // despesa não é compra
  assert.equal((await receberMissao(id, 'compra')).ganhou, 30);
  await assert.rejects(receberMissao(outro, 'compra'), publico);
  h('financas:registros').v3 = JSON.stringify({ tipo: 'venda', comprador: '  Fulano ', valor: 5 });
  h('cubinhos:vinculos').fulano = JSON.stringify({ id: outro, nick: 'Fulano' });
  assert.equal((await receberMissao(outro, 'compra')).ganhou, 30);
});

test('bilhete e caixas: só a compra conta, e a raridade vem da cor da caixa', async () => {
  const id = '868686';
  const CX = ['caixacomum', 'caixarara', 'caixaepica', 'caixalendaria'];
  assert.deepEqual(await feitas(id, ['bilhete', ...CX]), [false, false, false, false, false]);
  // prêmio e reembolso entram com sinal positivo: não contam como abrir nem como comprar bilhete
  mov(id, { id: 'p1', cubinhos: 800, tipo: 'premio', caixa: 'lendaria' });
  mov(id, { id: 'r1', cubinhos: 2400, tipo: 'reembolso', caixa: 'lendaria', cor: 'dourado' });
  mov(id, { id: 'b0', cubinhos: 300, tipo: 'bilhete' });
  assert.deepEqual(await feitas(id, ['bilhete', ...CX]), [false, false, false, false, false]);
  mov(id, { id: 'b1', cubinhos: -100, tipo: 'bilhete', sorteio: 's1', qtd: 1 });
  mov(id, { id: 'c1', cubinhos: -1200, tipo: 'caixa', caixa: 'qualquer', cor: 'rosa' });
  h('recompensas:caixas').velha = JSON.stringify({ id: 'velha', cor: 'azul' });   // abertura antiga, sem a cor guardada
  mov(id, { id: 'c2', cubinhos: -600, tipo: 'caixa', caixa: 'velha' });
  assert.deepEqual(await feitas(id, ['bilhete', ...CX]), [true, false, true, true, false]);
  mov(id, { id: 'c3', cubinhos: -600, tipo: 'caixa', caixa: 'sumiu' });   // caixa apagada do cadastro: conta como Comum
  mov(id, { id: 'c4', cubinhos: -2400, tipo: 'caixa', caixa: 'x', cor: '__proto__' });
  assert.deepEqual(await feitas(id, CX), [true, true, true, false]);
  const antes = cubos(id);
  for (const m of ['bilhete', 'caixacomum', 'caixarara', 'caixaepica']) await receberMissao(id, m);
  await assert.rejects(receberMissao(id, 'caixalendaria'), publico);
  assert.equal(cubos(id) - antes, 5 + 5 + 10 + 15);
});
