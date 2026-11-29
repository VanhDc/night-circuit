// The one place figures are formatted. Values come from data/figures.json (written from
// the game's own track, replay, handling model and racer); copy refers to them by key, so they match everywhere.
import figures from './data/figures.json' with { type: 'json' };

const n0 = (v) => Math.round(v).toLocaleString('en-GB');
const n1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const n2 = (v) => v.toFixed(2);

const R = figures.racer, C = figures.circuit, L = figures.lap, P = R.points;
const podSpacing = Math.abs(P.thruster_l.position[1] - P.thruster_r.position[1]);
const padBase = Math.abs(P.pad_1[0] - P.pad_3[0]);

// [value, unit] pairs; FIG[key] is the joined string
export const PARTS = {
  length: [n1(R.length_m), 'm'], width: [n1(R.width_m), 'm'], height: [n1(R.height_m), 'm'], hover: [n2(R.hover_m), 'm'],
  accel: [n0(R.accel_ms2), 'm/s²'], brake: [n0(R.brake_ms2), 'm/s²'], limit: [n0(R.limit_kmh), 'km/h'],
  podSpacing: [n1(podSpacing), 'm'], padBase: [n1(padBase), 'm'],
  circuitLength: [n0(C.length_m), 'm'], circuitWidth: [n0(C.width_m), 'm'], bank: [n0(C.bank_max_deg), '°'], climb: [n0(C.climb_m), 'm'],
  minRadius: [n0(C.min_radius_m), 'm'],
  lap: [n2(L.seconds), 's'], peak: [n0(L.peak_kmh), 'km/h'], avg: [n0(L.avg_kmh), 'km/h'], low: [n0(L.min_kmh), 'km/h'],
  modelHz: [n0(R.model_hz), 'Hz'], replayHz: [n0(L.hz), 'Hz'],
  fullThrottle: [n0(L.full_throttle_share * 100), '%'], braking: [n0(L.braking_share * 100), '%'],
  // the harbour circuit's three places (r12e): each stretch's length, from its stations in circuit.elevated_m,
  // covered_m and bridge_m (the world build's track_info)
  viaduct: [n0(C.elevated_m[1] - C.elevated_m[0]), 'm'], tunnel: [n0(C.covered_m[1] - C.covered_m[0]), 'm'], bridge: [n0(C.bridge_m[1] - C.bridge_m[0]), 'm'],
};
export const FIG = Object.fromEntries(Object.entries(PARTS).map(([k, [v, u]]) => [k, u === '°' || u === '%' ? `${v}${u}` : `${v} ${u}`]));
export const LABEL = {
  length: 'nose to nozzle', width: 'overall width', height: 'overall height', hover: 'ride height', accel: 'off the line', brake: 'braking',
  limit: 'model limit', podSpacing: 'between the pods', padBase: 'front to rear pads', circuitLength: 'one lap', circuitWidth: 'wall to wall',
  bank: 'banking, at most', climb: 'of climb', minRadius: 'tightest radius', lap: 'reference lap', peak: 'reference lap peak', modelHz: 'handling model',
  fullThrottle: 'of the lap', braking: 'of the lap', viaduct: 'up on the viaduct', tunnel: 'under cover', bridge: 'over the water',
};
export const SECTORS = L.sectors_s.map(n2);
export const SECTOR_STARTS = L.sector_starts_m;
export const LAP = L;
export const CIRCUIT = C;
export const RACER = R;
export const TUNE = figures.tune;
export default figures;
