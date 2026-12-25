import { Euler, Quaternion, Vector3 } from 'three';

const rad = Math.PI / 180;
const euler = new Euler();
const toWorld = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const screenTurn = new Quaternion();
const Z = new Vector3(0, 0, 1);
const Y = new Vector3(0, 1, 0);

export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Orientación de la cámara trasera a partir de los ángulos del navegador (en grados). */
export function deviceQuaternion(alpha: number, beta: number, gamma: number, screenAngle = 0, out = new Quaternion()): Quaternion {
  euler.set(beta * rad, alpha * rad, -gamma * rad, 'YXZ');
  return out.setFromEuler(euler).multiply(toWorld)
    .multiply(screenTurn.setFromAxisAngle(Z, -screenAngle * rad));
}

/** Giro sobre el eje vertical que lleva `relative` hasta `absolute`. */
export function yawBetween(absolute: Quaternion, relative: Quaternion): number {
  const d = absolute.clone().multiply(relative.clone().invert());
  return wrapAngle(2 * Math.atan2(d.y, d.w));
}

/** Igual, pero con el rumbo de iPhone (borde superior del celular). null si la pose no es fiable. */
export function yawFromHeading(heading: number, portrait: Quaternion): number | null {
  const top = new Vector3(0, 1, 0).applyQuaternion(portrait);
  const screenUp = new Vector3(0, 0, 1).applyQuaternion(portrait).y;
  if (screenUp < 0.2 || Math.hypot(top.x, top.z) < 0.4) return null;
  return wrapAngle(Math.atan2(top.x, -top.z) - heading * rad);
}

export type TrackerState = 'waiting' | 'needs-tilt' | 'tracking' | 'no-compass';

type OrientationEvent = DeviceOrientationEvent & { webkitCompassHeading?: number; webkitCompassAccuracy?: number };

/**
 * Combina dos fuentes: el giroscopio da un movimiento suave y la brújula corrige
 * despacio hacia dónde queda el norte. Así el cielo no tiembla.
 */
export class OrientationTracker {
  declination = 0; // grados, este positivo
  manualYaw = 0; // radianes
  private relative = new Quaternion();
  private absolute = new Quaternion();
  private hasRelative = false;
  private hasAbsolute = false;
  private sawHeading = false;
  private yaw = 0;
  private samples = 0;
  private lastFix = 0;
  private firstEvent = 0;
  private turn = new Quaternion();

  /** Debe llamarse directamente desde un toque: iPhone lo exige. */
  static async requestPermission(): Promise<boolean> {
    const api = globalThis.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    if (!api) return false;
    if (!api.requestPermission) return true;
    try { return (await api.requestPermission()) === 'granted'; } catch { return false; }
  }

  start() {
    window.addEventListener('deviceorientationabsolute', this.onAbsolute as EventListener);
    window.addEventListener('deviceorientation', this.onRelative as EventListener);
  }

  get state(): TrackerState {
    if (!this.hasRelative && !this.hasAbsolute) return 'waiting';
    if (this.samples > 0 || this.hasAbsolute) return 'tracking';
    if (this.sawHeading) return 'needs-tilt';
    return performance.now() - this.firstEvent > 2500 ? 'no-compass' : 'waiting';
  }

  read(out: Quaternion): Quaternion {
    const useRelative = this.hasRelative;
    const yaw = this.manualYaw - this.declination * rad + (useRelative ? this.yaw : 0);
    return out.setFromAxisAngle(Y, yaw).multiply(useRelative ? this.relative : this.absolute);
  }

  private angle() { return screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0; }

  private correct(target: number) {
    const now = performance.now();
    const dt = Math.min(0.2, (now - this.lastFix) / 1000);
    this.lastFix = now;
    const k = this.samples === 0 ? 1 : this.samples < 30 ? 0.15 : 1 - Math.exp(-dt / 1.5);
    this.yaw = wrapAngle(this.yaw + wrapAngle(target - this.yaw) * k);
    this.samples++;
  }

  private onAbsolute = (e: OrientationEvent) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    deviceQuaternion(e.alpha, e.beta, e.gamma, this.angle(), this.absolute);
    this.hasAbsolute = true;
    if (this.hasRelative) this.correct(yawBetween(this.absolute, this.relative));
  };

  private onRelative = (e: OrientationEvent) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    if (e.absolute && e.webkitCompassHeading === undefined) return this.onAbsolute(e);
    this.firstEvent ||= performance.now();
    deviceQuaternion(e.alpha, e.beta, e.gamma, this.angle(), this.relative);
    this.hasRelative = true;
    if (typeof e.webkitCompassHeading === 'number' && (e.webkitCompassAccuracy ?? 0) >= 0) {
      this.sawHeading = true;
      const yaw = yawFromHeading(e.webkitCompassHeading, deviceQuaternion(e.alpha, e.beta, e.gamma, 0, this.turn));
      if (yaw !== null) this.correct(yaw);
    }
  };
}
