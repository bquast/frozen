// Ice Palace - a magic ice palace grows when the kid waves the hands. The next level after Snow Village.
// WebXR for Meta Quest 3 (hands or controllers), three.js r187 classic build, no other dependencies.
(function () {
"use strict";

const T = THREE;
const PI = Math.PI, TAU = PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const angTo = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const raw = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
let seed = 7;
const srnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
const spick = (a) => a[Math.floor(srnd(0, a.length - 0.0001))];
const polar = (deg, r) => [r * Math.sin(deg * PI / 180), r * Math.cos(deg * PI / 180)];
const backOut = (x) => { x = clamp(x, 0, 1); const a = x - 1; return 1 + 2.70158 * a * a * a + 1.70158 * a * a; };

// ---------- settings ----------
const WALKS = [0.9, 1.4, 2.0];   // m/s, slow for small kids
const TURN_RATE = 1.4;           // rad/s for smooth turn
const SNAP = PI / 6;             // 30 degree snap turn
const LAKE = 41.5;                 // the kid can walk on the frozen lake up to here
const START = [0, 39.5];
const HALL = 7.0;                // inside the hall when nearer than this to the middle
const OPT = [
	{ k: 'music', label: 'MUSIC', vals: ['OFF', 'ON'] },
	{ k: 'grow', label: 'GROW', vals: ['SLOW', 'NORMAL', 'FAST'] },
	{ k: 'goin', label: 'GO IN', vals: ['GLIDE', 'JUMP', 'STAY'] },
	{ k: 'walk', label: 'WALK', vals: ['SLOW', 'NORMAL', 'FAST'] },
	{ k: 'turn', label: 'TURN', vals: ['SMOOTH', 'SNAP'] },
	{ k: 'snow', label: 'SNOW', vals: ['LIGHT', 'MORE'] },
];
const opt = { music: 1, grow: 1, goin: 0, walk: 1, turn: 0, snow: 1 };
const COST = [1.6, 0.95, 0.5];   // wave energy for one part of the palace
const UNBORN = 1e7;
const FOGHEX = 0x353a78;

// ---------- state ----------
let renderer, scene, camera, rig;
const ents = [];                 // update(dt, t)
const head = new T.Vector3();
const PSCALE = { value: 900 };
let desk = null;                 // desktop test mode state
let worldT = 0, lastNow = 0;
let mode = 'walk';               // 'walk' or 'glide'
const MODES = ['walk', 'glide'];

// ---------- small geometry and materials (for the props, from Snow Village) ----------
function starGeo(r1, r2, depth) {
	const s = new T.Shape();
	for (let i = 0; i < 10; i++) {
		const a = i / 10 * TAU + PI / 2, r = i % 2 ? r2 : r1;
		const x = Math.cos(a) * r, y = Math.sin(a) * r;
		if (i) s.lineTo(x, y); else s.moveTo(x, y);
	}
	s.closePath();
	const g = new T.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: depth * 0.5, bevelSize: r2 * 0.2, bevelSegments: 1 });
	g.center();
	return g;
}
const G = {
	box: new T.BoxGeometry(1, 1, 1),
	sph: new T.SphereGeometry(0.5, 16, 12),
	sphLo: new T.SphereGeometry(0.5, 10, 7),
	cyl: new T.CylinderGeometry(0.5, 0.5, 1, 16),
	cylLo: new T.CylinderGeometry(0.5, 0.5, 1, 8),
	cone: new T.ConeGeometry(0.5, 1, 14),
	coneLo: new T.ConeGeometry(0.5, 1, 9),
	torus: new T.TorusGeometry(0.5, 0.12, 8, 22),
	star: starGeo(0.5, 0.21, 0.14),
};
const LIT = new T.MeshLambertMaterial({ vertexColors: true });
const GLOW = new T.MeshBasicMaterial({ vertexColors: true });
const _q = new T.Quaternion(), _e = new T.Euler();
function M(x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) {
	return new T.Matrix4().compose(new T.Vector3(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), new T.Vector3(sx, sy, sz));
}
const UP = new T.Vector3(0, 1, 0);
const part = (geo, color, m) => ({ geo, color, m });
function merge(parts) {
	let n = 0;
	const gs = parts.map(p => {
		const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
		g.applyMatrix4(p.m);
		n += g.attributes.position.count;
		return [g, p.color];
	});
	const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
	const c = new T.Color();
	let o = 0;
	for (const [g, hex] of gs) {
		const k = g.attributes.position.count;
		pos.set(g.attributes.position.array, o * 3);
		nor.set(g.attributes.normal.array, o * 3);
		c.set(hex);
		for (let i = 0; i < k; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; }
		o += k;
		g.dispose();
	}
	const out = new T.BufferGeometry();
	out.setAttribute('position', new T.BufferAttribute(pos, 3));
	out.setAttribute('normal', new T.BufferAttribute(nor, 3));
	out.setAttribute('color', new T.BufferAttribute(col, 3));
	out.computeBoundingSphere();
	return out;
}
const mesh = (parts, glow) => new T.Mesh(merge(parts), glow ? GLOW : LIT);

// ---------- particles ----------
const PVS = `
attribute vec3 pcolor; attribute float psize; attribute float palpha;
uniform float scale; varying vec3 vC; varying float vA;
void main() {
	vC = pcolor; vA = palpha;
	vec4 mv = modelViewMatrix * vec4(position, 1.0);
	gl_PointSize = min(200.0, psize * scale / max(0.1, -mv.z));
	gl_Position = projectionMatrix * mv;
}`;
const PFS = `
varying vec3 vC; varying float vA;
void main() {
	vec2 d = gl_PointCoord - 0.5;
	float r = length(d);
	if (r > 0.5 || vA < 0.005) discard;
	float core = smoothstep(0.5, 0.0, r);
	gl_FragColor = vec4(vC * (0.6 + 0.6 * core * core), vA * core);
}`;
function pmat(additive) {
	return new T.ShaderMaterial({
		uniforms: { scale: PSCALE }, vertexShader: PVS, fragmentShader: PFS,
		transparent: true, depthWrite: false, blending: additive ? T.AdditiveBlending : T.NormalBlending,
	});
}
function makePS(n, additive) {
	const P = {
		n, next: 0, dirty: false,
		pos: new Float32Array(n * 3), col: new Float32Array(n * 3), size: new Float32Array(n), alpha: new Float32Array(n),
		vel: new Float32Array(n * 3), life: new Float32Array(n), max: new Float32Array(n),
		s0: new Float32Array(n), s1: new Float32Array(n), a0: new Float32Array(n), grav: new Float32Array(n), drag: new Float32Array(n),
	};
	const geo = new T.BufferGeometry();
	geo.setAttribute('position', new T.BufferAttribute(P.pos, 3).setUsage(T.DynamicDrawUsage));
	geo.setAttribute('pcolor', new T.BufferAttribute(P.col, 3).setUsage(T.DynamicDrawUsage));
	geo.setAttribute('psize', new T.BufferAttribute(P.size, 1).setUsage(T.DynamicDrawUsage));
	geo.setAttribute('palpha', new T.BufferAttribute(P.alpha, 1).setUsage(T.DynamicDrawUsage));
	P.geo = geo;
	P.obj = new T.Points(geo, pmat(additive));
	P.obj.frustumCulled = false;
	scene.add(P.obj);
	return P;
}
function emit(P, x, y, z, vx, vy, vz, life, s0, s1, rgb, a, grav, drag) {
	const i = P.next;
	P.next = (i + 1) % P.n;
	P.pos[i * 3] = x; P.pos[i * 3 + 1] = y; P.pos[i * 3 + 2] = z;
	P.vel[i * 3] = vx; P.vel[i * 3 + 1] = vy; P.vel[i * 3 + 2] = vz;
	P.col[i * 3] = rgb[0]; P.col[i * 3 + 1] = rgb[1]; P.col[i * 3 + 2] = rgb[2];
	P.life[i] = P.max[i] = life; P.s0[i] = s0; P.s1[i] = s1; P.a0[i] = a; P.grav[i] = grav || 0; P.drag[i] = drag || 0;
	P.size[i] = s0; P.alpha[i] = 0;
	P.dirty = true;
}
function pstep(P, dt) {
	for (let i = 0; i < P.n; i++) {
		if (P.life[i] <= 0) { P.alpha[i] = 0; continue; }
		P.life[i] -= dt;
		const u = 1 - P.life[i] / P.max[i], k = 1 - P.drag[i] * dt;
		P.vel[i * 3] *= k; P.vel[i * 3 + 2] *= k;
		P.vel[i * 3 + 1] = P.vel[i * 3 + 1] * k - P.grav[i] * dt;
		P.pos[i * 3] += P.vel[i * 3] * dt; P.pos[i * 3 + 1] += P.vel[i * 3 + 1] * dt; P.pos[i * 3 + 2] += P.vel[i * 3 + 2] * dt;
		P.size[i] = P.s0[i] + (P.s1[i] - P.s0[i]) * u;
		P.alpha[i] = P.life[i] <= 0 ? 0 : P.a0[i] * Math.min(1, u * 8) * (1 - u);
	}
	const a = P.geo.attributes;
	a.position.needsUpdate = true; a.psize.needsUpdate = true; a.palpha.needsUpdate = true;
	if (P.dirty) { a.pcolor.needsUpdate = true; P.dirty = false; }
}
function staticPoints(list, additive, flip) {
	const n = list.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), alpha = new Float32Array(n);
	list.forEach((h, i) => { pos.set([h[0], h[1], h[2]], i * 3); col.set(raw(h[4]), i * 3); size[i] = h[3]; alpha[i] = h[5]; });
	const geo = new T.BufferGeometry();
	geo.setAttribute('position', new T.BufferAttribute(pos, 3));
	geo.setAttribute('pcolor', new T.BufferAttribute(col, 3));
	geo.setAttribute('psize', new T.BufferAttribute(size, 1));
	geo.setAttribute('palpha', new T.BufferAttribute(alpha, 1));
	const p = new T.Points(geo, pmat(additive));
	p.frustumCulled = false;
	if (flip) { p.scale.y = -1; p.renderOrder = -3; }
	scene.add(p);
	return p;
}
let SPARK;
const SPC = [[1, 1, 1], [0.75, 0.93, 1], [0.55, 0.85, 1], [1, 0.82, 0.95], [0.8, 1, 0.93], [1, 0.95, 0.75]];
function burst(p, n, sp, cols) {
	for (let i = 0; i < n; i++) {
		const u = rnd(-1, 1), a = rnd(0, TAU), r = Math.sqrt(1 - u * u), v = rnd(0.4, 1) * (sp || 2.2);
		emit(SPARK, p.x, p.y, p.z, Math.cos(a) * r * v, u * v + 0.4, Math.sin(a) * r * v, rnd(0.7, 1.4), rnd(0.08, 0.2), 0.01, pick(cols || SPC), 1, 0.6, 1.6);
	}
}

// ---------- audio (all made with WebAudio, no files) ----------
let AC = null, master = null, mgain = null, nbuf = null;
function audioStart() {
	if (!AC) {
		AC = new (window.AudioContext || window.webkitAudioContext)();
		master = AC.createGain(); master.gain.value = 0.9; master.connect(AC.destination);
		mgain = AC.createGain(); mgain.gain.value = opt.music ? 0.3 : 0; mgain.connect(master);
		nbuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
		const d = nbuf.getChannelData(0);
		for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
	}
	AC.resume();
}
function out(p, ref) {
	if (!p) return master;
	const n = AC.createPanner();
	n.panningModel = 'HRTF'; n.distanceModel = 'inverse';
	n.refDistance = ref || 2; n.rolloffFactor = 1; n.maxDistance = 400;
	if (n.positionX) { n.positionX.value = p.x; n.positionY.value = p.y; n.positionZ.value = p.z; }
	else n.setPosition(p.x, p.y, p.z);
	n.connect(master);
	return n;
}
function tone(dst, type, f0, f1, t0, dur, vol, att) {
	const o = AC.createOscillator(), g = AC.createGain();
	o.type = type;
	o.frequency.setValueAtTime(f0, t0);
	if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
	g.gain.setValueAtTime(0.0001, t0);
	g.gain.exponentialRampToValueAtTime(vol, t0 + (att || 0.005));
	g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
	o.connect(g); g.connect(dst);
	o.start(t0); o.stop(t0 + dur + 0.05);
}
function noise(dst, t0, dur, vol, ft, fq, q, fq1) {
	const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
	s.buffer = nbuf; s.loop = true;
	f.type = ft; f.frequency.setValueAtTime(fq, t0); f.Q.value = q || 0.7;
	if (fq1) f.frequency.exponentialRampToValueAtTime(fq1, t0 + dur);
	g.gain.setValueAtTime(0.0001, t0);
	g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.05, dur * 0.3));
	g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
	s.connect(f); f.connect(g); g.connect(dst);
	s.start(t0, Math.random() * 0.5); s.stop(t0 + dur + 0.05);
}
const mf = (n) => 440 * Math.pow(2, (n - 69) / 12);
function celesta(dst, f, t, v, len) {
	tone(dst, 'sine', f, f, t, len || 1.6, v, 0.004);
	tone(dst, 'sine', f * 2, f * 2, t, 0.6, v * 0.35, 0.003);
	tone(dst, 'sine', f * 4.01, f * 4.01, t, 0.25, v * 0.1, 0.002);
}
const SFX = {
	whoosh(p) { const d = out(p, 1.5), t = AC.currentTime; noise(d, t, 0.45, 0.25, 'bandpass', 900, 1.5, 5000); tone(d, 'sine', 1400, 2600, t, 0.3, 0.05); },
	grow(p, n) {
		const d = out(p, 6), t = AC.currentTime;
		celesta(d, mf(n), t, 0.45, 2.2); celesta(d, mf(n + 12), t + 0.07, 0.15, 1.2);
		for (let i = 0; i < 7; i++) { const f = rnd(2500, 6500), s = t + rnd(0, 0.35); tone(d, 'sine', f, f * 1.02, s, 0.09, 0.08); }
		noise(d, t, 0.5, 0.18, 'highpass', 4000, 0.7);
	},
	tap(p) { const d = out(p, 1), t = AC.currentTime; for (let i = 0; i < 4; i++) { const f = rnd(1800, 3600); tone(d, 'sine', f, f * 1.5, t + i * 0.04, 0.2, 0.12); } },
	bloom(p, n) { const d = out(p, 2), t = AC.currentTime; celesta(d, mf(n), t, 0.35, 1.4); celesta(d, mf(n + 7), t + 0.1, 0.18, 1.0); },
	squeak(p) { const d = out(p, 2), t = AC.currentTime; tone(d, 'triangle', 900, 1700, t, 0.1, 0.3, 0.01); tone(d, 'triangle', 1000, 1900, t + 0.14, 0.12, 0.25, 0.01); },
	boom(p) { const d = out(p, 20), t = AC.currentTime; tone(d, 'sine', 90, 40, t, 0.5, 0.6); noise(d, t, 0.9, 0.35, 'lowpass', 900); for (let i = 0; i < 10; i++) noise(d, t + 0.3 + rnd(0, 0.9), 0.04, 0.12, 'highpass', 3000); },
	lift(p) { const d = out(p, 8), t = AC.currentTime; noise(d, t, 1.2, 0.08, 'bandpass', 600, 2, 3000); },
	fanfare(big) {
		const t = AC.currentTime + 0.05, ns = big ? [60, 64, 67, 72, 76, 79, 84, 88] : [67, 71, 74, 79, 83, 86];
		ns.forEach((n, i) => { celesta(master, mf(n), t + i * 0.11, 0.3, 2.6); tone(master, 'triangle', mf(n - 12), mf(n - 12), t + i * 0.11, 1.4, 0.05, 0.05); });
		tone(master, 'sine', mf(36), mf(36), t, 4, 0.2, 0.6);
		noise(master, t, 3.5, 0.08, 'highpass', 6000);
	},
};
const sfx = (name, ...a) => { if (AC) SFX[name](...a); };

// soft music: an original slow music box over four dreamy chords
const CHORDS = [[48, [60, 64, 67, 71, 74]], [45, [57, 60, 64, 67, 71]], [41, [57, 60, 64, 65, 69]], [43, [55, 59, 62, 64, 67]]];
const BEAT = 60 / 76;
const ARP = [0, 2, 1, 3, 2, 4, 3, 1];
let mStart = 0, mStep = 0;
function musicTick() {
	if (!AC) return;
	const now = AC.currentTime;
	if (!mStart) mStart = now + 0.8;
	for (;;) {
		const at = mStart + mStep * BEAT / 2;
		if (at > now + 0.4) break;
		if (at > now - 0.05) {
			const bar = Math.floor(mStep / 8) % 4, st = mStep % 8, [root, ch] = CHORDS[bar];
			if (st === 0) {
				for (let i = 0; i < 3; i++) { const f = mf(ch[i]); tone(mgain, 'triangle', f, f, at, BEAT * 4.2, 0.035, 0.9); }
				tone(mgain, 'sine', mf(root), mf(root), at, BEAT * 3.8, 0.14, 0.25);
			}
			if (st !== 7 || bar % 2) celesta(mgain, mf(ch[ARP[st] % ch.length] + 12), at, st % 2 ? 0.07 : 0.11);
		}
		mStep++;
	}
}
function chordNote(i, up) {
	const bar = AC && mStart ? Math.floor(Math.max(0, AC.currentTime - mStart) / (BEAT * 4)) % 4 : 0;
	const ch = CHORDS[bar][1];
	return ch[i % ch.length] + 12 * (up + Math.floor(i / ch.length) % 2);
}
let amb = null;
function ambTick(waveSum) {
	if (!AC) return;
	if (!amb) {
		const mk = (type, fq, q) => {
			const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
			s.buffer = nbuf; s.loop = true; f.type = type; f.frequency.value = fq; f.Q.value = q; g.gain.value = 0;
			s.connect(f); f.connect(g); g.connect(master); s.start();
			return { f, g };
		};
		amb = { wind: mk('lowpass', 380, 0.8), sh: mk('highpass', 5200, 0.6) };
	}
	const t = AC.currentTime;
	amb.wind.g.gain.setTargetAtTime(0.035 + 0.02 * Math.sin(t * 0.3), t, 0.5);
	amb.sh.g.gain.setTargetAtTime(Math.min(0.1, waveSum * 0.04), t, 0.08);
}
const _lv = new T.Vector3(), _lf = new T.Vector3(), _lu = new T.Vector3(), _lq = new T.Quaternion();
function listen() {
	if (!AC) return;
	camera.getWorldPosition(_lv); camera.getWorldDirection(_lf); camera.getWorldQuaternion(_lq);
	_lu.set(0, 1, 0).applyQuaternion(_lq);
	const L = AC.listener;
	if (L.positionX) {
		L.positionX.value = _lv.x; L.positionY.value = _lv.y; L.positionZ.value = _lv.z;
		L.forwardX.value = _lf.x; L.forwardY.value = _lf.y; L.forwardZ.value = _lf.z;
		L.upX.value = _lu.x; L.upY.value = _lu.y; L.upZ.value = _lu.z;
	} else {
		L.setPosition(_lv.x, _lv.y, _lv.z);
		L.setOrientation(_lf.x, _lf.y, _lf.z, _lu.x, _lu.y, _lu.z);
	}
}

// ---------- the ice: one shader for the palace. Each part has a birth time and grows from its anchor ----------
const U = { time: { value: 0 }, pulse: { value: 0 }, fogC: { value: new T.Color().setRGB(...raw(FOGHEX)) }, fogD: { value: 0.0028 }, glow: { value: 0 }, aur: { value: 0.5 } };
const ICE_VS = `
attribute vec3 color; attribute vec3 aAnchor; attribute float aBirth; attribute float aGlow;
uniform float uTime;
varying vec3 vW; varying vec3 vC; varying float vG; varying float vF; varying float vK;
float back(float x) { x = clamp(x, 0.0, 1.0); float a = x - 1.0; return 1.0 + 2.70158 * a * a * a + 1.70158 * a * a; }
void main() {
	float age = uTime - aBirth;
	vec3 p = aAnchor;
	if (age > 0.0) {
		float sy = back(age / 0.8), sx = back((age - 0.12) / 0.8);
		p = aAnchor + (position - aAnchor) * vec3(sx, sy, sx);
	}
	vec4 lp = vec4(p, 1.0);
	#ifdef USE_INSTANCING
	lp = instanceMatrix * lp;
	#endif
	vec4 w = modelMatrix * lp;
	vW = w.xyz; vC = color; vG = aGlow;
	vK = fract(sin(dot(aAnchor, vec3(3.1, 7.7, 5.3))) * 437.5);
	vF = age > 0.0 ? exp(-age * 1.5) : 0.0;
	gl_Position = projectionMatrix * viewMatrix * w;
}`;
const ICE_FS = `
uniform float uTime; uniform float uPulse; uniform float uDim; uniform float uFogD; uniform vec3 uFogC;
varying vec3 vW; varying vec3 vC; varying float vG; varying float vF; varying float vK;
float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
vec3 sky(vec3 d) {
	float ay = abs(d.y);
	vec3 c = mix(vec3(0.46, 0.38, 0.70), vec3(0.14, 0.18, 0.46), smoothstep(0.0, 0.35, ay));
	c = mix(c, vec3(0.04, 0.06, 0.18), smoothstep(0.35, 0.95, ay));
	c += vec3(0.08, 0.6, 0.45) * smoothstep(0.12, 0.5, d.y) * (0.5 + 0.5 * sin(d.x * 5.0 + uTime * 0.25)) * 0.55;
	return c;
}
void main() {
	vec3 N = normalize(cross(dFdx(vW), dFdy(vW)));
	vec3 V = normalize(cameraPosition - vW);
	if (dot(N, V) < 0.0) N = -N;
	float nv = clamp(dot(N, V), 0.0, 1.0);
	float fr = pow(1.0 - nv, 3.0);
	vec3 R = reflect(-V, N);
	vec3 env = sky(R);
	vec3 tint = vC * mix(vec3(0.92, 0.96, 1.04), vec3(1.04, 0.98, 1.0), vK);
	float up = 0.5 + 0.5 * N.y, hgt = smoothstep(-2.0, 30.0, abs(vW.y));
	vec3 deep = tint * vec3(0.06, 0.15, 0.40);
	vec3 lit = tint * vec3(0.46, 0.71, 0.96);
	float band = 0.5 + 0.5 * sin(vW.y * 0.9 - uTime * 1.1 + sin(vW.x * 0.4 + vW.z * 0.3) * 2.0);
	vec3 body = mix(deep, lit, clamp(nv * 0.3 + up * 0.25 + band * 0.18 + hgt * 0.22 + vK * 0.1, 0.0, 1.0));
	vec3 col = mix(body, env * 1.35, 0.1 + 0.8 * fr);
	col = mix(col, vec3(0.86, 0.94, 1.0), smoothstep(0.6, 0.97, N.y) * 0.6);
	vec3 L = normalize(vec3(-0.28, 0.32, -0.9));
	col += vec3(0.9, 0.95, 1.0) * pow(max(dot(R, L), 0.0), 60.0) * 1.3;
	vec3 gp = vW * 9.0;
	float h = hash(floor(gp)), gd = length(fract(gp) - 0.5);
	col += vec3(0.9, 0.97, 1.0) * step(0.9, h) * smoothstep(0.2, 0.0, gd) * (0.5 + 0.5 * sin(uTime * 4.0 + h * 60.0)) * (0.7 + fr) * 1.5;
	col = mix(col, vC * (0.95 + 0.2 * sin(uTime * 2.0 + vW.y * 1.7)), vG);
	col += vec3(0.65, 0.88, 1.0) * vF * 1.1;
	col += vec3(0.2, 0.45, 1.0) * uPulse * (0.35 + 0.65 * max(0.0, sin(vW.y * 0.5 - uTime * 5.0)));
	float d = length(cameraPosition - vW);
	col = mix(col, uFogC, 1.0 - exp(-uFogD * uFogD * d * d));
	gl_FragColor = vec4(col * uDim, 1.0);
}`;
function iceMat(dim) {
	return new T.ShaderMaterial({
		uniforms: { uTime: U.time, uPulse: U.pulse, uFogC: U.fogC, uFogD: U.fogD, uDim: { value: dim } },
		vertexShader: ICE_VS, fragmentShader: ICE_FS, side: T.DoubleSide,
	});
}
const ICE = iceMat(1), ICEM = iceMat(0.55);
const IC = { ice: 0xcdeeff, ice2: 0xb0dcff, deep: 0x96c4ff, lil: 0xe0d2ff, mint: 0xc4f7ea, pink: 0xffd8ee };
const GC = { win: 0x8fe6ff, warm: 0xffeab0, pink: 0xffb8e2, mint: 0xa8ffe0 };

// ---------- the builder: parts (with one anchor and one birth time), targets and buds ----------
const pieces = [], BUDS = [];
let CB = null, CP = null;
function newB() { return { pos: [], col: [], anc: [], glow: [], n: 0, geo: null, birth: null }; }
function piece(tg, ax, ay, az) {
	CP = { b: CB, start: CB.n, count: 0, a: [ax, ay, az], birth: UNBORN };
	pieces.push(CP);
	if (tg) tg.pieces.push(CP);
	return CP;
}
function staticPiece() { const p = piece(null, 0, 0, 0); p.birth = -100; return p; }
function add(geo, m, hex, glow) {
	const g = geo.index ? geo.toNonIndexed() : geo.clone();
	g.applyMatrix4(m);
	const p = g.attributes.position.array, k = p.length / 3, c = raw(hex), B = CB, a = CP.a, gl = glow || 0;
	for (let i = 0; i < k; i++) {
		B.pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
		B.col.push(c[0], c[1], c[2]);
		B.anc.push(a[0], a[1], a[2]);
		B.glow.push(gl);
	}
	B.n += k;
	CP.count = B.n - CP.start;
	g.dispose();
}
function bake(B) {
	const g = new T.BufferGeometry();
	g.setAttribute('position', new T.Float32BufferAttribute(B.pos, 3));
	g.setAttribute('color', new T.Float32BufferAttribute(B.col, 3));
	g.setAttribute('aAnchor', new T.Float32BufferAttribute(B.anc, 3));
	g.setAttribute('aGlow', new T.Float32BufferAttribute(B.glow, 1));
	const bt = new Float32Array(B.n);
	for (const pc of pieces) if (pc.b === B) bt.fill(pc.birth, pc.start, pc.start + pc.count);
	B.birth = new T.BufferAttribute(bt, 1).setUsage(T.DynamicDrawUsage);
	g.setAttribute('aBirth', B.birth);
	g.computeBoundingSphere();
	B.pos = B.col = B.anc = B.glow = null;
	B.geo = g;
	return g;
}
function setBirth(pc, t) {
	pc.birth = t;
	const a = pc.b.birth;
	if (!a) return;
	a.array.fill(t, pc.start, pc.start + pc.count);
	a.addUpdateRange(pc.start, pc.count);
	a.needsUpdate = true;
}
function bud(stage) {
	const b = { i: BUDS.length, stage, targets: [], solids: [], segs: [], left: 0, done: false, final: 0 };
	BUDS.push(b);
	return b;
}
function tgt(b, x, y, z) { const t = { p: new T.Vector3(x, y, z), pieces: [] }; b.targets.push(t); return t; }

// halos: soft glow points that fade in when their part is born
const HSETS = [];
let CH = null;
function haloSet() { const H = { list: [], geo: null }; HSETS.push(H); return H; }
function halo(x, y, z, size, hex, alpha) { CH.list.push({ p: [x, y, z], s: size, c: raw(hex), a: alpha, pc: CP }); }
function bakeHalos(H, parent, mparent, mflip) {
	const n = H.list.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), alpha = new Float32Array(n);
	H.list.forEach((h, i) => { pos.set(h.p, i * 3); col.set(h.c, i * 3); size[i] = h.s; });
	const geo = new T.BufferGeometry();
	geo.setAttribute('position', new T.BufferAttribute(pos, 3));
	geo.setAttribute('pcolor', new T.BufferAttribute(col, 3));
	geo.setAttribute('psize', new T.BufferAttribute(size, 1));
	geo.setAttribute('palpha', new T.BufferAttribute(alpha, 1).setUsage(T.DynamicDrawUsage));
	const P = new T.Points(geo, pmat(true));
	P.frustumCulled = false;
	parent.add(P);
	const Q = new T.Points(geo, pmat(true));
	Q.frustumCulled = false; Q.renderOrder = -2;
	if (mflip) Q.scale.y = -1;
	mparent.add(Q);
	H.geo = geo;
}
function haloStep(t) {
	for (const H of HSETS) {
		const al = H.geo.attributes.palpha;
		for (let i = 0; i < H.list.length; i++) {
			const h = H.list[i], age = t - h.pc.birth;
			al.array[i] = age <= 0 ? 0 : h.a * Math.min(1, age / 0.9) * (0.82 + 0.18 * Math.sin(t * 2.3 + i * 1.7));
		}
		al.needsUpdate = true;
	}
}

// palace geometry
const IG = {
	hex: new T.CylinderGeometry(1, 1, 1, 6), oct: new T.CylinderGeometry(1, 1, 1, 8),
	hexCone: new T.ConeGeometry(1, 1, 6), octCone: new T.ConeGeometry(1, 1, 8),
	gem: new T.OctahedronGeometry(1, 0), ico: new T.IcosahedronGeometry(1, 0), ico1: new T.IcosahedronGeometry(1, 1),
	sph: new T.SphereGeometry(1, 10, 7), box: new T.BoxGeometry(1, 1, 1),
};
const cache = {};
function cached(k, fn) { return cache[k] || (cache[k] = fn()); }
const taper = (rt, rb, seg) => cached('t' + rt + ',' + rb + ',' + seg, () => new T.CylinderGeometry(rt, rb, 1, seg));
const _oq = new T.Quaternion(), _ov = new T.Vector3(), _os = new T.Vector3();
function orient(x, y, z, dx, dy, dz, sx, sy, sz) {
	_ov.set(dx, dy, dz).normalize();
	_oq.setFromUnitVectors(UP, _ov);
	return new T.Matrix4().compose(new T.Vector3(x, y, z), _oq, _os.set(sx, sy, sz));
}
const xf = (base, m) => base ? base.clone().multiply(m) : m;
// a hexagonal crystal from its base along a direction
function crystal(x, y, z, dx, dy, dz, len, r, hex, glow, base) {
	const l = Math.hypot(dx, dy, dz), ux = dx / l, uy = dy / l, uz = dz / l;
	add(IG.hex, xf(base, orient(x + ux * len * 0.36, y + uy * len * 0.36, z + uz * len * 0.36, ux, uy, uz, r, len * 0.72, r)), hex, glow);
	add(IG.hexCone, xf(base, orient(x + ux * len * 0.86, y + uy * len * 0.86, z + uz * len * 0.86, ux, uy, uz, r, len * 0.28, r)), hex, glow);
}
// a hanging crystal drop: a short point up, a long point down
function drop(x, y, z, len, r, hex, glow) {
	add(IG.hexCone, M(x, y + len * 0.08, z, r, len * 0.16, r), hex, glow);
	add(IG.hex, M(x, y - len * 0.1, z, r, len * 0.2, r), hex, glow);
	add(IG.hexCone, M(x, y - len * 0.6, z, r, len * 0.8, r, PI, 0, 0), hex, glow);
}
// a wall or a portal with a pointed arch opening (and a round window)
function archGeo(W, H, s, spring, gable, holeR, holeY, depth) {
	return cached(['a', W, H, s, spring, gable, holeR, holeY, depth].join(','), () => {
		const sh = new T.Shape(), r = s * 0.85, cx = -s / 2 + r, th = Math.acos(-cx / r);
		sh.moveTo(-W / 2, 0); sh.lineTo(-s / 2, 0); sh.lineTo(-s / 2, spring);
		for (let i = 1; i <= 10; i++) { const a = PI + (th - PI) * i / 10; sh.lineTo(cx + r * Math.cos(a), spring + r * Math.sin(a)); }
		for (let i = 1; i <= 10; i++) { const a = (PI - th) * (1 - i / 10); sh.lineTo(-cx + r * Math.cos(a), spring + r * Math.sin(a)); }
		sh.lineTo(s / 2, 0); sh.lineTo(W / 2, 0); sh.lineTo(W / 2, H);
		if (gable) sh.lineTo(0, H + gable);
		sh.lineTo(-W / 2, H);
		sh.closePath();
		if (holeR) { const hp = new T.Path(); hp.absarc(0, holeY, holeR, 0, TAU, true); sh.holes.push(hp); }
		const g = new T.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1, curveSegments: 10 });
		g.translate(0, 0, -depth / 2);
		return g;
	});
}
// a glowing snowflake in the local xy plane
function flake(base, r, w, hex) {
	for (let i = 0; i < 3; i++) add(IG.box, xf(base, M(0, 0, 0, r * 2, w, w * 0.7, 0, 0, i * PI / 3)), hex, 1);
	for (let i = 0; i < 6; i++) {
		const a = i * PI / 3;
		for (const f of [0.5, 0.75]) for (const s of [-1, 1]) {
			const L = r * (f > 0.6 ? 0.2 : 0.3), bx = Math.cos(a) * r * f, by = Math.sin(a) * r * f, b = a + s * 0.85;
			add(IG.box, xf(base, M(bx + Math.cos(b) * L * 0.5, by + Math.sin(b) * L * 0.5, 0, L, w * 0.8, w * 0.6, 0, 0, b)), hex, 1);
		}
	}
	add(IG.gem, xf(base, M(0, 0, 0, r * 0.14, r * 0.14, w)), hex, 1);
}
// the frame of one arm: d = out from the middle, l = to the side
const armF = (k) => { const a = k * PI / 3; return { a, dx: Math.sin(a), dz: Math.cos(a), lx: Math.cos(a), lz: -Math.sin(a) }; };
const armP = (F, along, lat) => [F.dx * along + F.lx * lat, F.dz * along + F.lz * lat];

// ---------- the palace ----------
let palaceMesh, chMesh, chMirror;
const PAL = { towerR: 15.5, gateR: 19.8, portals: [9.6, 12.1, 14.6, 17.1] };
const SCULPT_ORDER = [0, 5, 1, 4, 2, 3];
function buildPalace() {
	CB = newB();
	CH = haloSet();
	const K6 = [0, 1, 2, 3, 4, 5];

	// 1. the glowing snowflake on the floor
	{
		const b = bud('out'), t = tgt(b, 0, 0.4, 0);
		piece(t, 0, 0, 0);
		const base = M(0, 0.03, 0, 1, 1, 1, 0, PI / 6, 0).multiply(M(0, 0, 0, 1, 1, 1, -PI / 2, 0, 0));
		flake(base, 6.2, 0.1, GC.win);
		for (const k of K6) {
			const F = armF(k), [x, z] = armP(F, 13.4, 0);
			add(IG.box, M(x, 0.03, z, 0.12, 0.03, 12.4, 0, F.a, 0), GC.win, 1);
			for (const s of [-1, 1]) { const [x2, z2] = armP(F, 13.4, s * 1.25); add(IG.box, M(x2, 0.03, z2, 0.05, 0.03, 12.4, 0, F.a, 0), GC.pink, 1); }
			const [hx, hz] = polar(k * 60, 6.6 * 0.866);
			add(IG.box, M(hx, 0.03, hz, 6.6, 0.03, 0.1, 0, F.a, 0), GC.win, 1);
		}
		halo(0, 0.3, 0, 3, 0x7fd0ff, 0.5);
	}
	// 2. the six walls of the great hall, front first
	for (const k of [0, 1, 5, 2, 4, 3]) {
		const b = bud('out'), F = armF(k), [x, z] = polar(k * 60, 6.93);
		const t = tgt(b, x, 3.4, z);
		piece(t, x, 0, z);
		add(archGeo(8.0, 7.6, 3.4, 3.0, 0, 0.62, 6.55, 0.6), M(x, 0, z, 1, 1, 1, 0, F.a, 0), IC.ice);
		const [ax, az] = polar(k * 60 - 30, 8), [bx, bz] = polar(k * 60 + 30, 8), ux = (bx - ax) / 8, uz = (bz - az) / 8;
		b.segs.push([ax, az, x - ux * 1.9, z - uz * 1.9, 0.55], [x + ux * 1.9, z + uz * 1.9, bx, bz, 0.55]);
	}
	// 3. corner pillars and the crystal crown on the walls
	{
		const b = bud('out');
		for (const k of K6) {
			const [x, z] = polar(k * 60 + 30, 8), t = tgt(b, x, 8, z);
			piece(t, x, 0, z);
			add(IG.hex, M(x, 4.3, z, 0.78, 8.6, 0.78, 0, k * PI / 3, 0), IC.ice2);
			add(IG.hex, M(x, 8.7, z, 0.95, 0.3, 0.95, 0, k * PI / 3, 0), IC.ice);
			crystal(x, 8.8, z, 0, 1, 0, 2.6, 0.42, IC.ice);
			b.solids.push([x, z, 1.0]);
			const F = armF(k), [wx, wz] = polar(k * 60, 6.93);
			for (const s of [-3, -1.6, 1.6, 3]) {
				const px = wx + F.lx * s, pz = wz + F.lz * s;
				crystal(px, 7.55, pz, F.dx * 0.25, 1, F.dz * 0.25, s * s > 4 ? 1.0 : 1.3, 0.16, k % 2 ? IC.lil : IC.ice);
			}
		}
	}
	// 4. the round snowflake windows over the doors
	{
		const b = bud('out');
		for (const k of K6) {
			const F = armF(k), [x, z] = polar(k * 60, 6.93), t = tgt(b, x, 6.55, z);
			piece(t, x, 6.55, z);
			flake(M(x, 6.55, z, 1, 1, 1, 0, F.a, 0), 0.56, 0.06, GC.win);
			halo(x + F.dx * 0.4, 6.55, z + F.dz * 0.4, 1.6, 0x6fc8ff, 0.4);
			halo(x - F.dx * 0.4, 6.55, z - F.dz * 0.4, 1.6, 0x6fc8ff, 0.4);
		}
	}
	const garden = (k) => {
		const b = bud('out'), [x, z] = polar(k * 60 + 30, 25), t = tgt(b, x, 2, z);
		piece(t, x, 0, z);
		const cs = [IC.lil, IC.mint, IC.ice, IC.pink];
		crystal(x, 0, z, 0, 1, 0, 4.6, 0.55, cs[k % 4]);
		for (let i = 0; i < 6; i++) {
			const a = i / 6 * TAU + k, dx = Math.sin(a), dz = Math.cos(a);
			crystal(x + dx * 0.7, 0, z + dz * 0.7, dx * 0.6, 1, dz * 0.6, srnd(1.4, 2.8), srnd(0.18, 0.32), cs[(i + k) % 4]);
		}
		halo(x, 2.4, z, 4, 0xb8a8ff, 0.18);
		b.solids.push([x, z, 1.4]);
	};
	const portalRing = (r) => {
		const b = bud('out');
		for (const k of K6) {
			const F = armF(k), [x, z] = armP(F, r, 0), t = tgt(b, x, 3.5, z);
			piece(t, x, 0, z);
			add(archGeo(4.6, 6.2, 3.4, 3.0, 1.1, 0, 0, 0.45), M(x, 0, z, 1, 1, 1, 0, F.a, 0), IC.ice);
			crystal(x, 7.2, z, 0, 1, 0, 1.2, 0.15, IC.ice);
			for (const s of [-1, 1]) {
				const [px, pz] = armP(F, r, s * 2.0);
				b.solids.push([px, pz, 0.55]);
				crystal(px, 6.15, pz, 0, 1, 0, 0.8, 0.13, IC.lil);
			}
		}
	};
	// 5. the arcades that go out from the hall, and the first crystal gardens
	garden(0);
	portalRing(PAL.portals[0]);
	portalRing(PAL.portals[1]);
	garden(5);
	portalRing(PAL.portals[2]);
	portalRing(PAL.portals[3]);
	// 6. the ridge, finials and lanterns of the arcades
	{
		const b = bud('out');
		for (const k of K6) {
			const F = armF(k), [x, z] = armP(F, 13.3, 0), t = tgt(b, x, 6.6, z);
			piece(t, x, 6.6, z);
			add(IG.hex, orient(x, 6.62, z, F.dx, 0, F.dz, 0.17, 12.4, 0.17), IC.ice2);
			for (let i = 0; i < 3; i++) {
				const along = (PAL.portals[i] + PAL.portals[i + 1]) / 2, [lx, lz] = armP(F, along, 0);
				add(IG.hex, M(lx, 6.1, lz, 0.025, 0.9, 0.025), IC.ice);
				add(IG.ico1, M(lx, 5.5, lz, 0.2), GC.warm, 1);
				crystal(lx, 5.32, lz, 0, -1, 0, 0.35, 0.08, GC.warm, 1);
				halo(lx, 5.5, lz, 1.2, 0xffd890, 0.45);
			}
		}
	}
	// 7. the gatehouses at the end of each arm
	{
		const b = bud('out');
		for (const k of K6) {
			const F = armF(k), [x, z] = armP(F, PAL.gateR, 0), t = tgt(b, x, 5, z);
			for (const s of [-1, 1]) {
				const [tx, tz] = armP(F, PAL.gateR, s * 3.4);
				piece(t, tx, 0, tz);
				add(IG.oct, M(tx, 4.6, tz, 0.95, 9.2, 0.95, 0, PI / 8, 0), IC.ice2);
				add(IG.oct, M(tx, 9.35, tz, 1.3, 0.3, 1.3, 0, PI / 8, 0), IC.ice);
				for (let i = 0; i < 4; i++) {
					const a = i * PI / 2 + PI / 4;
					add(IG.box, M(tx + Math.sin(a) * 0.9, 6.6, tz + Math.cos(a) * 0.9, 0.28, 0.9, 0.08, 0, a, 0), GC.win, 1);
				}
				b.solids.push([tx, tz, 1.25]);
			}
		}
	}
	{
		const b = bud('out');
		for (const k of K6) {
			const F = armF(k), [x, z] = armP(F, PAL.gateR, 0), t = tgt(b, x, 5, z);
			piece(t, x, 0, z);
			add(archGeo(5.8, 7.0, 3.6, 3.2, 1.5, 0.36, 6.5, 0.8), M(x, 0, z, 1, 1, 1, 0, F.a, 0), IC.ice);
			flake(M(x + F.dx * 0.45, 7.55, z + F.dz * 0.45, 1, 1, 1, 0, F.a, 0), 0.62, 0.07, GC.win);
			halo(x + F.dx * 0.6, 7.55, z + F.dz * 0.6, 2.4, 0x6fc8ff, 0.4);
			for (const s of [-1, 1]) { const [px, pz] = armP(F, PAL.gateR, s * 2.35); b.solids.push([px, pz, 0.75]); }
		}
	}
	{
		const b = bud('out');
		for (const k of K6) {
			const F = armF(k), [x, z] = armP(F, PAL.gateR, 0), t = tgt(b, x, 11, z);
			for (const s of [-1, 1]) {
				const [tx, tz] = armP(F, PAL.gateR, s * 3.4);
				piece(t, tx, 9.5, tz);
				add(IG.octCone, M(tx, 12.0, tz, 1.2, 5.0, 1.2, 0, PI / 8, 0), IC.ice);
				add(IG.ico1, M(tx, 14.75, tz, 0.26), GC.win, 1);
				halo(tx, 14.75, tz, 2.6, 0x6fd0ff, 0.5);
			}
		}
	}
	// 8. the big crystals on the sides of the arms (as on a snowflake)
	garden(1);
	for (const [r, len] of [[10.85, 3.6], [15.85, 3.0]]) {
		const b = bud('out');
		for (const k of K6) {
			const F = armF(k), [x, z] = armP(F, r, 0), t = tgt(b, x, 2, z);
			for (const s of [-1, 1]) {
				const [bx, bz] = armP(F, r, s * 2.55);
				piece(t, bx, 0, bz);
				const hx = F.dx * 0.5 + F.lx * s * 0.866, hz = F.dz * 0.5 + F.lz * s * 0.866;
				crystal(bx, 0, bz, hx * 0.82, 0.57, hz * 0.82, len, 0.42, k % 2 ? IC.mint : IC.lil);
				crystal(bx, 0, bz, hx * 0.4, 1, hz * 0.4, len * 0.55, 0.26, IC.ice);
				crystal(bx - F.dx * 0.5, 0, bz - F.dz * 0.5, hx * 0.9, 0.35, hz * 0.9, len * 0.45, 0.2, IC.ice);
				b.solids.push([bx, bz, 0.7]);
			}
		}
	}
	garden(4);
	// 9. the six towers, one by one
	const TW = K6.map(k => { const [x, z] = polar(k * 60 + 30, PAL.towerR); return { x, z, a: (k * 60 + 30) * PI / 180 }; });
	for (const k of [0, 5, 1, 4, 2, 3]) {
		const b = bud('out'), { x, z } = TW[k], t = tgt(b, x, 5, z);
		piece(t, x, 0, z);
		add(IG.oct, M(x, 0.4, z, 2.45, 0.8, 2.45, 0, PI / 8, 0), IC.ice2);
		add(taper(1.8, 2.0, 8), M(x, 6.8, z, 1, 12, 1, 0, PI / 8, 0), IC.ice);
		b.solids.push([x, z, 2.5]);
	}
	{
		const b = bud('out');
		for (const k of K6) {
			const { x, z, a } = TW[k], t = tgt(b, x, 7, z);
			piece(t, x, 7, z);
			for (const y of [4, 7.5, 10.6]) for (let i = 0; i < 4; i++) {
				const w = i * PI / 2 + (y > 7 ? PI / 4 : 0), r = (2.0 - (y - 0.8) / 12 * 0.2) * 0.924 + 0.02;
				add(IG.box, M(x + Math.sin(w) * r, y, z + Math.cos(w) * r, 0.36, 1.1, 0.1, 0, w, 0), GC.win, 1);
				add(IG.gem, M(x + Math.sin(w) * r, y + 0.7, z + Math.cos(w) * r, 0.18, 0.22, 0.06, 0, w, 0), GC.win, 1);
			}
		}
	}
	{
		const b = bud('out');
		for (const k of K6) {
			const { x, z, a } = TW[k], t = tgt(b, x, 13, z);
			piece(t, x, 12.8, z);
			add(IG.oct, M(x, 13.02, z, 2.6, 0.45, 2.6, 0, PI / 8, 0), IC.ice2);
			for (let i = 0; i < 16; i++) {
				const w = a + i / 16 * TAU, dx = Math.sin(w), dz = Math.cos(w);
				crystal(x + dx * 2.45, 13.2, z + dz * 2.45, dx * 0.35, 1, dz * 0.35, i % 2 ? 0.7 : 1.05, 0.12, i % 2 ? IC.lil : IC.ice);
			}
		}
	}
	{
		const b = bud('out');
		for (const k of K6) {
			const { x, z, a } = TW[k], t = tgt(b, x, 14.7, z);
			piece(t, x, 13.25, z);
			add(IG.oct, M(x, 14.75, z, 1.45, 3, 1.45, 0, PI / 8, 0), IC.ice);
			for (let i = 0; i < 4; i++) {
				const w = i * PI / 2 + PI / 4, r = 1.45 * 0.924 + 0.02;
				add(IG.box, M(x + Math.sin(w) * r, 14.8, z + Math.cos(w) * r, 0.3, 1.3, 0.08, 0, w, 0), GC.pink, 1);
			}
		}
	}
	garden(2);
	for (const k of [0, 5, 1, 4, 2, 3]) {
		const b = bud('out'), { x, z } = TW[k], t = tgt(b, x, 19, z);
		piece(t, x, 16.25, z);
		add(IG.octCone, M(x, 20.5, z, 1.75, 8.5, 1.75, 0, PI / 8, 0), IC.ice);
		for (let i = 0; i < 8; i++) {
			const w = i / 8 * TAU + PI / 8, dx = Math.sin(w), dz = Math.cos(w);
			crystal(x + dx * 1.6, 16.3, z + dz * 1.6, dx * 0.5, 1, dz * 0.5, 1.4, 0.16, IC.ice2);
		}
	}
	{
		const b = bud('out');
		for (const k of K6) {
			const { x, z } = TW[k], t = tgt(b, x, 25, z);
			piece(t, x, 24.7, z);
			add(IG.ico1, M(x, 25.0, z, 0.36), GC.win, 1);
			add(IG.gem, M(x, 26.0, z, 0.22, 0.6, 0.22), GC.warm, 1);
			halo(x, 25.2, z, 4.5, 0x7fd8ff, 0.55);
		}
	}
	garden(3);
	// 10. the dome of the great hall and the high spire
	{
		const b = bud('out');
		for (let i = 0; i < 12; i++) {
			const w = i / 12 * TAU + PI / 12, dx = Math.sin(w), dz = Math.cos(w), t = tgt(b, dx * 8.4, 9, dz * 8.4);
			piece(t, dx * 8.4, 8.6, dz * 8.4);
			crystal(dx * 8.35, 8.4, dz * 8.35, dx * 0.9, 1, dz * 0.9, 1.8, 0.2, i % 2 ? IC.ice : IC.lil);
		}
	}
	{
		const b = bud('out'), t = tgt(b, 0, 12, 0);
		piece(t, 0, 7.6, 0);
		const pts = [[7.98, 0], [8.5, 1.2], [8.7, 2.4], [8.25, 4.0], [6.9, 5.6], [4.9, 7.2], [2.9, 8.6], [1.5, 9.8], [0.95, 10.7], [0.9, 11.0]].map(p => new T.Vector2(p[0], p[1] + 7.6));
		add(new T.LatheGeometry(pts, 6, PI / 6), M(), IC.ice);
		halo(0, 13, 0, 12, 0x5fb0ff, 0.16);
	}
	{
		const b = bud('out'), t = tgt(b, 0, 19.5, 0);
		piece(t, 0, 18.4, 0);
		add(IG.hex, M(0, 19.4, 0, 0.95, 2, 0.95, 0, PI / 6, 0), IC.ice2);
		add(IG.hex, M(0, 20.5, 0, 1.45, 0.3, 1.45, 0, PI / 6, 0), IC.ice);
		for (let i = 0; i < 6; i++) {
			const w = i / 6 * TAU + PI / 6, dx = Math.sin(w), dz = Math.cos(w);
			crystal(dx * 1.35, 20.6, dz * 1.35, dx * 0.4, 1, dz * 0.4, 1.3, 0.14, IC.lil);
			const fw = i / 6 * TAU;
			add(IG.box, M(Math.sin(fw) * 0.84, 19.3, Math.cos(fw) * 0.84, 0.25, 1.1, 0.06, 0, fw, 0), GC.win, 1);
		}
	}
	{
		const b = bud('out'), t = tgt(b, 0, 24, 0);
		piece(t, 0, 20.6, 0);
		add(taper(0.45, 0.9, 6), M(0, 24.1, 0, 1, 7, 1, 0, PI / 6, 0), IC.ice);
		add(IG.hex, M(0, 27.6, 0, 0.7, 0.25, 0.7, 0, PI / 6, 0), IC.ice2);
	}
	{
		const b = bud('out'), t = tgt(b, 0, 31, 0);
		piece(t, 0, 27.6, 0);
		add(IG.hexCone, M(0, 31.1, 0, 0.45, 7, 0.45, 0, PI / 6, 0), IC.ice);
	}
	{
		const b = bud('out'), t = tgt(b, 0, 35.4, 0);
		b.final = 1;
		piece(t, 0, 35.4, 0);
		add(G.star, M(0, 35.4, 0, 2.6, 2.6, 2.2), GC.warm, 1);
		add(G.star, M(0, 35.4, 0, 2.6, 2.6, 2.2, 0, PI / 2, 0), GC.warm, 1);
		add(IG.ico1, M(0, 35.4, 0, 0.35), 0xffffff, 1);
		halo(0, 35.4, 0, 16, 0xffd890, 0.55);
		halo(0, 35.4, 0, 5, 0xffffff, 0.7);
	}

	// ---------- inside the great hall ----------
	const fount = [];
	{
		const b = bud('in'), t = tgt(b, 0, 0.5, 0);
		piece(t, 0, 0, 0);
		const bowl = [[0, 0], [1.6, 0], [1.75, 0.55], [1.55, 0.62], [1.32, 0.26], [0, 0.26]].map(p => new T.Vector2(p[0], p[1]));
		add(new T.LatheGeometry(bowl, 12), M(), IC.ice2);
		add(IG.oct, M(0, 0.05, 0, 1.85, 0.1, 1.85), GC.win, 1);
		b.solids.push([0, 0, 2.0]);
		fount.push(b);
	}
	const sculpt = (k) => {
		const b = bud('in'), [x, z] = polar(k * 60 + 30, 5.9), t = tgt(b, x, 1.3, z);
		piece(t, x, 0, z);
		add(IG.hex, M(x, 0.35, z, 0.55, 0.7, 0.55), IC.ice2);
		add(IG.hex, M(x, 0.73, z, 0.62, 0.06, 0.62), GC.win, 1);
		sculpture(k, M(x, 0.76, z, 1.3, 1.3, 1.3, 0, Math.atan2(-x, -z), 0));
		halo(x, 1.4, z, 2.2, 0x9fd8ff, 0.18);
		b.solids.push([x, z, 0.8]);
	};
	sculpt(SCULPT_ORDER[0]);
	sculpt(SCULPT_ORDER[1]);
	{
		const b = bud('in'), t = tgt(b, 0, 1.6, 0);
		piece(t, 0, 0.26, 0);
		add(IG.hex, M(0, 0.9, 0, 0.24, 1.3, 0.24), IC.ice);
		const bowl = [[0, 0], [0.82, 0], [0.92, 0.32], [0.78, 0.36], [0.64, 0.12], [0, 0.12]].map(p => new T.Vector2(p[0], p[1] + 1.5));
		add(new T.LatheGeometry(bowl, 10), M(), IC.ice2);
		fount.push(b);
	}
	sculpt(SCULPT_ORDER[2]);
	sculpt(SCULPT_ORDER[3]);
	// the chandelier is a second mesh: it turns slowly
	const mainB = CB, mainH = CH;
	const chB = newB(), chH = haloSet();
	const chand = [];
	CB = chB; CH = chH;
	{
		const b = bud('in'), t = tgt(b, 0, 15, 0);
		piece(t, 0, 18.2, 0);
		add(IG.hex, M(0, 15.6, 0, 0.09, 5.2, 0.09), IC.ice);
		add(new T.TorusGeometry(2.0, 0.07, 4, 24), M(0, 12.7, 0, 1, 1, 1, PI / 2, 0, 0), IC.ice);
		for (let i = 0; i < 6; i++) {
			const w = i / 6 * TAU;
			add(IG.hex, orient(Math.sin(w) * 1.0, 13.55, Math.cos(w) * 1.0, Math.sin(w) * 2, -1.7, Math.cos(w) * 2, 0.035, 2.3, 0.035), IC.ice);
		}
		chand.push(b);
	}
	CB = mainB; CH = mainH;
	{
		const b = bud('in'), t = tgt(b, 0, 1.6, 0);
		piece(t, 0, 1.85, 0);
		for (let i = 0; i < 8; i++) {
			const w = i / 8 * TAU, dx = Math.sin(w), dz = Math.cos(w);
			const c = new T.QuadraticBezierCurve3(new T.Vector3(dx * 0.75, 1.82, dz * 0.75), new T.Vector3(dx * 1.4, 2.4, dz * 1.4), new T.Vector3(dx * 1.42, 0.55, dz * 1.42));
			add(new T.TubeGeometry(c, 10, 0.055, 5, false), M(), IC.ice);
			crystal(dx * 1.42, 0.5, dz * 1.42, dx, 1.2, dz, 0.35, 0.07, IC.ice);
		}
		fount.push(b);
	}
	sculpt(SCULPT_ORDER[4]);
	sculpt(SCULPT_ORDER[5]);
	CB = chB; CH = chH;
	{
		const b = bud('in'), t = tgt(b, 0, 12.5, 0);
		for (let i = 0; i < 12; i++) {
			const w = i / 12 * TAU, x = Math.sin(w) * 2.0, z = Math.cos(w) * 2.0;
			piece(t, x, 12.6, z);
			drop(x, 12.55, z, 0.95, 0.09, i % 2 ? IC.ice : IC.lil);
			add(IG.ico1, M(x, 12.85, z, 0.11), GC.warm, 1);
			halo(x, 12.85, z, 1.0, 0xffd890, 0.45);
		}
		chand.push(b);
	}
	{
		const b = bud('in'), t = tgt(b, 0, 11.8, 0);
		piece(t, 0, 12.2, 0);
		add(new T.TorusGeometry(1.2, 0.06, 4, 18), M(0, 11.9, 0, 1, 1, 1, PI / 2, 0, 0), IC.ice);
		for (let i = 0; i < 8; i++) {
			const w = i / 8 * TAU + 0.2, x = Math.sin(w) * 1.2, z = Math.cos(w) * 1.2;
			drop(x, 11.85, z, 0.75, 0.08, i % 2 ? IC.mint : IC.ice);
			add(IG.hex, orient(x * 0.5, 12.4, z * 0.5, x, -1.0, z, 0.03, 1.5, 0.03), IC.ice);
		}
		chand.push(b);
	}
	CB = mainB; CH = mainH;
	{
		const b = bud('in'), t = tgt(b, 0, 2.6, 0);
		piece(t, 0, 1.6, 0);
		crystal(0, 1.6, 0, 0, 1, 0, 1.5, 0.22, IC.ice);
		for (let i = 0; i < 5; i++) { const w = i / 5 * TAU; crystal(Math.sin(w) * 0.2, 1.6, Math.cos(w) * 0.2, Math.sin(w) * 0.5, 1, Math.cos(w) * 0.5, 0.8, 0.12, i % 2 ? IC.lil : IC.mint); }
		add(IG.ico1, M(0, 3.25, 0, 0.16), GC.warm, 1);
		halo(0, 3.25, 0, 2.4, 0xffe0a0, 0.6);
		fount.push(b);
	}
	{
		const b = bud('in');
		for (const k of K6) {
			const [x, z] = polar(k * 60 + 30, 7.15), t = tgt(b, x, 3, z);
			piece(t, x, 0, z);
			crystal(x, 0, z, 0, 1, 0, 6.8, 0.3, k % 2 ? IC.lil : IC.mint);
			add(IG.ico1, M(x, 4.2, z, 0.14), GC.pink, 1);
			halo(x, 4.2, z, 1.4, 0xff9fd8, 0.4);
		}
	}
	CB = chB; CH = chH;
	{
		const b = bud('in'), t = tgt(b, 0, 11, 0);
		b.final = 2;
		piece(t, 0, 12.7, 0);
		drop(0, 12.6, 0, 2.0, 0.28, IC.ice);
		add(IG.ico1, M(0, 11.4, 0, 0.22), GC.warm, 1);
		add(IG.gem, M(0, 10.2, 0, 0.2, 0.36, 0.2), GC.pink, 1);
		halo(0, 11.4, 0, 3, 0xffe0a0, 0.6);
		halo(0, 10.2, 0, 1.6, 0xff9fd8, 0.5);
		chand.push(b);
	}
	CB = mainB; CH = mainH;

	// crystals on the shore that are always there
	staticPiece();
	for (let i = 0; i < 16; i++) {
		const a = srnd(0, TAU), r = srnd(44, 53), x = Math.sin(a) * r, z = Math.cos(a) * r;
		if (Math.abs(a - 0) < 0.25 || Math.abs(a - TAU) < 0.25) continue;
		const n = 3 + (i % 3), cs = [IC.ice, IC.lil, IC.mint];
		for (let j = 0; j < n; j++) {
			const w = srnd(0, TAU), dx = Math.sin(w), dz = Math.cos(w);
			crystal(x + dx * 0.4, groundH(x, z) - 0.2, z + dz * 0.4, dx * 0.5, 1, dz * 0.5, srnd(1.0, 2.6), srnd(0.15, 0.3), cs[(i + j) % 3]);
		}
	}

	// bake the meshes, and their mirror images under the ice
	palaceMesh = new T.Mesh(bake(mainB), ICE);
	const pm = new T.Mesh(mainB.geo, ICEM);
	pm.scale.y = -1;
	scene.add(palaceMesh, pm);
	chMesh = new T.Mesh(bake(chB), ICE);
	chMirror = new T.Mesh(chB.geo, ICEM);
	chMirror.scale.y = -1;
	scene.add(chMesh, chMirror);
	bakeHalos(mainH, scene, scene, true);
	bakeHalos(chH, chMesh, chMirror, false);
	ents.push((dt, t) => { chMesh.rotation.y = chMirror.rotation.y = t * 0.12; });
	// sparkles of the magic fountain
	const top = fount[fount.length - 1];
	ents.push((dt, t) => {
		if (!top.done || Math.random() > 0.7) return;
		const a = rnd(0, TAU), v = rnd(0.5, 1.1);
		emit(SPARK, 0, 3.3, 0, Math.sin(a) * v, rnd(1.6, 2.6), Math.cos(a) * v, rnd(1.4, 2.0), rnd(0.05, 0.1), 0.02, pick(SPC), 0.9, 1.6, 0.3);
	});
}

// the ice sculptures in the hall (they look to the middle of the hall)
function sculpture(k, B) {
	const P = (geo, hex, m, glow) => add(geo, B.clone().multiply(m), hex, glow);
	const I = IC.ice, L = IC.lil, MI = IC.mint, E = 0xa0f4ff, S = IG.sph;
	const both = (fn) => { fn(-1); fn(1); };
	if (k === 0) { // penguin
		P(S, I, M(0, 0.42, 0, 0.27, 0.4, 0.24));
		P(S, MI, M(0, 0.4, 0.09, 0.2, 0.3, 0.16));
		P(S, I, M(0, 0.86, 0, 0.19));
		P(IG.hexCone, L, M(0, 0.84, 0.22, 0.045, 0.13, 0.045, PI / 2, 0, 0));
		both(s => { P(S, E, M(s * 0.07, 0.9, 0.16, 0.03), 1); P(S, I, M(s * 0.27, 0.46, 0, 0.05, 0.22, 0.1, 0, 0, s * 0.3)); P(S, L, M(s * 0.1, 0.03, 0.1, 0.08, 0.03, 0.12)); });
	} else if (k === 1) { // bunny
		P(S, I, M(0, 0.32, 0, 0.3, 0.3, 0.38));
		P(S, I, M(0, 0.64, 0.24, 0.21, 0.2, 0.21));
		P(S, MI, M(0, 0.4, -0.38, 0.1));
		both(s => { P(S, L, M(s * 0.08, 0.95, 0.2, 0.06, 0.25, 0.035, -0.15, 0, s * 0.18)); P(S, E, M(s * 0.1, 0.68, 0.41, 0.028), 1); P(S, I, M(s * 0.13, 0.06, 0.18, 0.07, 0.05, 0.16)); });
	} else if (k === 2) { // reindeer
		P(S, I, M(0, 0.78, 0, 0.26, 0.26, 0.5));
		both(s => { for (const f of [-1, 1]) P(IG.hex, I, M(s * 0.13, 0.3, f * 0.32, 0.05, 0.62, 0.05)); });
		P(IG.hex, I, orient(0, 1.0, 0.42, 0, 1, 0.5, 0.09, 0.45, 0.09));
		P(S, I, M(0, 1.24, 0.56, 0.13, 0.12, 0.2));
		P(S, L, M(0, 1.2, 0.76, 0.05));
		P(S, MI, M(0, 0.9, -0.5, 0.08));
		both(s => {
			P(S, E, M(s * 0.09, 1.28, 0.66, 0.025), 1);
			crystal(s * 0.07, 1.34, 0.5, s * 0.5, 1, -0.25, 0.5, 0.03, L, 0, B);
			crystal(s * 0.18, 1.55, 0.42, s * 0.8, 0.6, 0.3, 0.25, 0.025, L, 0, B);
			crystal(s * 0.12, 1.46, 0.46, s * 0.1, 1, 0.5, 0.22, 0.025, L, 0, B);
		});
	} else if (k === 3) { // snowman
		P(S, I, M(0, 0.3, 0, 0.32)); P(S, I, M(0, 0.78, 0, 0.24)); P(S, I, M(0, 1.13, 0, 0.17));
		P(IG.oct, L, M(0, 1.38, 0, 0.13, 0.22, 0.13)); P(IG.oct, L, M(0, 1.28, 0, 0.21, 0.03, 0.21));
		P(IG.hexCone, IC.pink, M(0, 1.12, 0.22, 0.03, 0.14, 0.03, PI / 2, 0, 0));
		both(s => { P(S, E, M(s * 0.06, 1.18, 0.15, 0.022), 1); P(IG.hex, I, orient(s * 0.3, 0.85, 0, s, 0.5, 0, 0.02, 0.4, 0.02)); });
		for (const y of [0.72, 0.84, 0.96]) P(S, E, M(0, y, 0.235, 0.024), 1);
	} else if (k === 4) { // owl
		P(S, I, M(0, 0.5, 0, 0.3, 0.42, 0.27));
		P(S, MI, M(0, 0.68, 0.17, 0.2, 0.16, 0.08));
		P(IG.hexCone, L, M(0, 0.62, 0.26, 0.035, 0.1, 0.035, PI / 2 + 0.4, 0, 0));
		both(s => { P(S, E, M(s * 0.08, 0.7, 0.24, 0.045), 1); P(IG.hexCone, I, M(s * 0.14, 0.95, 0, 0.05, 0.18, 0.05, 0, 0, -s * 0.3)); P(S, L, M(s * 0.28, 0.45, -0.02, 0.07, 0.3, 0.18)); P(S, L, M(s * 0.09, 0.07, 0.12, 0.07, 0.04, 0.09)); });
	} else { // seal with a ball
		P(S, I, M(0, 0.3, 0, 0.28, 0.27, 0.55, -0.35, 0, 0));
		P(S, I, M(0, 0.66, 0.42, 0.18, 0.17, 0.2));
		P(S, MI, M(0, 0.62, 0.6, 0.06));
		P(S, I, M(0, 0.1, -0.52, 0.2, 0.03, 0.1));
		both(s => { P(S, E, M(s * 0.07, 0.72, 0.56, 0.025), 1); P(S, I, M(s * 0.27, 0.12, 0.22, 0.18, 0.03, 0.08, 0, s * 0.4, 0)); });
		P(IG.ico1, GC.pink, M(0, 0.95, 0.6, 0.12), 1);
	}
}

// ---------- the world around the palace ----------
const FLOOR = { r0: 40.5, r1: 43.5 };
function groundH(x, z) {
	const r = Math.hypot(x, z), a = Math.atan2(x, z);
	if (r < FLOOR.r1) return -0.45 + (r - FLOOR.r0) / (FLOOR.r1 - FLOOR.r0) * 0.85;
	let h = 0.4 + 0.7 * Math.sin(a * 5 + r * 0.05) * Math.min(1, (r - FLOOR.r1) / 25) + 0.4 * Math.sin(a * 13 + r * 0.11);
	if (r > 80) h += Math.pow(Math.min(1, (r - 80) / 160), 2) * 24;
	return h;
}
function snowTex() {
	const c = document.createElement('canvas');
	c.width = c.height = 128;
	const x = c.getContext('2d');
	x.fillStyle = '#eef3fb'; x.fillRect(0, 0, 128, 128);
	for (let i = 0; i < 900; i++) {
		const v = 220 + (Math.random() * 35) | 0;
		x.fillStyle = `rgb(${v},${v + 3 > 255 ? 255 : v + 3},255)`;
		x.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
	}
	const t = new T.CanvasTexture(c);
	t.wrapS = t.wrapT = T.RepeatWrapping;
	t.colorSpace = T.SRGBColorSpace;
	t.anisotropy = 4;
	return t;
}
function buildGround() {
	const NA = 160, NR = 56, pos = [], uv = [], idx = [];
	for (let i = 0; i <= NR; i++) {
		const r = FLOOR.r0 + Math.pow(i / NR, 2.2) * 620;
		for (let j = 0; j <= NA; j++) {
			const a = j / NA * TAU, x = Math.sin(a) * r, z = Math.cos(a) * r;
			pos.push(x, groundH(x, z), z); uv.push(x / 5, z / 5);
		}
	}
	for (let i = 0; i < NR; i++) for (let j = 0; j < NA; j++) {
		const a = i * (NA + 1) + j, b = a + NA + 1;
		idx.push(a, b, a + 1, a + 1, b, b + 1);
	}
	const g = new T.BufferGeometry();
	g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
	g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
	g.setIndex(idx);
	g.computeVertexNormals();
	scene.add(new T.Mesh(g, new T.MeshLambertMaterial({ color: 0xffffff, map: snowTex() })));
	// the frozen lake: dark clear ice, the mirror image of the palace shows through it
	const lake = new T.Mesh(new T.CircleGeometry(FLOOR.r1 + 0.5, 128).rotateX(-PI / 2), new T.ShaderMaterial({
		uniforms: { uTime: U.time, uGlow: U.glow, uFogC: U.fogC, uFogD: U.fogD },
		transparent: true,
		vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
		fragmentShader: `uniform float uTime; uniform float uGlow; uniform float uFogD; uniform vec3 uFogC; varying vec3 vW;
			void main(){
				vec3 V = normalize(cameraPosition - vW);
				float fr = pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
				vec2 q = vW.xz;
				float n = sin(q.x * 0.7 + sin(q.y * 0.5) * 2.0) * sin(q.y * 0.6 + sin(q.x * 0.4) * 2.0);
				float cr = smoothstep(0.992, 1.0, abs(sin(q.x * 0.9 + q.y * 0.35 + n * 2.0))) * 0.5 + 0.4 * smoothstep(0.995, 1.0, abs(sin(q.y * 1.3 - q.x * 0.5 + n * 1.5)));
				vec3 ice = vec3(0.09, 0.15, 0.34) + vec3(0.04, 0.07, 0.12) * n + cr * vec3(0.18, 0.26, 0.38);
				float a = mix(0.8, 0.28, fr);
				float r = length(q);
				ice += vec3(0.05, 0.12, 0.25) * uGlow * smoothstep(30.0, 8.0, r);
				float sn = smoothstep(37.5, 42.5, r + n * 1.8);
				ice = mix(ice, vec3(0.78, 0.82, 0.96), sn); a = mix(a, 1.0, sn);
				float h = fract(sin(dot(floor(q * 7.0), vec2(12.9898, 78.233))) * 43758.5453);
				ice += smoothstep(0.993, 1.0, h) * (0.5 + 0.5 * sin(uTime * 5.0 + h * 50.0)) * vec3(0.9, 0.95, 1.0);
				float d = length(cameraPosition - vW);
				ice = mix(ice, uFogC, 1.0 - exp(-uFogD * uFogD * d * d));
				gl_FragColor = vec4(ice, a);
			}`,
	}));
	lake.renderOrder = -1;
	scene.add(lake);
}
function buildSky() {
	const MOON = new T.Vector3(-0.28, 0.3, -0.91).normalize();
	const sky = new T.Mesh(new T.SphereGeometry(480, 32, 20), new T.ShaderMaterial({
		side: T.BackSide, depthWrite: false, uniforms: { uMoon: { value: MOON } },
		vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
		fragmentShader: `uniform vec3 uMoon; varying vec3 vP; void main(){
			vec3 d = normalize(vP); float ay = abs(d.y);
			vec3 c = mix(vec3(0.33, 0.27, 0.56), vec3(0.11, 0.13, 0.36), smoothstep(0.0, 0.3, ay));
			c = mix(c, vec3(0.02, 0.035, 0.12), smoothstep(0.3, 0.95, ay));
			c += vec3(0.3, 0.1, 0.22) * (1.0 - smoothstep(0.0, 0.16, ay)) * (0.55 + 0.45 * d.z);
			float m = max(dot(vec3(d.x, ay, d.z), uMoon), 0.0);
			c += vec3(0.22, 0.25, 0.38) * pow(m, 40.0) + vec3(0.07, 0.08, 0.13) * pow(m, 5.0);
			if (d.y < 0.0) c *= 0.6;
			gl_FragColor = vec4(c, 1.0); }`,
	}));
	sky.renderOrder = -10;
	scene.add(sky);
	const s = [];
	for (let i = 0; i < 1600; i++) {
		const a = rnd(0, TAU), y = rnd(0.06, 1), r = Math.sqrt(1 - y * y);
		s.push([Math.cos(a) * r * 440, y * 440, Math.sin(a) * r * 440, rnd(0.9, 2.8), pick([0xffffff, 0xdfe8ff, 0xfff3d8, 0xd8e0ff]), rnd(0.35, 1)]);
	}
	staticPoints(s, true);
	staticPoints(s.map(p => [p[0], p[1], p[2], p[3], p[4], p[5] * 0.4]), true, true);
	for (const f of [1, -1]) {
		const moon = new T.Mesh(new T.CircleGeometry(12, 32), new T.MeshBasicMaterial({ color: f > 0 ? 0xfff6dc : 0x8a8aa8, fog: false }));
		moon.position.copy(MOON).multiplyScalar(430); moon.position.y *= f;
		moon.lookAt(0, 0, 0);
		if (f < 0) moon.renderOrder = -3;
		scene.add(moon);
	}
	staticPoints([[MOON.x * 425, MOON.y * 425, MOON.z * 425, 120, 0x8090c8, 0.3]], true);
	// northern lights: curtains that move, and their mirror image in the lake
	const aur = new T.ShaderMaterial({
		uniforms: { t: U.time, uA: U.aur }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false,
		vertexShader: `uniform float t; varying vec2 vU;
			void main(){ vU = uv; vec3 p = position;
				p.z += 35.0 * sin(p.x * 0.012 + t * 0.07) + 12.0 * sin(p.x * 0.031 - t * 0.11);
				p.y += 8.0 * sin(p.x * 0.02 + t * 0.15) * uv.y;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
		fragmentShader: `uniform float t; uniform float uA; varying vec2 vU;
			void main(){
				float a = smoothstep(0.0, 0.22, vU.y) * pow(1.0 - vU.y, 1.4);
				a *= 0.55 + 0.45 * sin(vU.x * 40.0 + t * 0.6 + sin(vU.x * 13.0 - t * 0.3) * 3.0);
				a *= smoothstep(0.0, 0.15, vU.x) * smoothstep(1.0, 0.85, vU.x);
				vec3 c = mix(vec3(0.15, 0.95, 0.6), vec3(0.6, 0.35, 0.98), smoothstep(0.3, 1.0, vU.y));
				gl_FragColor = vec4(c, a * uA); }`,
	});
	for (const [x, z, ry, y] of [[-30, -280, 0.1, 85], [-190, -190, 0.8, 105], [170, -230, -0.6, 95]]) {
		for (const f of [1, -1]) {
			const a = new T.Mesh(new T.PlaneGeometry(440, 75, 120, 1), aur);
			a.position.set(x, y * f, z); a.rotation.y = ry; a.scale.y = f;
			if (f < 0) a.renderOrder = -3;
			scene.add(a);
		}
	}
}
function mountains() {
	const pos = [], col = [], c = new T.Color();
	const ROCK = [0x55638c, 0x4a587e, 0x606e98], SNOW = [0xeef4ff, 0xdfe8fb, 0xf6f8ff];
	for (let i = 0; i < 30; i++) {
		const a = i / 30 * TAU + srnd(-0.08, 0.08), r = srnd(230, 330), h = srnd(60, 150), w = srnd(55, 105);
		const x0 = Math.sin(a) * r, z0 = Math.cos(a) * r;
		const g = new T.ConeGeometry(1, 1, 7, 5).toNonIndexed(), p = g.attributes.position;
		for (let k = 0; k < p.count; k++) {
			const x = p.getX(k), y = p.getY(k) + 0.5, z = p.getZ(k), an = Math.atan2(x, z);
			const f = 1 + 0.22 * Math.sin(an * 3 + i) + 0.12 * Math.sin(an * 7 + y * 9 + i * 2);
			p.setXYZ(k, x0 + x * f * w, (y + (y > 0.02 && y < 0.98 ? 0.05 * Math.sin(an * 5 + i) : 0)) * h - 4, z0 + z * f * w);
		}
		for (let k = 0; k < p.count; k += 3) {
			const cy = (p.getY(k) + p.getY(k + 1) + p.getY(k + 2)) / 3 + 4, cx = (p.getX(k) + p.getX(k + 1) + p.getX(k + 2)) / 3;
			c.set(cy / h > 0.5 + 0.12 * Math.sin(cx * 0.2 + i) ? spick(SNOW) : spick(ROCK));
			for (let j = 0; j < 3; j++) { pos.push(p.getX(k + j), p.getY(k + j), p.getZ(k + j)); col.push(c.r, c.g, c.b); }
		}
	}
	const g = new T.BufferGeometry();
	g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
	g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
	g.computeVertexNormals();
	const m = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
	const a = new T.Mesh(g, m), b = new T.Mesh(g, m);
	b.scale.y = -1;
	scene.add(a, b);
}
function pineParts() {
	const C = new T.ConeGeometry(0.5, 1, 7, 1, true), S = new T.CylinderGeometry(0.5, 0.5, 1, 5, 1, true);
	return [
		part(S, 0x4a3220, M(0, 0.3, 0, 0.3, 0.6, 0.3)),
		part(C, 0x1b4630, M(0, 1.3, 0, 2.4, 1.8, 2.4)),
		part(C, 0x205036, M(0, 2.2, 0, 1.9, 1.6, 1.9)),
		part(C, 0x255a3c, M(0, 3.0, 0, 1.3, 1.4, 1.3)),
		part(C, 0xf4f8ff, M(0, 1.91, 0, 0.84, 0.62, 0.84)),
		part(C, 0xf4f8ff, M(0, 2.76, 0, 0.62, 0.52, 0.62)),
		part(C, 0xf4f8ff, M(0, 3.46, 0, 0.47, 0.52, 0.47)),
	];
}
function forest() {
	const geo = merge(pineParts());
	const N = 340, PM = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), im = new T.InstancedMesh(geo, PM, N), mi = new T.InstancedMesh(geo, PM, N);
	const list = [];
	for (let tries = 0; list.length < N && tries < 4000; tries++) {
		const a = srnd(0, TAU), r = 46 + Math.pow(srnd(0, 1), 0.9) * 110;
		const x = Math.sin(a) * r, z = Math.cos(a) * r, s = srnd(0.9, 2.3);
		if (Math.abs(x) < 6 && z > 0 && r < 56) continue;
		list.push([r, M(x, groundH(x, z) - 0.2, z, s, s * srnd(0.9, 1.3), s, 0, srnd(0, TAU), 0)]);
	}
	// near trees first: only they show in the lake
	list.sort((p, q) => p[0] - q[0]);
	list.forEach(([r, m], k) => { im.setMatrixAt(k, m); mi.setMatrixAt(k, m); });
	im.count = list.length;
	mi.count = list.filter(p => p[0] < 85).length;
	im.frustumCulled = mi.frustumCulled = false;
	mi.scale.y = -1;
	scene.add(im, mi);
}

// penguins that waddle and slide on the lake (they are from Snow Village)
const penguins = [];
function penguinMesh() {
	const g = new T.Group();
	g.rotation.order = 'YXZ';
	const K = 0x1c1e26, W = 0xf6f6f6, O = 0xff9a1f;
	g.add(mesh([
		part(G.sph, K, M(0, 0.38, 0, 0.5, 0.72, 0.46)),
		part(G.sph, W, M(0, 0.36, 0.13, 0.38, 0.56, 0.24)),
		part(G.sph, K, M(0, 0.8, 0, 0.34)),
		part(G.sph, W, M(0, 0.8, 0.1, 0.24, 0.2, 0.16)),
		part(G.sphLo, 0x000000, M(-0.06, 0.85, 0.15, 0.05)), part(G.sphLo, 0x000000, M(0.06, 0.85, 0.15, 0.05)),
		part(G.sphLo, 0xffffff, M(-0.055, 0.865, 0.17, 0.018)), part(G.sphLo, 0xffffff, M(0.065, 0.865, 0.17, 0.018)),
		part(G.cone, O, M(0, 0.78, 0.21, 0.07, 0.12, 0.07, PI / 2, 0, 0)),
		part(G.sphLo, O, M(-0.1, 0.03, 0.08, 0.14, 0.05, 0.2)), part(G.sphLo, O, M(0.1, 0.03, 0.08, 0.14, 0.05, 0.2)),
		part(G.sph, spick([0x7fc8ff, 0xb8a0ff, 0x5fd8c0]), M(0, 0.98, -0.02, 0.24, 0.16, 0.24)),
		part(G.sphLo, 0xffffff, M(0, 1.06, -0.02, 0.09)),
	]));
	const fl = [-1, 1].map(s => {
		const f = new T.Group();
		f.position.set(s * 0.24, 0.55, 0);
		f.add(mesh([part(G.sphLo, K, M(s * 0.03, -0.16, 0, 0.06, 0.34, 0.14))]));
		g.add(f);
		return f;
	});
	return { g, fl };
}
function penguin(cx, cz, R) {
	const { g, fl } = penguinMesh();
	g.scale.setScalar(0.85);
	const S = { mode: 'idle', timer: rnd(0, 2), tx: cx, tz: cz, yaw: rnd(0, TAU), tilt: 0, v: 0, y: 0, vy: 0, ph: rnd(0, 6) };
	g.position.set(cx + rnd(-1, 1), 0, cz + rnd(-1, 1));
	const newT = () => { const a = rnd(0, TAU), r = rnd(0, R); S.tx = cx + Math.sin(a) * r; S.tz = cz + Math.cos(a) * r; };
	penguins.push({ jump: () => { if (S.y <= 0) { S.vy = rnd(2.6, 3.4); S.y = 0.001; S.mode = 'idle'; S.timer = 1; sfx('squeak', g.position); } } });
	scene.add(g);
	ents.push((dt, t) => {
		const P = g.position, dx = S.tx - P.x, dz = S.tz - P.z, d = Math.hypot(dx, dz);
		const dp = Math.hypot(head.x - P.x, head.z - P.z);
		let flap = 0.15 + Math.sin(t * 2 + S.ph) * 0.05, roll = 0;
		if (S.mode === 'walk') {
			S.yaw = angTo(S.yaw, Math.atan2(dx, dz), Math.min(1, dt * 4));
			S.tilt = angTo(S.tilt, 0, dt * 4);
			P.x += Math.sin(S.yaw) * 0.45 * dt; P.z += Math.cos(S.yaw) * 0.45 * dt;
			roll = Math.sin(t * 9 + S.ph) * 0.15;
			flap = 0.3 + Math.sin(t * 9 + S.ph) * 0.15;
			if (d < 0.25) { S.mode = 'idle'; S.timer = rnd(1, 3); }
		} else if (S.mode === 'slide') {
			S.tilt = angTo(S.tilt, 1.35, Math.min(1, dt * 6));
			P.x += Math.sin(S.yaw) * S.v * dt; P.z += Math.cos(S.yaw) * S.v * dt;
			S.v -= 0.8 * dt;
			flap = 1.2;
			if (Math.hypot(P.x - cx, P.z - cz) > R + 0.6) S.v = 0;
			if (S.v <= 0) { S.mode = 'up'; S.timer = 0.7; }
		} else if (S.mode === 'up') {
			S.tilt = angTo(S.tilt, 0, Math.min(1, dt * 4));
			S.timer -= dt;
			if (S.timer <= 0) { S.mode = 'idle'; S.timer = rnd(1, 2); }
		} else {
			S.tilt = angTo(S.tilt, 0, dt * 4);
			if (dp < 3) { S.yaw = angTo(S.yaw, Math.atan2(head.x - P.x, head.z - P.z), Math.min(1, dt * 3)); flap = 0.6 + Math.sin(t * 14) * 0.5; }
			S.timer -= dt;
			if (S.timer <= 0 && S.y <= 0) {
				newT();
				if (Math.random() < 0.5) { S.mode = 'slide'; S.v = rnd(2.2, 3.2); S.yaw = Math.atan2(S.tx - P.x, S.tz - P.z); }
				else S.mode = 'walk';
			}
		}
		if (S.y > 0 || S.vy > 0) {
			S.vy -= 9 * dt; S.y += S.vy * dt; flap = 1.3 + Math.sin(t * 30) * 0.4;
			if (S.y <= 0) { S.y = 0; S.vy = 0; }
		}
		P.y = S.y + 0.2 * Math.sin(S.tilt);
		g.rotation.set(S.tilt, S.yaw, roll);
		fl[0].rotation.z = -flap; fl[1].rotation.z = flap;
	});
}

// the magic seed: it floats in the middle until the first part grows, a beam of light shows where it is
const SEED = { a: 1, g: null, beam: null };
function seedSetup() {
	const g = new T.Group();
	g.position.set(0, 1.6, 0);
	g.add(mesh([part(IG.gem, 0xdff6ff, M(0, 0, 0, 0.22, 0.42, 0.22))], true));
	scene.add(g);
	const bm = new T.ShaderMaterial({
		uniforms: { uA: { value: 1 }, uTime: U.time }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
		vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
		fragmentShader: 'uniform float uA; uniform float uTime; varying vec2 vU; void main(){ float a = pow(1.0 - vU.y, 2.0) * (0.75 + 0.25 * sin(vU.y * 30.0 - uTime * 3.0)); gl_FragColor = vec4(vec3(0.45, 0.8, 1.0), a * 0.28 * uA); }',
	});
	const beam = new T.Mesh(new T.CylinderGeometry(0.35, 0.7, 60, 20, 1, true), bm);
	beam.position.y = 30;
	scene.add(beam);
	SEED.g = g; SEED.beam = beam;
	ents.push((dt, t) => {
		const want = launched === 0 ? 1 : 0;
		SEED.a += (want - SEED.a) * Math.min(1, dt * (want ? 2 : 1.2));
		bm.uniforms.uA.value = SEED.a;
		g.visible = beam.visible = SEED.a > 0.01;
		if (!g.visible) return;
		g.position.y = 1.6 + Math.sin(t * 1.3) * 0.15;
		g.rotation.y = t * 0.8;
		g.scale.setScalar(SEED.a * (1 + 0.08 * Math.sin(t * 3)));
		emit(SPARK, 0, g.position.y, 0, 0, 0, 0, 0.12, 1.4 * SEED.a, 1.2 * SEED.a, [0.5, 0.8, 1], 0.5, 0, 0);
		if (Math.random() < 0.5) { const a = rnd(0, TAU); emit(SPARK, Math.sin(a) * 0.3, g.position.y, Math.cos(a) * 0.3, Math.sin(a) * 0.4, rnd(0.2, 0.8), Math.cos(a) * 0.4, 1.2, 0.08, 0.01, pick(SPC), SEED.a, -0.2, 0.5); }
	});
}

// snow sprites: little lights that fly around the palace. More come when the palace grows
function sprites() {
	const S = [];
	for (let i = 0; i < 18; i++) S.push({ r: rnd(6, 24), y: rnd(2, 22), sp: rnd(0.12, 0.35) * (i % 2 ? 1 : -1), ph: rnd(0, TAU), b: rnd(0.5, 2), c: pick(SPC) });
	ents.push((dt, t) => {
		const n = 3 + Math.floor(progress() * 15);
		for (let i = 0; i < n; i++) {
			const s = S[i], a = s.ph + t * s.sp, x = Math.sin(a) * s.r, z = Math.cos(a) * s.r, y = s.y + Math.sin(t * s.b + s.ph) * 1.2;
			emit(SPARK, x, y, z, 0, 0, 0, 0.1, 0.45, 0.4, s.c, 0.8, 0, 0);
			emit(SPARK, x, y, z, rnd(-0.1, 0.1), rnd(-0.1, 0.1), rnd(-0.1, 0.1), rnd(0.6, 1.1), 0.12, 0.01, s.c, 0.7, 0.05, 0);
		}
	});
}

let SNOWGEO = null;
function snowfall() {
	const N = 1600, B = 14;
	const pos = new Float32Array(N * 3), col = new Float32Array(N * 3).fill(1), size = new Float32Array(N), alpha = new Float32Array(N), a0 = new Float32Array(N);
	const sp = new Float32Array(N), ph = new Float32Array(N);
	for (let i = 0; i < N; i++) {
		pos[i * 3] = rnd(-B, B); pos[i * 3 + 1] = rnd(0, B); pos[i * 3 + 2] = rnd(-B, B);
		size[i] = rnd(0.025, 0.05); a0[i] = rnd(0.55, 0.9); sp[i] = rnd(0.4, 0.9); ph[i] = rnd(0, TAU);
	}
	const geo = new T.BufferGeometry();
	geo.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
	geo.setAttribute('pcolor', new T.BufferAttribute(col, 3));
	geo.setAttribute('psize', new T.BufferAttribute(size, 1));
	geo.setAttribute('palpha', new T.BufferAttribute(alpha, 1).setUsage(T.DynamicDrawUsage));
	const p = new T.Points(geo, pmat(false));
	p.frustumCulled = false;
	scene.add(p);
	SNOWGEO = geo;
	ents.push((dt, t) => {
		const roof = BUDS.length > 20 && domeBud && domeBud.done;
		for (let i = 0; i < N; i++) {
			let x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
			y -= sp[i] * dt;
			x += Math.sin(t * 0.7 + ph[i]) * 0.25 * dt + 0.1 * dt;
			z += Math.cos(t * 0.5 + ph[i]) * 0.2 * dt;
			if (y < head.y - 3) y += B + 3; else if (y > head.y + B) y -= B + 3;
			if (x - head.x > B) x -= 2 * B; else if (x - head.x < -B) x += 2 * B;
			if (z - head.z > B) z -= 2 * B; else if (z - head.z < -B) z += 2 * B;
			pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
			alpha[i] = roof && y < 18 && x * x + z * z < 70 ? 0 : a0[i];
		}
		geo.attributes.position.needsUpdate = true;
		geo.attributes.palpha.needsUpdate = true;
	});
}
let domeBud = null;

// ---------- growing: wave energy sends magic wisps, and a wisp makes a part grow ----------
let launched = 0, gen = 0, energy = 0, waveSum = 0, launchCool = 0, celebrated = 0;
const waveFrom = new T.Vector3(0, 1.1, 39);
const LATER = [];
function later(d, fn) { LATER.push({ t: worldT + d, fn }); }
function laterStep(t) {
	for (let i = LATER.length - 1; i >= 0; i--) if (LATER[i].t <= t) { const f = LATER[i].fn; LATER.splice(i, 1); f(); }
}
const wisps = [];
function wisp(from, to, cb) {
	const d = from.distanceTo(to), c = from.clone().lerp(to, 0.5);
	c.y += 1.5 + d * 0.22; c.x += rnd(-1, 1) * d * 0.12; c.z += rnd(-1, 1) * d * 0.12;
	wisps.push({ a: from.clone(), c, b: to.clone(), t: 0, dur: 0.6 + d * 0.035, cb, col: pick(SPC) });
}
const _wp = new T.Vector3();
function wispStep(dt) {
	for (let i = wisps.length - 1; i >= 0; i--) {
		const w = wisps[i];
		w.t += dt / w.dur;
		const u = Math.min(1, w.t), e = u * u * (1.6 - 0.6 * u), k = 1 - e;
		_wp.set(k * k * w.a.x + 2 * k * e * w.c.x + e * e * w.b.x, k * k * w.a.y + 2 * k * e * w.c.y + e * e * w.b.y, k * k * w.a.z + 2 * k * e * w.c.z + e * e * w.b.z);
		const s = 0.12 + 0.35 * Math.min(1, u * 2);
		emit(SPARK, _wp.x, _wp.y, _wp.z, 0, 0, 0, 0.09, s, s * 0.8, [1, 1, 1], 1, 0, 0);
		for (let j = 0; j < 2; j++) emit(SPARK, _wp.x, _wp.y, _wp.z, rnd(-0.3, 0.3), rnd(-0.3, 0.3), rnd(-0.3, 0.3), rnd(0.5, 0.9), s * 0.35, 0.01, w.col, 0.9, 0.2, 0.5);
		if (w.t >= 1) { wisps.splice(i, 1); w.cb(); }
	}
}
const doneN = () => BUDS.reduce((n, b) => n + (b.done ? 1 : 0), 0);
let doneCount = 0;
const progress = () => doneCount / BUDS.length;
const solidsOn = [], segsOn = [];
function budDone(b) {
	if (b.done) return;
	b.done = true;
	doneCount++;
	for (const s of b.solids) solidsOn.push(s);
	for (const s of b.segs) segsOn.push(s);
	U.glow.value = progress();
	if (b.final) celebrate(b.final);
}
function bornTarget(b, t, at) {
	for (const pc of t.pieces) setBirth(pc, at);
	burst(t.p, 30, 2.6);
	sfx('grow', t.p, chordNote(b.i, b.stage === 'in' ? 1 : 0));
	b.left--;
	if (b.left <= 0) budDone(b);
}
function launchNext(from) {
	if (launched >= BUDS.length) { bloom(from); return; }
	const b = BUDS[launched++];
	b.left = b.targets.length;
	for (const t of b.targets) wisp(from, t.p, () => bornTarget(b, t, worldT));
	sfx('whoosh', from);
}
// all the parts that are left grow now, one after the other
function growAll(to) {
	to = to === undefined ? BUDS.length : to;
	let d = 0.05;
	for (; launched < to; launched++) {
		const b = BUDS[launched];
		b.left = 0;
		for (const t of b.targets) {
			for (const pc of t.pieces) setBirth(pc, worldT + d);
			const p = t.p;
			later(d, () => burst(p, 14, 2));
		}
		later(d, () => { budDone(b); if (b.i % 3 === 0) sfx('grow', b.targets[0].p, chordNote(b.i, 0)); });
		d += 0.09;
	}
}
function resetWorld() {
	launched = 0; energy = 0; doneCount = 0; celebrated = 0;
	wisps.length = 0; LATER.length = 0; rockets.length = 0;
	solidsOn.length = 0; segsOn.length = 0;
	for (const b of BUDS) { b.done = false; b.left = 0; }
	for (const pc of pieces) if (pc.birth > -50) setBirth(pc, UNBORN);
	for (const f of FL) f.t0 = -1;
	U.glow.value = 0; U.pulse.value = 0;
	SEED.a = 1;
	mode = 'walk';
}
function startAgain() { fadeDo(() => { gen++; resetWorld(); placeAt(START[0], START[1], 0); }); }

// ---------- celebrations: fireworks, a glow wave in the ice, the penguins jump ----------
const rockets = [];
let rocketsOut = [];
const FWC = [[0.55, 0.85, 1], [1, 0.75, 0.92], [0.75, 1, 0.9], [1, 0.92, 0.6], [0.78, 0.7, 1]];
function rocket(x, z, ci, delay, send) {
	rockets.push({ x, y: 1, z, vy: rnd(20, 26), t: -delay, top: rnd(30, 44), c: FWC[ci % FWC.length] });
	if (send && window.Copilot && Copilot.role === 'pilot' && Copilot.copilots) rocketsOut.push(Math.round(x * 10) / 10, Math.round(z * 10) / 10, ci, Math.round(delay * 100) / 100);
}
function fireworks(n, send) {
	for (let i = 0; i < n; i++) {
		const a = rnd(-2.2, 2.2) + PI, r = rnd(22, 36);
		rocket(Math.sin(a) * r, Math.cos(a) * r, (Math.random() * 5) | 0, i * rnd(0.35, 0.6), send);
	}
}
function rocketStep(dt) {
	for (let i = rockets.length - 1; i >= 0; i--) {
		const r = rockets[i];
		r.t += dt;
		if (r.t < 0) continue;
		r.y += r.vy * dt;
		emit(SPARK, r.x, r.y, r.z, rnd(-0.3, 0.3), -1, rnd(-0.3, 0.3), 0.8, 0.35, 0.05, [1, 0.9, 0.75], 0.8, 0.5, 0.5);
		if (r.y >= r.top) {
			rockets.splice(i, 1);
			for (let k = 0; k < 130; k++) {
				const u = rnd(-1, 1), a = rnd(0, TAU), q = Math.sqrt(1 - u * u), v = rnd(6, 9);
				emit(SPARK, r.x, r.y, r.z, Math.cos(a) * q * v, u * v, Math.sin(a) * q * v, rnd(1.6, 2.6), rnd(0.5, 0.9), 0.08, k % 4 ? r.c : [1, 1, 1], 1, 2.2, 1.1);
			}
			_wp.set(r.x, r.y, r.z);
			sfx('boom', _wp);
		}
	}
}
function celebrate(n) {
	if (celebrated >= n) return;
	celebrated = n;
	U.pulse.value = 1.4;
	pulseFlare = 1;
	sfx('fanfare', n === 1);
	if (n === 1) {
		_wp.set(0, 35.4, 0);
		burst(_wp, 260, 9, [[1, 0.92, 0.6], [1, 1, 1], [0.7, 0.9, 1]]);
		fireworks(12);
		later(5.5, goIn);
	} else {
		for (let i = 0; i < 40; i++) later(i * 0.1, () => { for (let k = 0; k < 10; k++) { const a = rnd(0, TAU), r = rnd(0, 6); emit(SPARK, Math.sin(a) * r, rnd(9, 14), Math.cos(a) * r, 0, rnd(-1, 0), 0, rnd(2, 3.2), rnd(0.1, 0.2), 0.03, pick(SPC), 1, 0.8, 0.3); } });
		fireworks(8);
	}
	for (const p of penguins) later(rnd(0.2, 1.2), p.jump);
}
let pulseFlare = 0;

// ---------- free play: when the palace is complete, waving makes ice flowers grow ----------
const FL = [];
let flowerI = 0, flowersOut = [];
function flowers() {
	const COLS = [[IC.pink, GC.warm], [IC.lil, GC.mint], [IC.mint, GC.pink]];
	COLS.forEach(([pc, cc], k) => {
		const B = newB(), saveB = CB, saveP = CP;
		CB = B;
		staticPiece();
		crystal(0, 0, 0, 0, 1, 0, 0.36, 0.022, IC.mint);
		for (const s of [-1, 1]) crystal(0, 0, 0, s * 0.8, 1, 0.2, 0.18, 0.03, IC.mint);
		for (let i = 0; i < 6; i++) {
			const a = i / 6 * TAU;
			add(IG.gem, M(Math.sin(a) * 0.09, 0.37, Math.cos(a) * 0.09, 1, 1, 1, 0, a, 0).multiply(M(0, 0, 0, 0.045, 0.018, 0.12, -0.45, 0, 0)), pc);
		}
		add(IG.ico1, M(0, 0.39, 0, 0.04), cc, 1);
		CB = saveB; CP = saveP;
		const im = new T.InstancedMesh(bake(B), ICE, 12);
		im.frustumCulled = false;
		scene.add(im);
		for (let i = 0; i < 12; i++) { im.setMatrixAt(i, M(0, -50, 0, 0.001)); FL.push({ im, i, x: 0, z: 0, ry: 0, s: 1, t0: -1 }); }
	});
	// mix the three kinds
	FL.sort(() => Math.random() - 0.5);
	ents.push((dt, t) => {
		for (const f of FL) {
			if (f.t0 < 0) continue;
			const age = t - f.t0;
			if (age > 1.2) continue;
			const s = backOut(age / 0.9) * f.s;
			f.im.setMatrixAt(f.i, M(f.x, 0, f.z, Math.max(0.001, s), Math.max(0.001, s), Math.max(0.001, s), 0, f.ry + age * 0.3, 0));
			f.im.instanceMatrix.needsUpdate = true;
		}
	});
}
function flowerAt(x, z, k) {
	const f = FL[k % FL.length];
	if (f.t0 >= 0) f.im.setMatrixAt(f.i, M(0, -50, 0, 0.001));
	f.x = x; f.z = z; f.ry = rnd(0, TAU); f.s = rnd(1.0, 1.8); f.t0 = worldT;
	f.im.instanceMatrix.needsUpdate = true;
	_wp.set(x, 0.45, z);
	burst(_wp, 16, 1.4);
	sfx('bloom', _wp, chordNote(k, 1));
}
const _bf = new T.Vector3();
function bloom(from) {
	camera.getWorldDirection(_bf); _bf.y = 0;
	if (_bf.lengthSq() < 1e-4) _bf.set(0, 0, -1);
	_bf.normalize();
	const d = rnd(1.0, 2.6), s = rnd(-1.4, 1.4);
	let x = head.x + _bf.x * d - _bf.z * s, z = head.z + _bf.z * d + _bf.x * s;
	const r = Math.hypot(x, z);
	if (r > LAKE - 0.5) { x *= (LAKE - 0.5) / r; z *= (LAKE - 0.5) / r; }
	const k = flowerI++;
	_wp.set(x, 0.4, z);
	wisp(from, _wp, () => flowerAt(x, z, k));
	if (window.Copilot && Copilot.role === 'pilot' && Copilot.copilots && flowersOut.length < 60) flowersOut.push(Math.round(x * 100) / 100, Math.round(z * 100) / 100, k);
	pulseFlare = Math.max(pulseFlare, 0.4);
}

// ---------- the kid: wands (controllers) or glowing hands, waving, walking ----------
const ctrls = [], hands = [], wavers = [];
function wandModel() {
	const g = new T.Group();
	g.add(mesh([
		part(G.cyl, 0x5a7fc8, M(0, 0, 0.03, 0.03, 0.13, 0.03, PI / 2, 0, 0)),
		part(G.cyl, 0xe4ecf8, M(0, 0, -0.09, 0.014, 0.2, 0.014, PI / 2, 0, 0)),
		part(G.sphLo, 0xbfd8ff, M(0, 0, 0.1, 0.04)),
		part(G.torus, 0xffe7a8, M(0, 0, -0.035, 0.05, 0.05, 0.05)),
	]));
	const tip = new T.Group();
	tip.position.set(0, 0, -0.22);
	g.add(tip);
	const star = mesh([part(G.star, 0xfff0b0, M(0, 0, 0, 0.11))], true);
	tip.add(star);
	tip.add(new T.Mesh(new T.SphereGeometry(0.06, 12, 8), new T.MeshBasicMaterial({ color: 0x7fc8ff, transparent: true, opacity: 0.22, blending: T.AdditiveBlending, depthWrite: false })));
	return { g, tip, star };
}
function glowBall(r, hex, op) {
	return new T.Mesh(new T.SphereGeometry(r, 12, 8), op ? new T.MeshBasicMaterial({ color: hex, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false }) : new T.MeshBasicMaterial({ color: hex }));
}
function addWaver(obj, ok) { wavers.push({ obj, ok, prev: new T.Vector3(), w: new T.Vector3(), sp: 0, init: false, idle: 0 }); }
const HJ = ['thumb-tip', 'index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip'];
function setupControllers() {
	for (let i = 0; i < 2; i++) {
		const c = renderer.xr.getController(i);
		c.userData = { src: null, wand: null, prevB: [] };
		const w = wandModel();
		w.g.visible = false;
		c.add(w.g);
		c.userData.wand = w;
		c.addEventListener('connected', (e) => { c.userData.src = e.data; w.g.visible = !e.data.hand; });
		c.addEventListener('disconnected', () => { c.userData.src = null; w.g.visible = false; });
		c.addEventListener('selectstart', () => { const s = c.userData.src; if (!s) return; tapFrom(s.hand ? hands[i] && hands[i].palm : w.tip); });
		rig.add(c);
		ctrls.push(c);
		addWaver(w.tip, () => renderer.xr.isPresenting && w.g.visible);
	}
	for (let i = 0; i < 2; i++) {
		const h = renderer.xr.getHand(i);
		rig.add(h);
		const palm = new T.Group();
		palm.add(glowBall(0.024, 0xe4f6ff), glowBall(0.065, 0x7fc8ff, 0.25));
		palm.visible = false;
		rig.add(palm);
		const tips = HJ.map(() => { const m = glowBall(0.009, 0xbfe8ff); m.visible = false; rig.add(m); return m; });
		hands.push({ h, palm, tips });
		addWaver(palm, () => renderer.xr.isPresenting && palm.visible);
	}
}
function handsStep(t) {
	for (const H of hands) {
		const j = H.h.joints, pm = j && j['middle-finger-metacarpal'];
		const on = !!(renderer.xr.isPresenting && pm && pm.visible);
		H.palm.visible = on;
		if (on) { H.palm.position.copy(pm.position); H.palm.scale.setScalar(1 + 0.12 * Math.sin(t * 5)); }
		HJ.forEach((n, k) => { const jj = j && j[n], v = on && jj && jj.visible; H.tips[k].visible = !!v; if (v) H.tips[k].position.copy(jj.position); });
	}
	for (const c of ctrls) c.userData.wand.star.rotation.z = t * 2;
}
const _wv = new T.Vector3();
function waveStep(dt) {
	waveSum = 0;
	for (const W of wavers) {
		if (!W.ok()) { W.init = false; W.sp = 0; continue; }
		W.obj.getWorldPosition(W.w);
		_wv.copy(W.w);
		rig.worldToLocal(_wv);
		if (!W.init) { W.prev.copy(_wv); W.init = true; continue; }
		const sp = Math.min(4, _wv.distanceTo(W.prev) / Math.max(dt, 1e-3));
		W.prev.copy(_wv);
		W.sp += (sp - W.sp) * Math.min(1, dt * 12);
		const e = Math.max(0, W.sp - 0.45);
		energy += e * dt;
		waveSum += e;
		let n = W.sp * dt * 140 + (Math.random() < 0.15 ? 1 : 0);
		for (; n >= 1 || Math.random() < n; n--) {
			emit(SPARK, W.w.x + rnd(-0.03, 0.03), W.w.y + rnd(-0.03, 0.03), W.w.z + rnd(-0.03, 0.03), rnd(-0.2, 0.2), rnd(0, 0.35), rnd(-0.2, 0.2), rnd(0.5, 1.1), rnd(0.02, 0.05), 0.004, pick(SPC), 0.95, -0.15, 1.5);
		}
		if (e > 0.25) waveFrom.copy(W.w);
	}
	energy = Math.min(energy, COST[opt.grow] * 2.2);
}
function tapFrom(obj) {
	if (!obj) return;
	obj.getWorldPosition(_wp);
	waveFrom.copy(_wp);
	energy += COST[opt.grow] * 0.5;
	burst(_wp, 24, 1.2);
	sfx('tap', _wp);
}
function growStep(dt) {
	launchCool -= dt;
	if (energy >= COST[opt.grow] && launchCool <= 0 && !fadeDir) {
		energy -= COST[opt.grow];
		launchCool = 0.32;
		launchNext(waveFrom);
	}
}

// walking (same as Snow Village)
const prevH = new T.Vector3(START[0], 0, START[1]);
const _hp = new T.Vector3(), _hf = new T.Vector3(), _cf = new T.Vector3();
function turnAround(a) {
	camera.getWorldPosition(_hp);
	rig.rotation.y += a;
	rig.updateMatrixWorld(true);
	camera.getWorldPosition(_hf);
	rig.position.x += _hp.x - _hf.x; rig.position.z += _hp.z - _hf.z;
}
function moveRig(mx, my, dt) {
	const len = Math.hypot(mx, my);
	if (len < 0.01) return;
	if (len > 1) { mx /= len; my /= len; }
	camera.getWorldDirection(_hf);
	_hf.y = 0;
	if (_hf.lengthSq() < 1e-6) return;
	_hf.normalize();
	const fx = _hf.x, fz = _hf.z, rx = -fz, rz = fx, sp = WALKS[opt.walk];
	rig.position.x += (rx * mx - fx * my) * sp * dt;
	rig.position.z += (rz * mx - fz * my) * sp * dt;
}
function resolve() {
	rig.updateMatrixWorld(true);
	camera.getWorldPosition(head);
	if (mode !== 'walk') return;
	let x = head.x, z = head.z;
	for (let k = 0; k < 2; k++) {
		for (const s of solidsOn) {
			const dx = x - s[0], dz = z - s[1], d = Math.hypot(dx, dz);
			if (d < s[2] && d > 1e-4) { x = s[0] + dx / d * s[2]; z = s[1] + dz / d * s[2]; }
		}
		for (const g of segsOn) {
			const ex = g[2] - g[0], ez = g[3] - g[1], u = clamp(((x - g[0]) * ex + (z - g[1]) * ez) / (ex * ex + ez * ez), 0, 1);
			const px = g[0] + ex * u, pz = g[1] + ez * u, dx = x - px, dz = z - pz, d = Math.hypot(dx, dz);
			if (d < g[4] && d > 1e-4) { x = px + dx / d * g[4]; z = pz + dz / d * g[4]; }
		}
	}
	const r = Math.hypot(x, z);
	if (r > LAKE) { x *= LAKE / r; z *= LAKE / r; }
	rig.position.x += x - head.x; rig.position.z += z - head.z;
	rig.position.y = 0;
	rig.updateMatrixWorld(true);
	camera.getWorldPosition(head);
	prevH.set(x, 0, z);
}
function camYaw() {
	camera.getWorldDirection(_cf);
	return Math.atan2(-_cf.x, -_cf.z);
}
// put the head of the kid at x, z and turn the view to yaw (0 = to the palace from the start)
function placeAt(x, z, yaw) {
	rig.rotation.y += yaw - camYaw();
	rig.updateMatrixWorld(true);
	camera.getWorldPosition(_hp);
	rig.position.x += x - _hp.x; rig.position.z += z - _hp.z;
	rig.position.y = 0;
	rig.updateMatrixWorld(true);
	camera.getWorldPosition(head);
	prevH.set(head.x, 0, head.z);
}

// a soft fade hides a jump to a new place
let FADE, fadeA = 0, fadeDir = 0, fadeFn = null;
function makeFade() {
	FADE = new T.Mesh(new T.SphereGeometry(0.3, 12, 8), new T.MeshBasicMaterial({ color: 0xdff2ff, side: T.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false }));
	FADE.renderOrder = 9999; FADE.frustumCulled = false; FADE.visible = false;
	camera.add(FADE);
}
function fadeDo(fn) { if (fadeDir) return; fadeFn = fn; fadeDir = 1; }
function fadeStep(dt) {
	if (fadeDir > 0) {
		fadeA += dt * 4;
		if (fadeA >= 1) { fadeA = 1; fadeDir = -1; if (fadeFn) fadeFn(); fadeFn = null; }
	} else if (fadeDir < 0) {
		fadeA -= dt * 2.5;
		if (fadeA <= 0) { fadeA = 0; fadeDir = 0; }
	}
	FADE.material.opacity = fadeA;
	FADE.visible = fadeA > 0;
}
const inHall = () => Math.hypot(head.x, head.z) < HALL;
function jumpInside() { fadeDo(() => { mode = 'walk'; placeAt(0, 3.9, 0); }); }
function jumpOutside() { fadeDo(() => { mode = 'walk'; placeAt(START[0], START[1], 0); }); }
// glide: the ice carries the kid slowly through the front gate into the hall
const GL = { pts: [], s: 0, v: 0, L: 0 };
function goIn() {
	if (isCopilot() || inHall() || mode !== 'walk') return;
	if (opt.goin === 2) return;
	if (opt.goin === 1 || !(Math.abs(head.x) < 7 && head.z > 19)) { jumpInside(); return; }
	GL.pts = [[head.x, head.z], [0, 22.8], [0, 3.9]];
	GL.L = Math.hypot(GL.pts[1][0] - head.x, GL.pts[1][1] - head.z) + 18.9;
	GL.s = 0; GL.v = 0;
	mode = 'glide';
	sfx('lift', head);
}
function glideAt(s) {
	const [a, b, c] = GL.pts, l1 = Math.hypot(b[0] - a[0], b[1] - a[1]);
	if (s < l1) { const u = s / Math.max(l1, 1e-3); return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; }
	const u = Math.min(1, (s - l1) / Math.max(GL.L - l1, 1e-3));
	return [b[0] + (c[0] - b[0]) * u, b[1] + (c[1] - b[1]) * u];
}
function glideStep(dt) {
	const rem = GL.L - GL.s;
	GL.v = Math.min(2.2, GL.v + dt * 0.7, Math.sqrt(2 * 0.6 * Math.max(0, rem)) + 0.08);
	GL.s = Math.min(GL.L, GL.s + GL.v * dt);
	const [x, z] = glideAt(GL.s);
	rig.updateMatrixWorld(true);
	camera.getWorldPosition(_hp);
	rig.position.x += x - _hp.x; rig.position.z += z - _hp.z;
	if (Math.random() < 0.6) emit(SPARK, x + rnd(-0.5, 0.5), 0.05, z + rnd(-0.5, 0.5), 0, rnd(0.2, 0.6), 0, rnd(0.8, 1.4), rnd(0.05, 0.1), 0.01, pick(SPC), 0.9, -0.1, 0.5);
	if (GL.s >= GL.L - 0.01) mode = 'walk';
}

// controller sticks and buttons
const NOIN = { mx: 0, my: 0 };
function xrInput(dt) {
	let mx = 0, my = 0;
	for (const c of ctrls) {
		const u = c.userData, s = u.src;
		if (!s || !s.gamepad || s.hand) continue;
		const b = s.gamepad.buttons, ax = s.gamepad.axes;
		const sx = ax.length >= 4 ? ax[2] : (ax[0] || 0), sy = ax.length >= 4 ? ax[3] : (ax[1] || 0);
		for (const i of [1, 4, 5]) {
			const p = !!(b[i] && b[i].pressed);
			if (p && !u.prevB[i]) tapFrom(u.wand.tip);
			u.prevB[i] = p;
		}
		if (s.handedness === 'right') {
			if (opt.turn === 0) {
				if (Math.abs(sx) > 0.15) turnAround(-Math.sign(sx) * (Math.abs(sx) - 0.15) / 0.85 * TURN_RATE * dt);
			} else if (Math.abs(sx) > 0.7 && u.turnReady !== false) { turnAround(sx > 0 ? -SNAP : SNAP); u.turnReady = false; }
			else if (Math.abs(sx) < 0.3) u.turnReady = true;
			if (Math.abs(sy) > 0.25) my += sy;
		} else {
			if (Math.abs(sx) > 0.2) mx += sx;
			if (Math.abs(sy) > 0.2) my += sy;
		}
	}
	return { mx, my };
}

// ---------- desktop test mode: W A S D walks, mouse looks, hold the mouse button (or space) to wave ----------
let deskWand = null;
function deskInput(dt, t) {
	const k = desk.keys;
	const mx = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0), my = (k.KeyS ? 1 : 0) - (k.KeyW ? 1 : 0);
	camera.rotation.set(desk.pitch, desk.yaw, 0);
	const w = desk.fire || k.Space || desk.auto ? 1 : 0;
	desk.wv += (w - desk.wv) * Math.min(1, dt * 6);
	desk.ph += dt * 13 * desk.wv;
	deskWand.g.position.set(0.2 + Math.sin(desk.ph) * 0.2 * desk.wv, -0.2 + Math.abs(Math.cos(desk.ph)) * 0.05 * desk.wv, -0.5);
	deskWand.g.rotation.set(0.25, Math.sin(desk.ph) * 0.4 * desk.wv, -Math.sin(desk.ph) * 0.3 * desk.wv);
	deskWand.star.rotation.z = t * 2;
	return { mx, my };
}
const deskScale = () => innerHeight / (2 * Math.tan(camera.fov * PI / 360));
let deskOn = false;
function startDesk() {
	audioStart();
	desk = { keys: {}, yaw: 0, pitch: 0.12, fire: false, wv: 0, ph: 0, auto: false };
	camera.rotation.order = 'YXZ';
	ui.style.display = 'none';
	PSCALE.value = deskScale();
	deskWand.g.visible = true;
	window.__setView = (y, p) => { desk.yaw = y; desk.pitch = p; };
	if (deskOn) return;
	deskOn = true;
	const cv = renderer.domElement;
	addEventListener('keydown', e => { if (desk) desk.keys[e.code] = true; });
	addEventListener('keyup', e => { if (desk) desk.keys[e.code] = false; });
	cv.addEventListener('mousedown', () => {
		if (!desk) return;
		if (document.pointerLockElement !== cv && cv.requestPointerLock) cv.requestPointerLock();
		desk.fire = true;
		tapFrom(deskWand.tip);
	});
	addEventListener('mouseup', () => { if (desk) desk.fire = false; });
	addEventListener('mousemove', e => {
		if (!desk || document.pointerLockElement !== cv) return;
		desk.yaw -= e.movementX * 0.0025;
		desk.pitch = clamp(desk.pitch - e.movementY * 0.0025, -1.3, 1.3);
	});
}

// ---------- options ----------
function applyOpt() {
	if (mgain) mgain.gain.value = opt.music ? 0.3 : 0;
	if (SNOWGEO) SNOWGEO.setDrawRange(0, opt.snow ? 1600 : 500);
	const mus = document.getElementById('music');
	if (mus) mus.checked = !!opt.music;
}
function saveOpt() { try { localStorage.setItem('icepalace.opt', JSON.stringify(opt)); } catch (e) { /* no storage */ } }
function loadOpt() {
	try {
		const o = JSON.parse(localStorage.getItem('icepalace.opt') || '{}');
		for (const k in o) if (k in opt) opt[k] = o[k] | 0;
	} catch (e) { /* no storage */ }
}

// ---------- copilot: a second device (the Mac) sees along and changes the options ----------
const ACTIONS = ['GROW MORE', 'GROW ALL NOW', 'START AGAIN', 'GO INSIDE', 'GO OUTSIDE', 'FIREWORKS'];
const isCopilot = () => !!(window.Copilot && Copilot.role === 'copilot');
const cop = { view: 0, off: 0, hp: new T.Vector3(0, 1.1, 39.5), hq: new T.Quaternion(), f: 0, av: null, hands: null };
const r2 = (v) => Math.round(v * 100) / 100, r4 = (v) => Math.round(v * 10000) / 10000;
const _cq = new T.Quaternion(), _cv = new T.Vector3();
function copState() {
	camera.getWorldPosition(_cv); camera.getWorldQuaternion(_cq);
	const h = [r2(_cv.x), r2(_cv.y), r2(_cv.z), r4(_cq.x), r4(_cq.y), r4(_cq.z), r4(_cq.w)], hd = [];
	for (let i = 0; i < 2; i++) {
		const w = ctrls[i] && ctrls[i].userData.wand, p = hands[i] && hands[i].palm;
		let o = null, kind = 0;
		if (renderer.xr.isPresenting && w && w.g.visible) { o = ctrls[i]; kind = 1; } else if (p && p.visible) { o = p; kind = 2; }
		if (o) { o.getWorldPosition(_cv); o.getWorldQuaternion(_cq); hd.push(kind, r2(_cv.x), r2(_cv.y), r2(_cv.z), r4(_cq.x), r4(_cq.y), r4(_cq.z), r4(_cq.w)); }
		else hd.push(0, 0, 0, 0, 0, 0, 0, 1);
	}
	const s = { t: r2(worldT), h, hd, o: opt, g: gen, L: launched, w: [r2(waveFrom.x), r2(waveFrom.y), r2(waveFrom.z)], fl: flowersOut, fw: rocketsOut, m: MODES.indexOf(mode) };
	flowersOut = []; rocketsOut = [];
	return s;
}
function copApply(s) {
	cop.off = s.t - lastNow;
	cop.hp.set(s.h[0], s.h[1], s.h[2]);
	cop.hq.set(s.h[3], s.h[4], s.h[5], s.h[6]).normalize();
	let ch = false;
	for (const k in s.o) if (k in opt && opt[k] !== s.o[k]) { opt[k] = s.o[k]; ch = true; }
	if (ch) applyOpt();
	if (s.g !== gen) { gen = s.g; resetWorld(); }
	if (s.L < launched) resetWorld();
	if (s.L - launched > 4) growAll(s.L);
	_cv.set(s.w[0], s.w[1], s.w[2]);
	while (launched < s.L) launchNext(_cv);
	for (let i = 0; i + 2 < s.fl.length; i += 3) { const x = s.fl[i], z = s.fl[i + 1], k = s.fl[i + 2]; _wp.set(x, 0.4, z); wisp(_cv, _wp, () => flowerAt(x, z, k)); }
	for (let i = 0; i + 3 < s.fw.length; i += 4) rocket(s.fw[i], s.fw[i + 1], s.fw[i + 2], s.fw[i + 3]);
	if (!cop.av) copBits();
	cop.hands.forEach((g, i) => {
		const o = i * 8, kind = s.hd[o];
		g.visible = !!kind;
		g.children[0].visible = kind === 1; g.children[1].visible = kind === 2;
		if (kind) { g.position.set(s.hd[o + 1], s.hd[o + 2], s.hd[o + 3]); g.quaternion.set(s.hd[o + 4], s.hd[o + 5], s.hd[o + 6], s.hd[o + 7]).normalize(); }
	});
	mode = MODES[s.m] || 'walk';
}
// a small figure for the outside view, and the two wands
function copBits() {
	const hd = mesh([
		part(G.sph, 0xf2c6a0, M(0, 0, 0, 0.26)),
		part(G.sphLo, 0x111111, M(-0.05, 0.02, -0.12, 0.04)), part(G.sphLo, 0x111111, M(0.05, 0.02, -0.12, 0.04)),
		part(G.cone, 0x3a7bd5, M(0, 0.17, 0.01, 0.28, 0.22, 0.28)),
		part(G.sph, 0xffffff, M(0, 0.3, 0.02, 0.09)),
		part(G.cyl, 0xffffff, M(0, 0.07, 0, 0.29, 0.06, 0.29)),
	]);
	const body = mesh([part(G.cyl, 0x8a5ad5, M(0, 0.5, 0, 0.36, 1, 0.3)), part(G.sph, 0x8a5ad5, M(0, 1, 0, 0.36, 0.2, 0.3)), part(G.torus, 0xbfe8ff, M(0, 0.98, 0, 0.36, 0.36, 0.5, PI / 2, 0, 0))]);
	hd.visible = body.visible = false;
	scene.add(hd, body);
	cop.av = { hd, body };
	cop.hands = [0, 1].map(() => {
		const g = new T.Group(), w = wandModel(), b = glowBall(0.04, 0xe4f6ff);
		g.add(w.g, b);
		g.visible = false;
		scene.add(g);
		return g;
	});
}
function copRows() {
	return ACTIONS.map(a => [a, '']).concat(OPT.map(o => [o.label, o.vals[opt[o.k]]]));
}
function copSelect(i) {
	if (i === 0) {
		for (let k = 0; k < 6; k++) later(k * 0.4, () => { camera.getWorldDirection(_bf); _wp.copy(head).addScaledVector(_bf, 0.5); _wp.y -= 0.3; launchNext(_wp); });
	} else if (i === 1) growAll();
	else if (i === 2) startAgain();
	else if (i === 3) jumpInside();
	else if (i === 4) jumpOutside();
	else if (i === 5) fireworks(8, true);
	else {
		const o = OPT[i - ACTIONS.length];
		if (!o) return;
		opt[o.k] = (opt[o.k] + 1) % o.vals.length;
		applyOpt(); saveOpt();
	}
}
function copRole(r) {
	if (r === 'copilot') {
		desk = null;
		if (deskWand) deskWand.g.visible = false;
		ui.style.display = 'none';
		camera.rotation.order = 'YXZ';
		PSCALE.value = deskScale();
		if (!cop.av) copBits();
	} else {
		ui.style.display = 'flex';
		if (cop.av) { cop.av.hd.visible = cop.av.body.visible = false; cop.hands.forEach(g => { g.visible = false; }); }
		loadOpt(); applyOpt();
		camera.position.set(0, 1.15, 0); camera.quaternion.identity();
		rig.rotation.set(0, 0, 0);
		resetWorld();
		placeAt(START[0], START[1], 0);
	}
}
function copFrame(dt, now) {
	const t = now + cop.off;
	worldT = t;
	rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0);
	rig.updateMatrixWorld(true);
	head.copy(cop.hp);
	const outside = cop.view === 1;
	cop.av.hd.visible = cop.av.body.visible = outside;
	if (!outside) {
		if (camera.position.distanceTo(cop.hp) > 6) camera.position.copy(cop.hp);
		else camera.position.lerp(cop.hp, Math.min(1, dt * 14));
		camera.quaternion.slerp(cop.hq, Math.min(1, dt * 10));
	} else {
		_cv.set(0, 0, -1).applyQuaternion(cop.hq);
		_cv.y = 0;
		if (_cv.lengthSq() < 1e-4) _cv.set(0, 0, -1);
		_cv.normalize();
		_hp.set(cop.hp.x - _cv.x * 3.4, cop.hp.y + 1.3, cop.hp.z - _cv.z * 3.4);
		if (camera.position.distanceTo(_hp) > 12) camera.position.copy(_hp);
		else camera.position.lerp(_hp, Math.min(1, dt * 4));
		camera.lookAt(cop.hp.x, cop.hp.y - 0.3, cop.hp.z);
		cop.av.hd.position.copy(cop.hp); cop.av.hd.quaternion.copy(cop.hq);
		cop.av.body.position.set(cop.hp.x, 0, cop.hp.z);
		cop.av.body.rotation.y = Math.atan2(-_cv.x, -_cv.z);
		cop.av.body.scale.y = Math.max(0.3, cop.hp.y - 0.17);
	}
	frameCommon(dt, t);
}

// ---------- build the world ----------
function buildWorld() {
	scene.fog = new T.FogExp2(FOGHEX, 0.0028);
	scene.add(new T.HemisphereLight(0xa8c0ff, 0x4a5a8a, 1.6));
	const moon = new T.DirectionalLight(0xc8d8ff, 1.0);
	moon.position.set(-120, 130, -390);
	scene.add(moon);
	SPARK = makePS(6000, true);
	buildSky();
	mountains();
	buildGround();
	forest();
	buildPalace();
	domeBud = BUDS.find(b => b.targets.length === 1 && b.targets[0].p.y === 12) || null;
	flowers();
	for (const [a, r, R] of [[50, 31, 4], [125, 30, 4], [235, 30, 4], [310, 31, 4], [180, 36, 3]]) { const [x, z] = polar(a, r); penguin(x, z, R); }
	seedSetup();
	sprites();
	snowfall();
	makeFade();
	deskWand = wandModel();
	deskWand.g.visible = false;
	camera.add(deskWand.g);
	addWaver(deskWand.tip, () => !!desk && !renderer.xr.isPresenting);
	ents.push((dt, t) => {
		U.pulse.value = Math.max(0, U.pulse.value - dt * 0.35);
		pulseFlare = Math.max(0, pulseFlare - dt * 0.25);
		U.aur.value = 0.45 + progress() * 0.3 + pulseFlare * 0.6 + Math.min(0.4, waveSum * 0.1) * (launched >= BUDS.length ? 1 : 0.3);
	});
}

// ---------- main loop ----------
function frameCommon(dt, t) {
	U.time.value = t;
	laterStep(t);
	wispStep(dt);
	rocketStep(dt);
	for (const f of ents) f(dt, t);
	haloStep(t);
	pstep(SPARK, dt);
	fadeStep(dt);
	musicTick();
	ambTick(waveSum);
	listen();
	renderer.render(scene, camera);
}
let last = 0;
function loop(time) {
	const now = time / 1000, dt = Math.min(0.05, last ? now - last : 0.016);
	last = now; lastNow = now;
	if (window.Copilot) Copilot.update();
	if (isCopilot() && !renderer.xr.isPresenting) { copFrame(dt, now); return; }
	worldT = now;
	const inp = renderer.xr.isPresenting ? xrInput(dt) : desk ? deskInput(dt, now) : NOIN;
	if (mode === 'walk') moveRig(inp.mx, inp.my, dt);
	else if (mode === 'glide') glideStep(dt);
	resolve();
	handsStep(now);
	waveStep(dt);
	growStep(dt);
	frameCommon(dt, now);
}

// ---------- start ----------
const ui = document.getElementById('ui');
const msg = document.getElementById('msg');
function init() {
	loadOpt();
	renderer = new T.WebGLRenderer({ antialias: true });
	renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
	renderer.setSize(innerWidth, innerHeight);
	renderer.xr.enabled = true;
	renderer.xr.setReferenceSpaceType('local-floor');
	renderer.xr.setFoveation(1);
	document.body.appendChild(renderer.domElement);
	scene = new T.Scene();
	camera = new T.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 1200);
	camera.position.y = 1.15;
	rig = new T.Group();
	rig.position.set(START[0], 0, START[1]);
	rig.add(camera);
	scene.add(rig);
	buildWorld();
	setupControllers();
	applyOpt();
	resolve();
	addEventListener('resize', () => {
		camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
		renderer.setSize(innerWidth, innerHeight);
		if (desk || isCopilot()) PSCALE.value = deskScale();
	});
	addEventListener('pointerdown', audioStart);
	addEventListener('keydown', e => { if (e.code === 'KeyC' && isCopilot()) cop.view ^= 1; });
	renderer.setAnimationLoop(loop);
	const mus = document.getElementById('music');
	mus.addEventListener('change', () => { opt.music = mus.checked ? 1 : 0; applyOpt(); saveOpt(); });
	document.getElementById('desk').addEventListener('click', startDesk);
	if (window.Copilot) Copilot.start({ name: 'icepalace', getState: copState, setState: copApply, rows: copRows, select: copSelect, role: copRole });
	const vr = document.getElementById('vr');
	if (!navigator.xr) { vr.disabled = true; msg.textContent = 'No VR here. Open this page in the Meta Quest browser.'; return; }
	navigator.xr.isSessionSupported('immersive-vr').then(ok => {
		if (!ok) { vr.disabled = true; msg.textContent = 'No VR here. Open this page in the Meta Quest browser.'; }
	});
	vr.addEventListener('click', async () => {
		audioStart();
		try {
			const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
			desk = null;
			deskWand.g.visible = false;
			camera.rotation.set(0, 0, 0);
			PSCALE.value = 900;
			await renderer.xr.setSession(s);
			ui.style.display = 'none';
			s.addEventListener('end', () => { ui.style.display = 'flex'; });
		} catch (e) { msg.textContent = 'Could not start VR: ' + e.message; }
	});
	window.__ice = {
		scene, renderer, camera, rig, BUDS, head, U, get mode() { return mode; }, get launched() { return launched; }, get done() { return doneCount; },
		grow: (n) => { for (let i = 0; i < n; i++) launchNext(waveFrom); }, growAll, startAgain, jumpInside, jumpOutside, goIn, copSelect, fireworks, placeAt,
		wave: (on) => { if (desk) desk.auto = on; }, get energy() { return energy; },
		copState, copApply,
	};
}
init();
})();
