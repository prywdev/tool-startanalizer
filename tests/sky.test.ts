import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Quaternion, Vector3 } from 'three';
import * as Astronomy from 'astronomy-engine';
import { azAlt, bodiesAt, equatorialVector, skyMatrix } from '../src/lib/astro.ts';
import { deviceQuaternion, yawBetween, yawFromHeading } from '../src/lib/orientation.ts';

const near = (a: number, b: number, tol: number, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} ≉ ${b}`);
const nearAngle = (a: number, b: number, tol: number, msg = '') => near(((a - b + 540) % 360) - 180, 0, tol, `${msg} ${a} vs ${b}:`);
const look = (q: Quaternion) => azAlt(new Vector3(0, 0, -1).applyQuaternion(q));
const sky = JSON.parse(readFileSync('public/data/sky.json', 'utf8'));
const star = (name: string) => sky.stars.find((s: unknown[]) => s[7] === name);

test('la Estrella Polar queda al norte y a una altura igual a la latitud', () => {
  const p = star('Estrella Polar');
  const r = azAlt(equatorialVector(p[0], p[1]).applyMatrix4(skyMatrix(new Date('2026-12-24T02:00:00Z'), { lat: 40, lon: -3.7 })));
  near(r.alt, 40, 1); nearAngle(r.az, 0, 1.5);
});

test('las posiciones coinciden con el cálculo independiente de Horizon', () => {
  const places = [{ lat: 4.7, lon: -74 }, { lat: -34.6, lon: -58.4 }, { lat: 60, lon: 25 }];
  for (const place of places) for (const iso of ['2026-12-24T03:00:00Z', '2027-06-10T21:30:00Z']) {
    const date = new Date(iso);
    const obs = new Astronomy.Observer(place.lat, place.lon, 0);
    const m = skyMatrix(date, place);
    for (const b of bodiesAt(date, place)) {
      const body = { Sol: 'Sun', Luna: 'Moon', Marte: 'Mars', Júpiter: 'Jupiter' }[b.name] as Astronomy.Body;
      if (!body) continue;
      const eq = Astronomy.Equator(body, date, obs, true, true);
      const want = Astronomy.Horizon(date, obs, eq.ra, eq.dec);
      const got = azAlt(b.vector.clone().applyMatrix4(m));
      near(got.alt, want.altitude, 0.05, b.name); nearAngle(got.az, want.azimuth, 0.2, b.name);
    }
  }
});

test('la pose del celular apunta hacia donde mira la cámara trasera', () => {
  near(look(deviceQuaternion(0, 0, 0)).alt, -90, 0.01); // sobre la mesa: al suelo
  let r = look(deviceQuaternion(0, 90, 0)); near(r.alt, 0, 0.01); nearAngle(r.az, 0, 0.01); // vertical: al norte
  r = look(deviceQuaternion(270, 90, 0)); nearAngle(r.az, 90, 0.01); // girado a la derecha: al este
  near(look(deviceQuaternion(0, 135, 0)).alt, 45, 0.01); // inclinado hacia atrás: al cielo
});

test('girar la pantalla no cambia hacia dónde mira', () => {
  const a = look(deviceQuaternion(40, 110, 10, 0)), b = look(deviceQuaternion(40, 110, 10, 90));
  near(a.alt, b.alt, 0.01); nearAngle(a.az, b.az, 0.01);
});

test('la corrección de brújula recupera el norte (Android e iPhone)', () => {
  for (const [alpha, beta, gamma] of [[30, 40, 5], [200, 20, -20], [310, 60, 10]]) {
    const absolute = deviceQuaternion(alpha, beta, gamma);
    const relative = deviceQuaternion(alpha + 77, beta, gamma);
    near(yawBetween(absolute, relative) * 57.29578, -77, 0.01);
    const top = new Vector3(0, 1, 0).applyQuaternion(absolute);
    const yaw = yawFromHeading(azAlt(top).az, relative);
    assert.ok(yaw !== null); near(yaw * 57.29578, -77, 0.01);
  }
  assert.equal(yawFromHeading(0, deviceQuaternion(0, 130, 0)), null); // apuntando al cielo no es fiable
});
