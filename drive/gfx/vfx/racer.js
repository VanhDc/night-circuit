// The racer's own life: thrusters, lamps, hull motion and the hit flash, all from the sim's state.
//   thrusters  spool lags the throttle (up 2.4/s, down 1.5/s from an idle of 12 %); heat follows the spool more slowly
//              and moves the core from sodium to white; an afterburn kick on a launch or on full thrust from low speed
//              (1, decaying in about 0.5 s, then 2.5 s before the next); lifting off from high thrust makes the cores
//              sputter for 0.8 s. Each nozzle: a white-hot core and a sodium halo facing the camera (reflected in the wet
//              road), a jet along the exhaust axis seen from the side, the nozzle ring and heat-tinted metal glowing.
//   lamps      tail lamps at running strength, flaring with a horizontal streak under braking; head lamps
//   hull       secondary motion on top of the sim's attitude: roll, pitch and yaw each follow the sim through an
//              under-damped spring, so the hull overshoots a little into a direction change and settles (zero at rest)
//   flash      a hard hit lights the paint warm white for an instant
import * as THREE from 'three';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const local = (p) => new THREE.Vector3(p[0], p[2], -p[1]);   // racer.json (sim axes) -> the model's three.js axes
const hashN = (i) => { const s = Math.sin(i * 91.7 + 13.1) * 43758.5453; return s - Math.floor(s); };
const vnoise = (t) => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return hashN(i) * (1 - u) + hashN(i + 1) * u; };

const GLINT_VS = /* glsl */`
attribute vec3 aPos; attribute vec2 aSize; attribute vec3 aCol; attribute float aShape;
varying vec2 vQ; varying vec3 vC; varying float vS;
void main() {
  vec3 c = ( modelMatrix * vec4( aPos, 1.0 ) ).xyz;
  vec3 toCam = cameraPosition - c; float dist = length( toCam );
  c += toCam / max( dist, 1e-3 ) * min( 0.3, dist * 0.2 );          // a little toward the camera: not cut by its own nozzle
  vec4 mv = viewMatrix * vec4( c, 1.0 );
  mv.xy += position.xy * aSize;
  vQ = position.xy; vC = aCol; vS = aShape;
  gl_Position = projectionMatrix * mv;
  if ( dot( aCol, aCol ) < 1e-8 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}`;
const GLINT_FS = /* glsl */`
varying vec2 vQ; varying vec3 vC; varying float vS;
void main() {
  float m;
  if ( vS < 0.5 ) { float r2 = dot( vQ, vQ ); m = exp( -r2 * 30.0 ) * 1.0 + exp( -r2 * 7.0 ) * 0.22 + exp( -r2 * 2.2 ) * 0.05; m *= 1.0 - smoothstep( 0.85, 1.0, r2 ); }
  else { m = exp( -vQ.y * vQ.y * 60.0 ) * exp( -abs( vQ.x ) * 3.2 ) * ( 1.0 - smoothstep( 0.8, 1.0, abs( vQ.x ) ) ); }
  gl_FragColor = vec4( vC * m, 1.0 );
}`;
const JET_VS = /* glsl */`
uniform vec3 uP[ 2 ]; uniform vec3 uA; uniform float uL; uniform float uW;
attribute float aI; varying vec2 vQ; varying float vF;
void main() {
  vec3 s = uP[ int( aI ) ];
  vec3 toCam = normalize( cameraPosition - s );
  vec3 side = cross( uA, toCam ); float f = length( side ); side /= max( f, 1e-4 );
  float x = position.x;
  float w = uW * ( 0.55 + 0.45 * ( 1.0 - x ) ) * ( 0.6 + 0.4 * sqrt( x + 0.02 ) );
  vec3 wp = s + uA * x * uL + side * position.y * w;
  vQ = vec2( x, position.y * 2.0 ); vF = smoothstep( 0.04, 0.32, f );   // gone only end-on: the chase camera, 17 deg above, sees it
  gl_Position = projectionMatrix * viewMatrix * vec4( wp, 1.0 );
}`;
const JET_FS = /* glsl */`
uniform float uI; uniform float uTime; uniform vec3 uHot; uniform vec3 uWarm; varying vec2 vQ; varying float vF;
void main() {
  float x = clamp( vQ.x, 0.0, 1.0 ), y = vQ.y;
  float core = exp( -y * y * ( 9.0 + 30.0 * x ) );   // (the jet is seen from above by the chase camera: see vF)
  // a shimmer, never a strobe: aperiodic value noise drifting down the jet (references: no periodic flicker above 3 Hz)
  // two octaves at unrelated rates (2.3 and 5.7 per second): measured on the clip, one octave at 4 per second left a
  // 3.4 Hz peak in the jet's area; two keep the change frame to frame without a rhythm
  float u1 = uTime * 2.3 - x * 3.0, u2 = uTime * 5.7 - x * 7.0 + 17.0;
  float a1 = fract( sin( floor( u1 ) * 91.7 ) * 43758.5 ), b1 = fract( sin( ( floor( u1 ) + 1.0 ) * 91.7 ) * 43758.5 );
  float a2 = fract( sin( floor( u2 ) * 53.3 ) * 24634.6 ), b2 = fract( sin( ( floor( u2 ) + 1.0 ) * 53.3 ) * 24634.6 );
  float f1 = fract( u1 ), f2 = fract( u2 );
  float diamonds = 0.8 + 0.13 * mix( a1, b1, f1 * f1 * ( 3.0 - 2.0 * f1 ) ) + 0.09 * mix( a2, b2, f2 * f2 * ( 3.0 - 2.0 * f2 ) );
  float flick = 1.0;
  float fall = pow( 1.0 - x, 1.6 ) * smoothstep( 0.0, 0.05, x );
  vec3 c = mix( uHot, uWarm, smoothstep( 0.0, 0.45, x ) );
  gl_FragColor = vec4( c * core * diamonds * flick * fall * uI * vF, 1.0 );
}`;

class Spring {   // x follows a target with stiffness k, damping c (per second); reset snaps
  constructor(k, c) { this.k = k; this.c = c; this.x = 0; this.v = 0; this.ready = false; }
  reset() { this.ready = false; }
  step(target, dt) {
    if (!this.ready) { this.x = target; this.v = 0; this.ready = true; return 0; }
    // semi-implicit Euler in substeps (stable at 1/15 s frames)
    const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
    for (let i = 0; i < n; i++) { this.v += ((target - this.x) * this.k - this.v * this.c) * h; this.x += this.v * h; }
    return this.x - target;
  }
}

export class RacerFx {
  constructor(racer, info, S, { palette = null } = {}) {
    this.racer = racer; this.S = S;
    const P = info.points;
    this.nozzles = [local(P.thruster_l.position), local(P.thruster_r.position)];
    const back = new THREE.Vector3(-0.12, 0, 0);
    const N = this.nozzles.map((p) => p.clone().add(back));
    const rear = [local(P.light_rear_l), local(P.light_rear_r)], front = [local(P.light_front_l), local(P.light_front_r)];
    this.rearMid = rear[0].clone().add(rear[1]).multiplyScalar(0.5).add(new THREE.Vector3(-0.6, -0.2, 0));
    // glints: 0-1 cores, 2-3 halos, 4-5 burst flares, 6-7 tail lamps, 8-9 brake streaks, 10-11 head lamps
    const pos = [N[0], N[1], N[0], N[1], N[0], N[1], rear[0], rear[1], rear[0], rear[1], front[0], front[1]];
    const shape = [0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0];
    const n = pos.length;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(pos.flatMap((p) => [p.x, p.y, p.z])), 3));
    this.size = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2); this.size.setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); this.col.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aSize', this.size); g.setAttribute('aCol', this.col);
    g.setAttribute('aShape', new THREE.InstancedBufferAttribute(new Float32Array(shape), 1));
    g.instanceCount = n;
    this.glints = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: GLINT_VS, fragmentShader: GLINT_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.glints.frustumCulled = false; this.glints.renderOrder = 6;
    racer.model.add(this.glints);
    // jets (world space: the nozzle points and the exhaust axis are set per frame)
    const jg = new THREE.BufferGeometry();
    const jp = [], ji = [];
    const X = 16;
    for (let k = 0; k < 2; k++) for (let i = 0; i < X; i++) {
      const x0 = i / X, x1 = (i + 1) / X;
      jp.push(x0, -0.5, 0, x1, -0.5, 0, x1, 0.5, 0, x0, -0.5, 0, x1, 0.5, 0, x0, 0.5, 0); for (let q = 0; q < 6; q++) ji.push(k);
    }
    jg.setAttribute('position', new THREE.Float32BufferAttribute(jp, 3)); jg.setAttribute('aI', new THREE.Float32BufferAttribute(ji, 1));
    this.jetMat = new THREE.ShaderMaterial({
      uniforms: { uP: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uA: { value: new THREE.Vector3(-1, 0, 0) }, uL: { value: 1 }, uW: { value: 0.5 }, uI: { value: 0 }, uTime: { value: 0 },
        uHot: { value: new THREE.Color(9, 6.5, 4.2) }, uWarm: { value: new THREE.Color(2.6, 1.0, 0.28) } },
      vertexShader: JET_VS, fragmentShader: JET_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.jets = new THREE.Mesh(jg, this.jetMat); this.jets.frustumCulled = false; this.jets.renderOrder = 6;
    // colours: the page's thruster hue if it has one
    const th = palette?.thruster ?? [1.0, 0.6, 0.28];
    this.warm = new THREE.Color(th[0], th[1], th[2]);
    this.hot = new THREE.Color(1.0, 0.86, 0.66);
    this.mats = racer.byName;
    this.tailCol = new THREE.Color(1.0, 0.16, 0.05); this.headCol = new THREE.Color(1.0, 0.92, 0.8);
    if (this.mats.emit_thruster?.userData.base) this.mats.emit_thruster.userData.base0 = this.mats.emit_thruster.userData.base.clone();
    this.heatMat = this.mats.metal_heat; this.paint = [this.mats.paint_main, this.mats.paint_accent].filter(Boolean);
    this.springs = { roll: new Spring(70, 10), pitch: new Spring(95, 12), yaw: new Spring(160, 21) };
    this._v = new THREE.Vector3(); this._q = new THREE.Quaternion();
    this.reset();
  }

  reset() {
    this.spool = 0.12; this.heat = 0.12; this.burst = 0; this.burstCool = 0; this.lift = 0; this.prevThr = 0; this.flash = 0; this.t = 0; this.brake = 0;
    for (const s of Object.values(this.springs)) s.reset();
    this.off = { roll: 0, pitch: 0, yaw: 0 };
  }
  kick() { if (this.burstCool <= 0) { this.burst = 1; this.burstCool = 2.5; } }

  // the look's effect colours and the livery: paint, accent, tail lamps, thruster tint. animate: a 0.6 s swap (the paint
  // eases from what is shown to the new colours in linear light, a soft sheen passes over the coat)
  setStyle(fx, livery, animate = false) {
    const th = livery.thruster ?? fx;
    this.headCol.setRGB(...(fx.head ?? [1.0, 0.92, 0.8]));
    this.warm.setRGB(...th.warm); this.hot.setRGB(...th.hot);
    const M = this.mats, cur = (m) => (m ? [m.color.r, m.color.g, m.color.b, m.metalness, m.roughness] : null);
    const shown = this.paintShown ?? { main: cur(M.paint_main), accent: cur(M.paint_accent), tail: M.emit_light_rear?.userData.base?.toArray() ?? [18, 3.2, 1] };
    const to = { main: livery.main, accent: livery.accent, tail: livery.tail };
    this.swap = { from: shown, to, t: animate ? 0 : 1 };
    if (M.emit_thruster?.userData.base && livery.thruster) M.emit_thruster.userData.base.setRGB(...livery.thruster.warm).multiplyScalar(6);
    else if (M.emit_thruster?.userData.base0) M.emit_thruster.userData.base.copy(M.emit_thruster.userData.base0);
    this.applyPaint(this.swap.t);
  }
  applyPaint(k) {
    const S = this.swap; if (!S) return;
    const e = k >= 1 ? 1 : k * k * (3 - 2 * k), M = this.mats;
    const mix = (a, b) => (a && b ? a.map((v, i) => v + (b[i] - v) * e) : b || a);
    const main = mix(S.from.main, S.to.main), acc = mix(S.from.accent, S.to.accent), tail = mix(S.from.tail, S.to.tail);
    for (const [m, v] of [[M.paint_main, main], [M.paint_accent, acc]]) if (m && v) { m.color.setRGB(v[0], v[1], v[2]); m.metalness = v[3]; m.roughness = v[4]; }
    if (M.emit_light_rear?.userData.base && tail) M.emit_light_rear.userData.base.setRGB(tail[0], tail[1], tail[2]);
    this.paintShown = { main, accent: acc, tail };
    if (tail) { const m = Math.max(tail[0], tail[1], tail[2], 1e-3); this.tailCol.setRGB(tail[0] / m, tail[1] / m, tail[2] / m); }   // the tail glint takes the lamp's hue
    this.sheen = k < 1 ? Math.sin(Math.PI * k) : 0;
  }
  hit(k) { this.flash = Math.max(this.flash, clamp(k, 0, 1)); }

  // integrate (every frame, and in the frozen re-run): throttle 0..1, brake, speed m/s, pose (sim attitude)
  step(dt, { throttle = 0, brake = 0, speed = 0, pose = null, enabled = true, presence = 1 } = {}) {
    this.t += dt;
    const target = 0.12 + 0.88 * throttle;
    this.spool += (target - this.spool) * (1 - Math.exp(-dt * (target > this.spool ? 2.4 : 1.5)));
    this.heat += (this.spool - this.heat) * (1 - Math.exp(-dt * (this.spool > this.heat ? 1.1 : 0.45)));
    this.burstCool = Math.max(0, this.burstCool - dt);
    if (throttle > 0.9 && this.prevThr <= 0.9 && speed < 28) this.kick();
    if (this.prevThr > 0.6 && throttle < 0.2) this.lift = 1;
    this.prevThr = throttle;
    this.burst *= Math.exp(-dt * 2.4);
    this.lift = Math.max(0, this.lift - dt / 0.8);
    this.flash *= Math.exp(-dt * 9);
    if (this.swap && this.swap.t < 1) { this.swap.t = Math.min(1, this.swap.t + dt / 0.6); this.applyPaint(this.swap.t); }
    this.brake += (brake - this.brake) * (1 - Math.exp(-dt * 14));
    this.presence = presence;
    if (pose && enabled) {
      this.off.roll = this.springs.roll.step(pose.roll, dt);
      this.off.pitch = this.springs.pitch.step(pose.pitch, dt);
      this.off.yaw = this.springs.yaw.step(pose.yaw, dt);
    } else this.off.roll = this.off.pitch = this.off.yaw = 0;
  }

  // the drawn attitude: the sim's plus the springs' lag and overshoot (small; clamped)
  attitude(P) {
    const o = this.off;
    return { yaw: P.yaw + clamp(o.yaw, -0.05, 0.05), pitch: P.pitch + clamp(o.pitch, -0.03, 0.03), roll: P.roll + clamp(o.roll, -0.08, 0.08) };
  }

  // uniforms and emissives for this frame
  draw(time, { thrusters = true, lamps = true, lampK = 1 } = {}) {
    const pr = this.presence ?? 1;
    // sputter after lifting off: deep, irregular dips (deterministic noise of the drive's clock)
    const sput = this.lift > 0 ? 1 - this.lift * 0.75 * Math.pow(vnoise(time * 26), 2) : 1;
    // brightness: the spool; the afterburn adds about 15 % (reference spec 4.2: the world tells the boost, the thruster a little)
    const I = (0.1 + 1.25 * this.spool + 0.2 * this.burst) * sput * pr;
    const heat = clamp(this.heat + 0.5 * this.burst, 0, 1);
    const core = this.warm.clone().lerp(this.hot, heat);
    const C = this.col.array, Z = this.size.array;
    const set = (i, w, h, c, k) => { Z[i * 2] = w; Z[i * 2 + 1] = h; C[i * 3] = c.r * k; C[i * 3 + 1] = c.g * k; C[i * 3 + 2] = c.b * k; };
    const zero = (i) => { C[i * 3] = C[i * 3 + 1] = C[i * 3 + 2] = 0; };
    if (thrusters) {
      for (let k = 0; k < 2; k++) {
        set(k, 0.42 + 0.12 * this.burst, 0.42 + 0.12 * this.burst, core, 4.2 * I);
        set(2 + k, 1.1 + 0.4 * this.spool + 0.6 * this.burst, 1.1 + 0.4 * this.spool + 0.6 * this.burst, this.warm, 0.45 * I);
        zero(4 + k);   // (no anamorphic streaks: references)
      }
    } else for (let k = 0; k < 6; k++) zero(k);
    if (lamps) {
      const rear = this.tailCol;
      for (let k = 0; k < 2; k++) {
        set(6 + k, 0.3 + 0.22 * this.brake, 0.3 + 0.22 * this.brake, rear, (0.9 + 4.5 * this.brake) * pr * lampK);   // running strength, a flare under braking (lampK: a page's hand-over, its render's lamps at idle)
        zero(8 + k);   // (no anamorphic streaks: references)
        set(10 + k, 0.36, 0.36, this.headCol, 1.3 * pr * lampK);
      }
    } else for (let k = 6; k < 12; k++) zero(k);
    this.col.needsUpdate = true; this.size.needsUpdate = true;
    // the jets along the exhaust axis
    const m = this.racer.model.matrixWorld;
    const J = this.jetMat.uniforms;
    for (let k = 0; k < 2; k++) J.uP.value[k].copy(this.nozzles[k]).applyMatrix4(m);
    J.uA.value.set(-1, 0, 0).transformDirection(m);
    // length (reference spec 4.2): 0.4 racer lengths at cruise, 0.8 at full thrust, 1.2 on the afterburn (6.2 m racer)
    J.uL.value = 6.2 * (0.8 * this.spool + 0.4 * this.burst);
    J.uW.value = 0.5 + 0.15 * this.burst;
    J.uI.value = thrusters ? (0.08 + 0.7 * this.spool + 0.12 * this.burst) * sput * pr : 0;
    J.uTime.value = time;
    J.uWarm.value.copy(this.warm).multiplyScalar(2.6); J.uHot.value.copy(this.hot).multiplyScalar(8.5);
    // emissives: the nozzle ring, the heat-tinted metal, the tail lamps, the paint's flash
    const M = this.mats;
    if (M.emit_thruster?.userData.base) M.emit_thruster.color.copy(M.emit_thruster.userData.base).multiplyScalar((0.35 + 1.3 * this.spool + 1.2 * this.burst) * sput * (thrusters ? 1 : 0.6));
    if (this.heatMat?.emissive) this.heatMat.emissive.copy(this.warm).multiplyScalar(thrusters ? 0.05 + 0.5 * heat * heat : 0);
    if (M.emit_light_rear?.userData.base) M.emit_light_rear.color.copy(M.emit_light_rear.userData.base).multiplyScalar(1.4 + 4 * this.brake);
    for (const p of this.paint) if (p.emissive) p.emissive.setRGB(1, 0.86, 0.7).multiplyScalar(0.55 * this.flash * this.flash + 0.05 * (this.sheen || 0));
    // the road under the nozzles (the road shader's thruster light)
    this.S.uThrI.value = (0.4 + 2.8 * this.spool * heat + 2.2 * this.burst) * sput * pr;
    // the tail lamps on the wet road behind (a red pool that flares with the brake)
    this.S.uTailCol.value.copy(this.tailCol); this.S.uTailI.value = lamps ? (0.06 + 0.5 * this.brake) * pr : 0;
    // the thrusters light their own bodywork (one light between the nozzles, just behind them)
    this.S.uTP.value.copy(this.nozzles[0]).add(this.nozzles[1]).multiplyScalar(0.5).add(this._v.set(-0.9, -0.1, 0)).applyMatrix4(m);
    this.S.uTC.value.set(this.warm.r, this.warm.g, this.warm.b).multiplyScalar(thrusters ? 2.6 * I : 0);
    return { spool: this.spool, heat, burst: this.burst, sput, I };
  }

  // nozzle exits in world space (for the heat shimmer)
  nozzleWorld(k, out) { return out.copy(this.nozzles[k]).add(new THREE.Vector3(-0.5, 0, 0)).applyMatrix4(this.racer.model.matrixWorld); }

  dispose() { this.glints.geometry.dispose(); this.glints.material.dispose(); this.jets.geometry.dispose(); this.jetMat.dispose(); this.racer.model.remove(this.glints); }
}
