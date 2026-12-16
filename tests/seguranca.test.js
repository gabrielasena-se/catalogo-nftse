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
  if (c === 'GETDEL') { const v = dados.has(chave) ? dados.get(chave) : null; dados.delete(chave); return v; }
  if (c === 'LRANGE') return dados.get(chave) || [];
  if (c === 'MGET') return [chave, ...resto].map((k) => dados.get(k) ?? null);
  if (c === 'DEL') return dados.delete(chave) ? 1 : 0;
  if (c === 'INCR') { const n = Number(dados.get(chave) || 0) + 1; dados.set(chave, String(n)); return n; }
  if (c === 'SISMEMBER') return (dados.get(chave) || new Set()).has(resto[0]) ? 1 : 0;
  if (c === 'SADD') { const s = dados.get(chave) || new Set(); s.add(resto[0]); dados.set(chave, s); return 1; }
  if (c === 'SREM') { (dados.get(chave) || new Set()).delete(resto[0]); return 1; }
  if (c === 'SCARD') return (dados.get(chave) || new Set()).size;
  if (c === 'HINCRBY') { const h = dados.get(chave) || {}; h[resto[0]] = (h[resto[0]] || 0) + Number(resto[1]); dados.set(chave, h); return h[resto[0]]; }
  if (c === 'HGET') return (dados.get(chave) || {})[resto[0]] ?? null;
  if (c === 'HDEL') { const h = dados.get(chave) || {}; const tinha = resto[0] in h; delete h[resto[0]]; return tinha ? 1 : 0; }
  if (c === 'HLEN') return Object.keys(dados.get(chave) || {}).length;
  if (c === 'HVALS') return Object.values(dados.get(chave) || {});
  if (c === 'EXPIRE') return 1;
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

test('webhook MP: robô de conferência entra com passe de uso único, só para o pedido dele', async () => {
  process.env.MP_WEBHOOK_SECRET = 'segredo-de-teste';
  process.env.MP_ACCESS_TOKEN = 'TOKEN-FALSO';
  const original = globalThis.fetch;
  let consultas = 0;
  // a sacola fala com o Redis por fetch: comando do banco vai para o Redis em memória; o resto conta como consulta ao Mercado Pago
  globalThis.fetch = async (url, op) => {
    if (String(url).includes('mercadopago.com')) { consultas++; return new Response('{}'); }
    return Response.json({ result: exec(JSON.parse(op.body).map(String)) });
  };
  const { default: sacola } = await import('../api/sacola.js');
  const chamar = async (passe, id) => {
    const res = resposta();
    await sacola({ method: 'POST', headers: passe === undefined ? {} : { 'x-passe-conferencia': passe }, query: { webhook: 'mp' },
      body: { type: 'order', data: { id } } }, res);
    return res.statusCode;
  };
  const bom = 'ab'.repeat(32), outro = 'cd'.repeat(32), PEDIDO = 'ORD01PASSEDOROBO';
  try {
    assert.equal(await chamar(undefined, PEDIDO), 401);            // sem passe nem assinatura
    assert.equal(await chamar(bom, PEDIDO), 401);                  // passe inventado
    assert.equal(await chamar('__proto__', PEDIDO), 401);          // formato errado
    assert.equal(consultas, 0);
    dados.set('mp:passe:' + outro, PEDIDO);
    assert.equal(await chamar(outro, 'ORD01OUTROPEDIDO'), 401);    // passe de um pedido usado em outro
    assert.equal(consultas, 0);
    dados.set('mp:passe:' + bom, PEDIDO);
    assert.equal(await chamar(bom, PEDIDO), 200);                  // certo: consulta o Mercado Pago
    assert.ok(consultas > 0);
    const antes = consultas;
    assert.equal(await chamar(bom, PEDIDO), 401);                  // o mesmo passe não serve duas vezes
    assert.equal(consultas, antes);
  } finally {
    globalThis.fetch = original;
    delete process.env.MP_WEBHOOK_SECRET;
    delete process.env.MP_ACCESS_TOKEN;
  }
});

// ---------- Carteira confirmada antes de pagar ----------
test('pagamento: carteira nova ou primeiras compras só seguem depois de confirmar o endereço', async () => {
  process.env.MP_ACCESS_TOKEN = 'TOKEN-FALSO';
  const original = globalThis.fetch;
  globalThis.fetch = async (url, op) => Response.json({ result: exec(JSON.parse(op.body).map(String)) });
  const { default: sacola } = await import('../api/sacola.js');
  const A = '0x' + 'a1'.repeat(20), B = '0x' + 'b2'.repeat(20), LISTA = `pedidos:discord:${SESSAO.discordUserId}`;
  const pagar = async (acao, carteira, extra = {}) => {
    const res = resposta();
    await sacola({ method: 'POST', headers: {}, query: {}, body: { acao, carteira, slugs: ['x'], ...extra } }, res);
    return res;
  };
  const compras = (n, carteira, situacao = 'pago') => {
    const ids = Array.from({ length: n }, (_, i) => 'Pteste00' + i);
    ids.forEach((id) => dados.set('pedido:' + id, JSON.stringify({ id, carteira, situacao, teste: true })));
    dados.set(LISTA, ids);
  };
  try {
    for (const acao of ['pix', 'cartao']) {
      dados.delete(LISTA);
      const r = await pagar(acao, A);
      assert.equal(r.statusCode, 409); assert.equal(r.corpo.confirmarCarteira, true);
      assert.equal((await pagar(acao, A, { carteiraConfirmada: B })).statusCode, 409);      // confirmou outra
      assert.equal((await pagar(acao, A, { carteiraConfirmada: true })).statusCode, 409);   // "true" não serve
      assert.notEqual((await pagar(acao, A, { carteiraConfirmada: A })).statusCode, 409);   // confirmou: segue
      compras(2, A); assert.equal((await pagar(acao, A)).statusCode, 409);                  // 3ª compra ainda pede
      compras(3, A); assert.notEqual((await pagar(acao, A)).statusCode, 409);               // 4ª, mesma carteira: não pede
      const nova = await pagar(acao, B);                                                    // 4ª com carteira nova: pede
      assert.equal(nova.statusCode, 409); assert.equal(nova.corpo.carteiraNova, true);
      compras(5, A, 'cancelado'); assert.equal((await pagar(acao, A)).statusCode, 409);     // pedido não pago não conta
    }
  } finally {
    dados.delete(LISTA); globalThis.fetch = original; delete process.env.MP_ACCESS_TOKEN;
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

// ---------- Raridade pelo preço ----------
test('raridade: segue o preço do robô, e a tabela do admin só vale sem preço confiável', async () => {
  const { lerFaixasVivas, faixaDoPreco } = await import('../lib/precos.js');
  assert.deepEqual([50, 50.01, 200, 200.01, 600, 600.01].map(faixaDoPreco), [1, 2, 2, 3, 3, 4]);
  const antes = [dados.get('catalogo:faixas'), dados.get('catalogo:precos-vivo')];
  dados.set('catalogo:faixas', JSON.stringify({ barato: 3, solitario: 2, 'sem-anuncio': 4 }));
  dados.set('catalogo:precos-vivo', JSON.stringify({ dolar: 5, usd: { barato: 1, caro: 500, solitario: 900, novo: 20 }, anuncios: { barato: 8, caro: 3, solitario: 1, novo: 1 } }));
  assert.deepEqual(await lerFaixasVivas(), { barato: 1, solitario: 2, 'sem-anuncio': 4, caro: 4, novo: 2 });
  dados.set('catalogo:precos-vivo', 'isto não é json');   // preço ilegível: fica a tabela, sem erro
  assert.deepEqual(await lerFaixasVivas(), { barato: 3, solitario: 2, 'sem-anuncio': 4 });
  ['catalogo:faixas', 'catalogo:precos-vivo'].forEach((c, i) => antes[i] === undefined ? dados.delete(c) : dados.set(c, antes[i]));
});

// ---------- Avaliações enviadas pelas pessoas ----------
test('avaliação: usa o nick e o ID da sessão, nunca os do corpo, e não vai direto para o site', async () => {
  const { default: registro } = await import('../api/registro.js');
  const res = resposta();
  await registro({ method: 'POST', query: {}, headers: { 'x-real-ip': '9.9.9.1' }, body: { acao: 'avaliacao', texto: 'Adorei comprar aqui! Atendimento rápido, tiraram todas as minhas dúvidas.', nick: 'OutraPessoa', de: '999999', ativo: true } }, res);
  assert.equal(res.statusCode, 200);
  const guardada = JSON.parse(dados.get('site:avaliacoes')['123456']);
  assert.equal(guardada.nick, 'Teste');
  assert.equal(guardada.de, '123456');
  assert.equal(dados.get('site:avaliacoes')['999999'], undefined);
  assert.equal(dados.has('site:depoimentos'), false);
});

test('avaliação: recusa texto curto, gigante ou que não é texto, e limita os envios', async () => {
  const { default: registro } = await import('../api/registro.js');
  for (const texto of ['oi', '', null, { a: 1 }, ['x'.repeat(80)], 'a'.repeat(59), 'curto' + ' '.repeat(80) + 'demais', 'a\n\n'.repeat(25), 'a'.repeat(501), '\u202e\u200b'.repeat(30)]) {
    const res = resposta();
    await registro({ method: 'POST', query: {}, headers: { 'x-real-ip': '9.9.9.' + Math.random() }, body: { acao: 'avaliacao', texto } }, res);
    assert.equal(res.statusCode, 400, `aceitou ${JSON.stringify(texto)?.slice(0, 40)}`);
  }
  let ultimo;
  for (let i = 0; i < 6; i++) { ultimo = resposta(); await registro({ method: 'POST', query: {}, headers: { 'x-real-ip': '9.9.9.2' }, body: { acao: 'avaliacao', texto: 'Muito bom mesmo, recomendo para todo mundo que joga Habbo e curte NFT ' + i } }, ultimo); }
  assert.equal(ultimo.statusCode, 429);
});

test('avaliação: admin só aprova o texto que leu (se a pessoa trocou, recusa), e não repete', async () => {
  const { enviarAvaliacao, tirarDaEspera, avaliacoesEsperando } = await import('../lib/avaliacoes.js');
  const s = { discordUserId: '777777', habboName: 'Fulana' };
  const resto = ' com mais de sessenta caracteres, para passar do mínimo que o site pede.';
  const primeira = (await enviarAvaliacao(s, 'Primeiro texto, bonzinho,' + resto)).nova;
  const segunda = (await enviarAvaliacao(s, 'Segundo texto, trocado depois,' + resto)).nova;
  assert.equal((await avaliacoesEsperando()).filter((a) => a.de === '777777').length, 1);
  await assert.rejects(tirarDaEspera('777777', primeira.id), /mudou o texto/);
  assert.equal((await tirarDaEspera('777777', segunda.id)).texto, 'Segundo texto, trocado depois,' + resto);
  await assert.rejects(tirarDaEspera('777777', segunda.id), /não está mais/);
  await assert.rejects(tirarDaEspera('__proto__', 'x'), /inválida/);
});

test('avaliação: aceita exatamente o mínimo, e a página pede o mesmo mínimo que o servidor', async () => {
  const { enviarAvaliacao, MIN_TEXTO } = await import('../lib/avaliacoes.js');
  await enviarAvaliacao({ discordUserId: '888888', habboName: 'Fulana' }, 'a'.repeat(MIN_TEXTO));
  const html = readFileSync(new URL('../privado/catalogo.html', import.meta.url), 'utf8');
  assert.equal(Number(html.match(/const AVALIACAO_MIN = (\d+);/)[1]), MIN_TEXTO);
});

test('avaliação: o ID do Discord de quem avaliou não vai para a página', () => {
  const app = readFileSync(new URL('../api/app.js', import.meta.url), 'utf8');
  assert.match(app, /map\(d => \(\{ nick: d\.nick, texto: d\.texto, item: d\.item \|\| "" \}\)\)/);
});

// ---------- Itens da página inicial (vitrine) ----------
test('vitrine: só grava três slugs válidos e sem repetir', async () => {
  const { default: admin } = await import('../api/admin.js');
  const enviar = async (slugs) => { const res = resposta(); await admin({ method: 'POST', query: {}, headers: {}, body: { acao: 'vitrine-salvar', slugs } }, res); return res.statusCode; };
  for (const ruim of [null, 'heli-drone', ['a'], ['a', 'b', 'c', 'd'], ['a', 'b', '</script>'], ['a', '__proto__', ''], ['a', { x: 1 }, ''], ['a', 'a', ''], ['a', 'b', 'c'.repeat(81)]])
    assert.equal(await enviar(ruim), 400, `aceitou ${JSON.stringify(ruim)}`);
  assert.equal(dados.has('site:vitrine'), false);
  assert.equal(await enviar(['heli-drone', '', 'origami-azul']), 200);
  assert.deepEqual(JSON.parse(dados.get('site:vitrine')), ['heli-drone', '', 'origami-azul']);
  dados.delete('site:vitrine');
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

test('figura com peça trocada: troca só a peça exata, aceita só figura válida e continua sem o Habbo', async () => {
  const { trocarPecasSemDesenho, figurasTrocadas } = await import('../lib/figura.js');
  assert.equal(trocarPecasSemDesenho('hr-1.ch-6625-1335-1413.lg-2'), 'hr-1.ch-6626-1335-1413.lg-2');
  assert.equal(trocarPecasSemDesenho('ch-66251-2.xch-6625'), 'ch-66251-2.xch-6625');
  assert.equal(trocarPecasSemDesenho(null), '');
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith('caiu')) throw new Error('sem rede');
      return { ok: true, json: async () => ({ figureString: u.endsWith('mal') ? 'ch-6625"><script>' : u.endsWith('ana') ? 'ch-6625-1' : 'ch-3030-1' }) };
    };
    assert.deepEqual(await figurasTrocadas(['ana', 'mal', 'caiu', 'bia', '', null]), { ana: 'ch-6626-1' });
  } finally { globalThis.fetch = original; }
});
