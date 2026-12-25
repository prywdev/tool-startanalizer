import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { equatorialVector } from '../src/lib/astro.ts';
import { figurePoint, type FigureRow } from '../src/lib/figures.ts';

const figures: FigureRow[] = JSON.parse(readFileSync('public/data/figures.json', 'utf8'));
const sky = JSON.parse(readFileSync('public/data/sky.json', 'utf8'));

test('la silueta de Tauro coincide con sus estrellas de anclaje', () => {
  const tau = figures.find((f) => f.con === 'Tau')!;
  // Zeta Tauri es la punta del cuerno: píxel (13, 92) de 512 en la ilustración original.
  const zeta = sky.stars.find((s: unknown[]) => s[6] === 'ζ Tauri');
  const miss = figurePoint(tau.matrix, 13 / 512, 92 / 512).angleTo(equatorialVector(zeta[0], zeta[1]));
  assert.ok(miss * 57.3 < 0.05, `${miss * 57.3}°`);
});

test('cada figura tiene su imagen y queda sobre su constelación', () => {
  assert.equal(figures.length, 85);
  for (const f of figures) {
    assert.ok(existsSync(`public/figures/${f.file}`), f.file);
    const at = sky.cons[f.con].at;
    const away = figurePoint(f.matrix, 0.5, 0.5).angleTo(equatorialVector(at[0], at[1])) * 57.3;
    assert.ok(away < 30, `${f.con} está a ${away.toFixed(1)}°`);
  }
});
