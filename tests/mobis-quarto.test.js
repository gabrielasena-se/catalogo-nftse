// Todo mobi com medidas (que aparece no "No quarto") precisa estar em public/mobis/swf.json: sem isso a página dele
// fica sem Girar, Ação e sugestões. Entrou mobi novo? Rode scripts/mobis/mapa-swf.cjs ou acrescente a linha dele.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SO_IMAGEM = new Set(['fundo-aurora-boreal']);   // maior que o quarto: a imagem parada mostra o mobi inteiro

test('mobis: todos os que têm medidas estão no mapa do quarto (swf.json)', () => {
  const html = readFileSync(new URL('../privado/catalogo.html', import.meta.url), 'utf8').replace(/\r/g, '');
  const inicio = html.indexOf('const MEDIDAS_MOBIS = {');
  const medidas = html.slice(inicio, html.indexOf('\n};', inicio));
  const slugs = [...medidas.matchAll(/"([a-z0-9-]+)":\[/g)].map((m) => m[1]);
  assert.ok(slugs.length > 1000);
  const swf = JSON.parse(readFileSync(new URL('../public/mobis/swf.json', import.meta.url), 'utf8'));
  assert.deepEqual(slugs.filter((s) => !swf[s] && !SO_IMAGEM.has(s)), []);
  for (const [slug, v] of Object.entries(swf)) assert.ok(/^[\w*]+$/.test(v[0]) && Number.isInteger(v[1]), slug);
});
