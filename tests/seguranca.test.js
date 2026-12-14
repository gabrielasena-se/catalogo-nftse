// TESTES DE SEGURANÇA — rodados por "npm run seguranca" (scripts/seguranca/verificar.mjs),
// pelo gancho do Claude e pelo GitHub Actions. Cada regra aqui protege uma falha concreta;
// ao mexer numa rota, acrescente o caso de ataque correspondente (veja .claude/skills/seguranca).
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

// ---------- Redis em memória (com INCR, conjuntos, hash e MULTI/EXEC) ----------
const dados = new Map();
function exec([cmd, chave, ...resto]) {
  const c = cmd.toUpperCase();
  if (c === 'GET') return dados.has(chave) ? dados.get(chave) : null;
  if (c === 'SET') { if (resto.includes('NX') && dados.has(chave)) return null; dados.set(chave, String(resto[0])); return 'OK'; }
  if (c === 'DEL') return dados.delete(chave) ? 1 : 0;
  if (c === 'INCR') { const n = Number(dados.get(chave) || 0) + 1; dados.set(chave, String(n)); return n; }
  if (c === 'SISMEMBER') return (dados.get(chave) || new Set()).has(resto[0]) ? 1 : 0;
  if (c === 'SADD') { const s = dados.get(chave) || new Set(); s.add(resto[0]); dados.set(chave, s); return 1; }
  if (c === 'SREM') { (dados.get(chave) || new Set()).delete(resto[0]); return 1; }
  if (c === 'SCARD') return (dados.get(chave) || new Set()).size;
  if (c === 'HINCRBY') { const h = dados.get(chave) || {}; h[resto[0]] = (h[resto[0]] || 0) + Number(resto[1]); dados.set(chave, h); return h[resto[0]]; }
  if (c === 'HSET') { const h = dados.get(chave) || {}; h[resto[0]] = resto[1]; dados.set(chave, h); return 1; }
  throw new Error('comando não implementado no Redis de teste: ' + c);
}
const redis = async (...c) => exec(c.map(String));
const transacao = async (lista) => lista.map((c) => exec(c.map(String)));
mock.module('../lib/redis.js', { exports: { redis, transacao, lerJSON: async () => null, gravarJSON: async () => true } });

const SESSAO = { estado: 'ATIVA', discordUserId: '123456', habboName: 'Teste' };
mock.module('../api/_sessao.js', { exports: { exigirSessao: async () => SESSAO, semCache() {}, validarSessao: async () => SESSAO, tokenDaRequisicao: () => '', encerrarSessao: async () => {} } });
mock.module('../api/_admin.js', { exports: { ehAdmin: async () => true, exigirAdmin: async () => SESSAO, temCargoAdmin: async () => true, temCargoTestador: async () => false } });

function resposta() {
  const r = { statusCode: 200, corpo: undefined, headers: {} };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (j) => { r.corpo = j; return r; };
  r.end = () => r;
  r.send = (b) => { r.corpo = b; return r; };
  r.setHeader = (k, v) => { r.headers[k.toLowerCase()] = v; };
  return r;
}

// ---------- Cabeçalhos / CSP ----------
test('CSP e cabeçalhos de segurança configurados na Vercel', () => {
  const cfg = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const h = Object.fromEntries(cfg.headers.find((x) => x.source === '/(.*)').headers.map((x) => [x.key.toLowerCase(), x.value]));
  const csp = h['content-security-policy'];
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'self'/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.doesNotMatch(csp.match(/connect-src[^;]*/)[0], /\*|https:(?!\/\/)/);
  assert.match(h['strict-transport-security'], /max-age=\d+/);
  assert.equal(h['x-content-type-options'], 'nosniff');
});

// ---------- Webhook do Mercado Pago ----------
const { assinaturaWebhookValida } = await import('../lib/pix.js');
function avisoAssinado(segredo, { id = 'ORD01ABCDEF123', reqId = 'req-1', ts = '1765300000' } = {}) {
  const v1 = createHmac('sha256', segredo).update(`id:${id.toLowerCase()};request-id:${reqId};ts:${ts};`).digest('hex');
  return { headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': reqId }, query: { 'data.id': id, webhook: 'mp' } };
}

test('webhook MP: assinatura correta é aceita', () => {
  process.env.MP_WEBHOOK_SECRET = 'segredo-de-teste';
  assert.equal(assinaturaWebhookValida(avisoAssinado('segredo-de-teste')), true);
});

test('webhook MP: assinatura com outra chave, adulterada ou ausente é recusada', () => {
  process.env.MP_WEBHOOK_SECRET = 'segredo-de-teste';
  assert.equal(assinaturaWebhookValida(avisoAssinado('outra-chave')), false);
  const req = avisoAssinado('segredo-de-teste');
  req.query['data.id'] = 'ORD99999999999';   // trocou o pedido depois de assinado
  assert.equal(assinaturaWebhookValida(req), false);
  assert.equal(assinaturaWebhookValida({ headers: {}, query: {} }), false);
  assert.equal(assinaturaWebhookValida({ headers: { 'x-signature': 'ts=1,v1=zz' }, query: {} }), false);
});

test('webhook MP: sem MP_WEBHOOK_SECRET devolve null (rota aplica limite por IP)', () => {
  delete process.env.MP_WEBHOOK_SECRET;
  assert.equal(assinaturaWebhookValida(avisoAssinado('x')), null);
});

test('webhook MP: aviso forjado recebe 401 e não consulta o Mercado Pago', async () => {
  process.env.MP_WEBHOOK_SECRET = 'segredo-de-teste';
  process.env.MP_ACCESS_TOKEN = 'TOKEN-FALSO';
  const original = globalThis.fetch;
  let chamadas = 0;
  globalThis.fetch = async () => { chamadas++; return new Response('{}'); };
  try {
    const { default: sacola } = await import('../api/sacola.js');
    const req = { ...avisoAssinado('chave-do-atacante'), method: 'POST', body: { type: 'order', data: { id: 'ORD01ABCDEF123' } } };
    const res = resposta();
    await sacola(req, res);
    assert.equal(res.statusCode, 401);
    assert.equal(chamadas, 0);
  } finally {
    globalThis.fetch = original;
    delete process.env.MP_WEBHOOK_SECRET;
    delete process.env.MP_ACCESS_TOKEN;
  }
});

// ---------- Limite de requisições (DDoS / abuso de rotas abertas) ----------
test('limite por IP: barra depois do máximo e separa IPs', async () => {
  const { dentroDoLimite } = await import('../lib/limite.js');
  const req = (ip) => ({ headers: { 'x-real-ip': ip } });
  for (let i = 0; i < 3; i++) assert.equal(await dentroDoLimite(req('1.1.1.1'), 't', { max: 3, segundos: 60 }), true);
  assert.equal(await dentroDoLimite(req('1.1.1.1'), 't', { max: 3, segundos: 60 }), false);
  assert.equal(await dentroDoLimite(req('2.2.2.2'), 't', { max: 3, segundos: 60 }), true);
});

// ---------- Validação de entrada (injeção em chaves / XSS armazenado) ----------
test('favoritos: slug fora do formato é recusado (não vira campo de "contagens")', async () => {
  const { default: favoritos } = await import('../api/favoritos.js');
  for (const slug of ['<img src=x onerror=alert(1)>', '__proto__', 'a'.repeat(200), 'x y', { $gt: '' }]) {
    const res = resposta();
    await favoritos({ method: 'POST', body: { slug }, query: {}, headers: {} }, res);
    assert.equal(res.statusCode, 400, `aceitou ${JSON.stringify(slug)}`);
  }
  const ok = resposta();
  await favoritos({ method: 'POST', body: { slug: 'cadeira-forge' }, query: {}, headers: {} }, ok);
  assert.equal(ok.statusCode, 200);
});

test('favoritos: ocultar peça aceita "hr-123" e recusa lixo', async () => {
  const { default: favoritos } = await import('../api/favoritos.js');
  const bom = resposta();
  await favoritos({ method: 'POST', body: { ocultar: 'hr-123' }, query: {}, headers: {} }, bom);
  assert.equal(bom.statusCode, 200);
  const ruim = resposta();
  await favoritos({ method: 'POST', body: { ocultar: 'hr-1"><script>' }, query: {}, headers: {} }, ruim);
  assert.equal(ruim.statusCode, 400);
});

test('catálogo (admin): imagem javascript:/data:/com aspas é recusada', async () => {
  const { default: catalogo } = await import('../api/catalogo.js');
  for (const img of ["javascript:alert(1)", "data:text/html,<script>", "https://x/a.png';alert(1);'", 'https://x/a.png" onerror="x']) {
    const res = resposta();
    await catalogo({ method: 'POST', query: {}, headers: {}, body: { acao: 'criar', item: { tipo: 'furni', pt: 'Teste', en: 'Test', img } } }, res);
    assert.equal(res.statusCode, 400, `aceitou ${img}`);
  }
});

// ---------- Cliente: handlers inline não recebem dado interpolado ----------
test('catálogo: nenhum on...="" com ${} interpolado (XSS por aspas simples)', () => {
  const html = readFileSync(new URL('../privado/catalogo.html', import.meta.url), 'utf8');
  const linhas = html.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /\son[a-z]+="[^"]*\$\{/.test(l));
  assert.deepEqual(linhas.map(([n]) => n), []);
});

test('LGPD: ID de visitante só é gravado com consentimento de estatísticas', () => {
  const html = readFileSync(new URL('../privado/catalogo.html', import.meta.url), 'utf8');
  const i = html.indexOf('function contarPrevia');
  const corpo = html.slice(i, html.indexOf('localStorage.setItem("nftse_visitante"', i));
  assert.match(corpo, /permitido\("estatisticas"\)/);
  assert.match(html, /<script src="\/consentimento\.js/);
});

// ---------- Login com Discord: volta só para "/", "/v2/" ou "/v3/" (sem redirecionamento aberto) ----------
test('login: "volta" só aceita v2 e v3; qualquer outro valor volta para "/"', async () => {
  Object.assign(process.env, { DISCORD_APPLICATION_ID: '1', DISCORD_CLIENT_SECRET: 's', DISCORD_TOKEN: 't', DISCORD_GUILD_ID: '2' });
  const { default: login } = await import('../api/login-discord.js');
  const estados = async (volta) => {
    const res = resposta();
    await login({ method: 'GET', query: { volta }, headers: { 'x-real-ip': '10.9.9.' + volta.length } }, res);
    const state = new URL(res.headers.location).searchParams.get('state');
    return { state, guardado: dados.get(`login:state:${state}`) };
  };
  assert.equal((await estados('v2')).guardado, 'v2');
  assert.equal((await estados('v3')).guardado, 'v3');
  assert.equal((await estados('v4')).guardado, 'v1');
  assert.equal((await estados('/v3/')).guardado, 'v1');
  assert.equal((await estados('https://mal.exemplo/')).guardado, 'v1');
  assert.equal((await estados('//mal.exemplo')).guardado, 'v1');

  // na volta do Discord, o destino sai do que foi guardado, nunca da URL
  const { state } = await estados('v2');
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 400, text: async () => '' });
  try {
    const res = resposta();
    await login({ method: 'GET', query: { code: 'x', state, volta: 'https://mal.exemplo/' }, headers: {} }, res);
    assert.equal(res.headers.location, '/v2/?login=erro');
    const repetido = resposta();   // o state só vale uma vez
    await login({ method: 'GET', query: { code: 'x', state }, headers: {} }, repetido);
    assert.equal(repetido.headers.location, '/?login=expirou');
  } finally {
    globalThis.fetch = fetchOriginal;
    for (const k of ['DISCORD_APPLICATION_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_TOKEN', 'DISCORD_GUILD_ID']) delete process.env[k];
  }
});

test('sorteio: lista pública mostra só a prévia da carteira ou o nick escondido, nunca o dado inteiro', async () => {
  const { previaCarteira, nickEscondido } = await import('../lib/recompensas.js');
  const carteira = '0x3bba' + 'a'.repeat(32) + '35b8';
  assert.equal(previaCarteira(carteira), '0x3bba…35b8');
  assert.ok(!previaCarteira(carteira).includes(carteira.slice(6, -4)));
  for (const lixo of ['', null, '0x123', '<img src=x onerror=alert(1)>', { toString: () => carteira }]) assert.equal(previaCarteira(lixo), '');
  for (const nick of ['ana.habbo', 'Joãozinho', 'kiki', 'Lu']) {
    const n = nickEscondido(nick);
    assert.notEqual(n, nick); assert.ok(n.includes('•••'));
    assert.ok(n.replace('•••', '').length < nick.length);
  }
  assert.equal(nickEscondido(''), 'Alguém');
});
