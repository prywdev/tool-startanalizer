import geomagnetism from 'geomagnetism';
import { compassName, type Place } from './astro.ts';
import { colorName, loadSky, type SkyData } from './catalog.ts';
import { OrientationTracker } from './orientation.ts';
import { SkyViewer, type Target } from './viewer.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const number = (v: number, digits = 0) => v.toLocaleString('es', { maximumFractionDigits: digits });

const CITIES: [string, number, number][] = [
  ['Bogotá', 4.711, -74.072], ['Buenos Aires', -34.604, -58.382], ['Caracas', 10.481, -66.904],
  ['Ciudad de México', 19.433, -99.133], ['Guatemala', 14.635, -90.507], ['La Paz', -16.49, -68.119],
  ['Lima', -12.046, -77.043], ['Madrid', 40.417, -3.704], ['Medellín', 6.244, -75.581], ['Montevideo', -34.901, -56.165],
  ['Quito', -0.181, -78.468], ['San José', 9.928, -84.091], ['Santiago', -33.449, -70.669], ['Santo Domingo', 18.486, -69.931],
];

const tracker = new OrientationTracker();
const video = $<HTMLVideoElement>('video');
const dialog = $<HTMLDialogElement>('place');
const start = $<HTMLButtonElement>('start');
let viewer: SkyViewer;
let sky: SkyData;
let sensors = false;
let following = false;
let adjusting = false;
let running = false;
let message = '';
let messageUntil = 0;
let lastHud = 0;

const say = (text: string, ms = 6000) => { message = text; messageUntil = performance.now() + ms; };
const press = (id: string, on: boolean) => $(id).setAttribute('aria-pressed', String(on));

function setPlace(place: Place) {
  viewer.setPlace(place);
  tracker.declination = geomagnetism.model(new Date(), { allowOutOfBoundsModel: true }).point([place.lat, place.lon]).decl;
  $<HTMLInputElement>('lat').value = place.lat.toFixed(3);
  $<HTMLInputElement>('lon').value = place.lon.toFixed(3);
}

function askPlace(why = 'Elige una ciudad cercana o escribe tus coordenadas.') {
  $('place-why').textContent = why;
  if (!dialog.open) dialog.showModal();
}

function locate() {
  const fail = (denied: boolean) => askPlace(denied
    ? 'No tenemos permiso para ver tu ubicación. Elige una ciudad cercana o escribe tus coordenadas.'
    : 'No pudimos obtener tu ubicación. Elige una ciudad cercana o escribe tus coordenadas.');
  if (!navigator.geolocation) return fail(false);
  navigator.geolocation.getCurrentPosition(
    (p) => { setPlace({ lat: p.coords.latitude, lon: p.coords.longitude }); dialog.close(); },
    (e) => fail(e.code === e.PERMISSION_DENIED),
    { timeout: 12000, maximumAge: 600000 },
  );
}

function follow(on: boolean) {
  following = on;
  if (!on) adjust(false);
  viewer.setOrientation(on ? (q) => { tracker.read(q); } : null);
  press('t-follow', on);
  $('t-adjust').hidden = !on;
}

function adjust(on: boolean) {
  adjusting = on;
  press('t-adjust', on);
}

function enableSensors() {
  sensors = true;
  $('t-follow').hidden = false;
  follow(true);
}

async function keepAwake() {
  try { await navigator.wakeLock?.request('screen'); } catch { /* opcional */ }
}

async function toggleCamera() {
  const current = video.srcObject as MediaStream | null;
  if (current) {
    current.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
    video.hidden = true;
    viewer.setVideo(null);
    press('t-camera', false);
    return;
  }
  const button = $<HTMLButtonElement>('t-camera');
  button.disabled = true;
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    video.hidden = false;
    await video.play();
    viewer.setVideo(video);
    press('t-camera', true);
  } catch {
    (video.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
    video.hidden = true;
    say('No pudimos abrir la cámara. Revisa el permiso en el navegador; el mapa funciona igual sin ella.');
  } finally {
    button.disabled = false;
  }
}

async function toggleFigures() {
  const button = $<HTMLButtonElement>('t-figures');
  if (!viewer.hasFigures) {
    button.disabled = true;
    try {
      const res = await fetch('/data/figures.json');
      if (!res.ok) throw new Error(String(res.status));
      viewer.setFigures(await res.json());
    } catch {
      say('No pudimos cargar las figuras. Revisa tu conexión e inténtalo de nuevo.');
      return;
    } finally {
      button.disabled = false;
    }
  }
  viewer.showFigures = !viewer.showFigures;
  press('t-figures', viewer.showFigures);
}

function showCard(target: Target | null) {
  $('card').hidden = !target;
  if (!target) return;
  const facts: [string, string][] = [];
  if (target.type === 'star') {
    const [, , mag, ci, ly, con, designation, name] = target.star;
    const constellation = sky.cons[con]?.name;
    $('card-name').textContent = name || designation;
    $('card-sub').textContent = [name && designation, constellation && `${name ? 'constelación' : 'Constelación'} de ${constellation}`].filter(Boolean).join(', ');
    facts.push(['Distancia', ly ? `${number(ly, ly < 100 ? 1 : 0)} años luz` : 'Desconocida']);
    facts.push(['Magnitud', `${number(mag, 1)} (${mag < 1.5 ? 'muy brillante' : mag < 3 ? 'brillante' : mag < 4.5 ? 'tenue' : 'muy tenue'})`]);
    const color = colorName(ci);
    if (color) facts.push(['Color', color]);
  } else {
    const { body } = target;
    $('card-name').textContent = body.name;
    $('card-sub').textContent = body.kind;
    facts.push(['Distancia', body.distance], ['Magnitud', number(body.mag, 1)]);
    if (body.illuminated !== null) facts.push(['Parte iluminada', `${number(body.illuminated * 100)} %`]);
  }
  const { az, alt } = viewer.locate(target);
  facts.push(['Dónde está', `${number(alt)}° de altura, al ${compassName(az)}`]);
  $('card-facts').replaceChildren(...facts.map(([k, v]) => {
    const row = document.createElement('div');
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.className = 'text-sm text-mist';
    dt.textContent = k;
    dd.textContent = v;
    row.append(dt, dd);
    return row;
  }));
}

function updateHud() {
  const now = performance.now();
  if (!running || now - lastHud < 200) return;
  lastHud = now;
  if (!sensors && tracker.state !== 'waiting') enableSensors();
  const { az, alt } = viewer.direction();
  const text = `Mirando al ${compassName(az)}, ${number(alt)}° de altura`;
  if ($('heading').textContent !== text) $('heading').textContent = text;

  let notice = '';
  if (following && tracker.state === 'needs-tilt') notice = 'Pon el celular casi horizontal, con la pantalla hacia arriba, para encontrar el norte.';
  else if (adjusting) notice = 'Arrastra hacia los lados hasta que la Luna o una estrella brillante coincida con la real. Luego toca Ajustar otra vez.';
  else if (now < messageUntil) notice = message;
  else if (following && tracker.state === 'no-compass') notice = 'Tu celular no informa el norte. Toca Ajustar y alinea el cielo a mano.';
  else if (viewer.sunAltitude() > -4 && $('card').hidden) notice = 'Allí todavía hay luz del Sol. Las estrellas están en estas posiciones, aunque no se vean.';
  if ($('notice').textContent !== notice) $('notice').textContent = notice;
}

start.addEventListener('click', async () => {
  start.disabled = true;
  start.textContent = 'Abriendo el cielo…';
  const allowed = await OrientationTracker.requestPermission();
  tracker.start(); // si el permiso falta, simplemente no llegan eventos
  viewer.idleDrift = false;
  $('intro').hidden = true;
  $('hud').hidden = false;
  running = true;
  locate();
  keepAwake();
  if (!allowed) say('Sin permiso de movimiento, arrastra con el dedo para recorrer el cielo.');
  else setTimeout(() => {
    if (!sensors) say('No detectamos sensores de movimiento. Arrastra para recorrer el cielo.');
  }, 2500);
});

document.addEventListener('visibilitychange', () => {
  if (running && document.visibilityState === 'visible') keepAwake();
});
$('t-follow').addEventListener('click', () => follow(!following));
$('t-adjust').addEventListener('click', () => adjust(!adjusting));
$('t-lines').addEventListener('click', () => { viewer.showLines = !viewer.showLines; press('t-lines', viewer.showLines); });
$('t-figures').addEventListener('click', toggleFigures);
$('t-camera').addEventListener('click', toggleCamera);
$('t-place').addEventListener('click', () => askPlace());
$('gps').addEventListener('click', locate);
$('card-close').addEventListener('click', () => { viewer.selected = null; showCard(null); });

const city = $<HTMLSelectElement>('city');
CITIES.forEach(([name], i) => city.add(new Option(name, String(i))));
city.addEventListener('change', () => {
  const c = CITIES[Number(city.value)];
  if (city.value === '' || !c) return;
  $<HTMLInputElement>('lat').value = String(c[1]);
  $<HTMLInputElement>('lon').value = String(c[2]);
});
for (const id of ['lat', 'lon']) $(id).addEventListener('input', () => { city.value = ''; });
$('place-form').addEventListener('submit', (e) => {
  e.preventDefault();
  setPlace({ lat: $<HTMLInputElement>('lat').valueAsNumber, lon: $<HTMLInputElement>('lon').valueAsNumber });
  dialog.close();
});

try {
  sky = await loadSky();
  viewer = new SkyViewer($('stage'), $<HTMLCanvasElement>('gl'), $<HTMLCanvasElement>('labels'), sky);
  viewer.idleDrift = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  viewer.onSelect = showCard;
  viewer.onFrame = updateHud;
  viewer.onDragInSensorMode = (radians) => { if (adjusting) tracker.manualYaw += radians; };
  setPlace({ lat: 4.711, lon: -74.072 });
  start.disabled = false;
  start.textContent = 'Ver el cielo';
} catch (error) {
  console.error(error);
  start.textContent = 'No se pudo cargar el cielo';
}
