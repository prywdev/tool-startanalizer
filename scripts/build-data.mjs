// Genera public/data/*.json y public/figures/. Uso: pnpm data [carpeta-con-archivos-ya-descargados]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import sharp from 'sharp';
import { imageToSky } from './figure-matrix.mjs';

const dir = process.argv[2] ?? '.cache';
const CELESTIAL = 'https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/';
const STELLARIUM = 'https://raw.githubusercontent.com/Stellarium/stellarium/master/skycultures/modern/';
const sources = {
  'hyg.csv': 'https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv',
  'lines.json': CELESTIAL + 'constellations.lines.json',
  'cons.json': CELESTIAL + 'constellations.json',
  'figures.json': STELLARIUM + 'index.json',
};
await mkdir(dir, { recursive: true });
await mkdir('public/data', { recursive: true });
async function download(file, url) {
  if (existsSync(join(dir, file))) return;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  await writeFile(join(dir, file), Buffer.from(await res.arrayBuffer()));
}
await Promise.all(Object.entries(sources).map(([file, url]) => download(file, url)));

const MAX_MAG = 6.5; // límite aproximado a simple vista
const GREEK = Object.fromEntries(
  'Alp α Bet β Gam γ Del δ Eps ε Zet ζ Eta η The θ Iot ι Kap κ Lam λ Mu μ Nu ν Xi ξ Omi ο Pi π Rho ρ Sig σ Tau τ Ups υ Phi φ Chi χ Psi ψ Ome ω'
    .split(' ').reduce((a, v, i, all) => (i % 2 ? a : [...a, [v, all[i + 1]]]), []));
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const ES = {
  Sirius: 'Sirio', Canopus: 'Canopo', Arcturus: 'Arturo', Capella: 'Capela', Procyon: 'Proción',
  Aldebaran: 'Aldebarán', Spica: 'Espiga', Pollux: 'Pólux', Castor: 'Cástor', Regulus: 'Régulo',
  Polaris: 'Estrella Polar', Alcyone: 'Alcíone', 'Rigil Kentaurus': 'Alfa Centauri',
};
// Nombres habituales en español donde la fuente traduce de forma literal ("Toro", "Cangrejo").
const CON_ES = {
  Ari: 'Aries', Tau: 'Tauro', Gem: 'Géminis', Cnc: 'Cáncer', Vir: 'Virgo', Lib: 'Libra', Sco: 'Escorpio', Psc: 'Piscis',
  Lep: 'Liebre', Car: 'Quilla', Com: 'Cabellera de Berenice', Dor: 'Dorado', Oct: 'Octante',
};
const round = (v, d) => Number(Number(v).toFixed(d));

const cons = {};
for (const f of JSON.parse(await readFile(join(dir, 'cons.json'), 'utf8')).features) {
  const id = f.id.slice(0, 3);
  cons[id] ??= { name: CON_ES[id] || f.properties.es || f.properties.name, gen: f.properties.gen, at: f.geometry.coordinates.map((v) => round(v, 2)) };
}

const parse = (line) => line.match(/("([^"]*)"|[^,]*)(,|$)/g).map((s) => s.replace(/,$/, '').replace(/^"|"$/g, ''));
const [head, ...rows] = (await readFile(join(dir, 'hyg.csv'), 'utf8')).trim().split(/\r?\n/);
const col = Object.fromEntries(parse(head).map((k, i) => [k, i]));
const stars = [];
const byHip = new Map(); // para anclar las figuras
for (const row of rows) {
  const r = parse(row);
  const get = (k) => r[col[k]];
  if (get('hip')) byHip.set(Number(get('hip')), [Number(get('ra')) * 15, Number(get('dec'))]);
  if (get('proper') === 'Sol' || !(Number(get('mag')) <= MAX_MAG)) continue;
  const gen = cons[get('con')]?.gen ?? '';
  const [letter, num] = get('bayer').split('-');
  const designation = letter && GREEK[letter]
    ? `${GREEK[letter]}${num ? SUP[num] ?? '' : ''} ${gen}`
    : get('flam') ? `${get('flam')} ${gen}`
    : get('hip') ? `HIP ${get('hip')}` : get('hr') ? `HR ${get('hr')}` : `HYG ${get('id')}`;
  const parsecs = Number(get('dist'));
  const proper = get('proper');
  stars.push([
    round(Number(get('ra')) * 15, 4), round(get('dec'), 4), round(get('mag'), 2),
    get('ci') === '' ? null : round(get('ci'), 2),
    parsecs > 0 && parsecs < 100000 ? round(parsecs * 3.26156, 1) : null, // años luz
    get('con'), designation.trim(), ES[proper] ?? proper,
  ]);
}
stars.sort((a, b) => a[2] - b[2]);

const lines = JSON.parse(await readFile(join(dir, 'lines.json'), 'utf8')).features
  .flatMap((f) => f.geometry.coordinates.map((l) => l.map((p) => p.map((v) => round(v, 3)))));

await writeFile('public/data/sky.json', JSON.stringify({ stars, cons, lines }));
console.log(`${stars.length} estrellas, ${stars.filter((s) => s[7]).length} con nombre, ${Object.keys(cons).length} constelaciones, ${lines.length} trazos`);

// Siluetas: cada ilustración trae tres puntos que corresponden a estrellas concretas.
await mkdir(join(dir, 'art'), { recursive: true });
await mkdir('public/figures', { recursive: true });
const illustrated = JSON.parse(await readFile(join(dir, 'figures.json'), 'utf8')).constellations.filter((c) => c.image);
const figures = [];
for (let i = 0; i < illustrated.length; i += 8) {
  figures.push(...await Promise.all(illustrated.slice(i, i + 8).map(async ({ id, image }) => {
    const name = basename(image.file, '.png');
    const png = join('art', name + '.png');
    await download(png, STELLARIUM + image.file);
    await sharp(join(dir, png)).flatten({ background: '#000' }).grayscale().webp({ quality: 72 }).toFile(`public/figures/${name}.webp`);
    const anchors = image.anchors.map(({ pos, hip }) => {
      if (!byHip.has(hip)) throw new Error(`${id}: falta la estrella HIP ${hip}`);
      return { at: [pos[0] / image.size[0], pos[1] / image.size[1]], star: byHip.get(hip) };
    });
    return { con: id.split(' ').at(-1), file: name + '.webp', matrix: imageToSky(anchors).map((v) => round(v, 6)) };
  })));
}
await writeFile('public/data/figures.json', JSON.stringify(figures));
console.log(`${figures.length} figuras`);
