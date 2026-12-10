// Photo-real F1 wallpapers: a real photo of the car (cut out with a matting model)
// composited over a real photo of the circuit and animated like a long-lens tracking shot.
//
// Layers, back to front: backdrop photo (lens blur + pan streak + drift) -> barrier ->
// real tarmac (scrolling, motion blurred, perspective falloff) with the track's kerbs ->
// contact shadows -> the car (colour-matched to the track, spinning-wheel blur) ->
// heat haze, sparks -> photographic grade.
//
// usage: RealF1.run('baku' | 'spa', 'rb19' | 'w11')
(function () {
  const A = '../_assets/f1/';

  // where things sit relative to each car photo (car-texture pixels; y measured from the tyre contact line)
  const CARS = {
    rb19: {
      car: [2148, 616], contact: 552, pxPerMetre: 369, dir: -1,
      wheels: [[550, 426, 125], [1870, 380, 134], [482, 238, 112]],
      roadTop: -560, farLine: [-552, -536], nearLine: [58, 78], kerb: [78, 200],
      wb: [1.0, 1.0, 1.0], // photo light: bright neutral midday
    },
    w11: {
      car: [2153, 586], contact: 522, pxPerMetre: 390, dir: -1,
      wheels: [[410, 395, 118], [1665, 400, 125]],
      roadTop: -545, farLine: [-537, -522], nearLine: [-122, -106], kerb: [-106, 34],
      wb: [1.07, 1.0, 0.88], // photo light: warm late-afternoon sun
    },
  };

  const TRACKS = {
    baku: {
      bg: 'baku.jpg', barrier: 0, wallH: 135, fenceH: 1000, wallTint: [0.70, 0.69, 0.66],
      kerbA: [0.80, 0.09, 0.10], kerbB: [0.90, 0.90, 0.88],
      sparks: 1, haze: [0.80, 0.87, 0.95], hazeAmt: 0.10,
      wb: [1.0, 0.99, 0.98], exposure: 1.0, grade: [1.02, 1.06, -0.015], split: [0.0, 0.01, 0.025],
    },
    spa: {
      bg: 'spa.jpg', barrier: 1, wallH: 110, fenceH: 900, wallTint: [0.56, 0.58, 0.58],
      kerbA: [0.80, 0.10, 0.10], kerbB: [0.90, 0.90, 0.88],
      sparks: 0, haze: [0.80, 0.84, 0.84], hazeAmt: 0.12,
      wb: [0.97, 1.0, 1.0], exposure: 0.96, grade: [0.94, 1.04, -0.01], split: [0.0, 0.015, 0.02],
    },
  };

  const num = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
  const vec = (a) => `vec${a.length}(${a.map(num).join(',')})`;

  function frag(c, t) {
    const ws = c.wheels.concat([[0, 0, 0.001], [0, 0, 0.001], [0, 0, 0.001]]).slice(0, 3);
    const tint = c.wb.map((v, i) => (t.wb[i] / v) * t.exposure);
    return `
#define CAR_SIZE ${vec(c.car)}
#define CONTACT ${num(c.contact)}
#define CAR_FRAC 0.6
#define CAR_MAXH 0.42
#define CAR_X 0.5
#define CONTACT_Y 0.87
#define PXM ${num(c.pxPerMetre)}
#define SPEED 40.0
#define DIR ${num(c.dir)}
#define ROAD_TOP ${num(c.roadTop)}
#define WALL_H ${num(t.wallH)}
#define FENCE_H ${num(t.fenceH)}
#define NEAR_LINE ${vec(c.nearLine)}
#define KERB ${vec(c.kerb)}
#define FAR_LINE ${vec(c.farLine)}
#define KERB_A ${vec(t.kerbA)}
#define KERB_B ${vec(t.kerbB)}
#define WALL_TINT ${vec(t.wallTint)}
#define BARRIER ${t.barrier}
#define SPARKS ${t.sparks}
#define HAZE_COL ${vec(t.haze)}
#define HAZE ${num(t.hazeAmt)}
#define CAR_TINT ${vec(tint)}
#define GRADE ${vec(t.grade)}
#define SPLIT ${vec(t.split)}
#define WHEEL0 ${vec(ws[0])}
#define WHEEL1 ${vec(ws[1])}
#define WHEEL2 ${vec(ws[2])}

uniform sampler2D uCar, uShadow, uAsphalt, uBg;
uniform vec2 uCarSize, uAsphaltSize, uBgSize;

float perm(float x) { return mod((34. * x + 1.) * x, 289.); }
float h21(vec2 p) { p = mod(floor(p), 289.); return fract(sin(perm(perm(p.x) + p.y) + 1.) * 43758.5453); }
float h11(float n) { return h21(vec2(n, 17.)); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float vn1(float x) { float i = floor(x), f = fract(x); return mix(h11(i), h11(i + 1.), f * f * (3. - 2. * f)); }
float barsF(float u, float P, float w) { return floor(u / P) * w + min(mod(u, P), w); }
float bars(float x, float P, float w, float B) { return (barsF(x + B * .5, P, w) - barsF(x - B * .5, P, w)) / B; }
float sdSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)); }
// a soft-edged band (lens softness grows away from the focus plane at the car)
float band(float y, vec2 r, float soft) { return smoothstep(r.x - soft, r.x + soft, y) * smoothstep(r.y + soft, r.y - soft, y); }

void main() {
  vec2 R = uRes;
  float t = uTime, ts = mod(t, 60.);
  // hand-held long lens: the whole frame breathes a little
  vec2 shake = vec2(vn(vec2(t * .35, 1.)) - .5, vn(vec2(t * .35, 7.)) - .5) * R.y * .004;
  vec2 P = vec2(gl_FragCoord.x, R.y - gl_FragCoord.y) + shake;

  float k = min(R.x * CAR_FRAC / CAR_SIZE.x, R.y * CAR_MAXH / CAR_SIZE.y);
  vec2 bob = vec2(sin(t * .21) * .004 * R.x + sin(t * .083 + 1.) * .003 * R.x,
                  sin(t * 2.3) * .35 + sin(t * 17.3) * .3 + sin(t * 8.7 + 2.) * .25);
  vec2 C0 = vec2(R.x * CAR_X - CAR_SIZE.x * k * .5, R.y * CONTACT_Y - CONTACT * k) + bob;
  vec2 cp = (P - C0) / k;
  float yr = cp.y - CONTACT;

  float scroll = mod(SPEED * PXM * t, PXM * 4000.) * DIR;
  float blurLen = SPEED * PXM / 70.;

  // heat haze behind the engine
  vec2 hz = vec2(0.);
  {
    float behind = (cp.x - (DIR < 0. ? CAR_SIZE.x * .82 : CAR_SIZE.x * .18)) * -DIR;
    float zone = smoothstep(-80., 120., behind) * exp(-max(behind, 0.) / 900.) *
                 smoothstep(-CONTACT * .95, -CONTACT * .55, yr) * smoothstep(-CONTACT * .05, -CONTACT * .3, yr);
    vec2 q = vec2(cp.x / 70. + t * 2.3 * DIR, cp.y / 40. - t * 1.7);
    hz = (vec2(vn(q), vn(q + 17.)) - .5) * 14. * zone;
  }
  vec2 cph = cp + hz;
  float yrh = cph.y - CONTACT;
  float xw = cph.x - scroll;

  vec3 col;
  float wallTop = ROAD_TOP - WALL_H;
  if (yrh < wallTop + 6.) {
    // ---- backdrop: long-lens defocus (baked) + pan streak + slow drift
    float bgBottom = C0.y + (CONTACT + wallTop + 30.) * k;
    float bs = max(R.x * 1.12 / uBgSize.x, bgBottom / uBgSize.y);
    float drift = sin(t * .03) * .045 * R.x + uMouse.x * .008 * R.x;
    vec2 org = vec2((R.x - uBgSize.x * bs) * .5 + drift, bgBottom - uBgSize.y * bs);
    vec2 bp = (P + hz * k - org) / bs;
    float low = smoothstep(uBgSize.y * .5, uBgSize.y, bp.y);
    bp.x += (vn(vec2(bp.y / 5., t * 3.)) - .5) * 3. * low;     // heat shimmer over the far tarmac / city
    vec3 b = vec3(0.);
    float streak = 6. / bs;                                     // the pan smears the background sideways
    for (int i = 0; i < 7; i++) b += texture2D(uBg, (bp + vec2((float(i) / 6. - .5) * streak, 0.)) / uBgSize).rgb;
    b /= 7.;
    col = mix(b, HAZE_COL, HAZE * (.5 + .5 * low));
    // debris / catch fence: mesh haze + streaked posts + top cable
    float fy = wallTop - yrh;
    if (fy > 0. && fy < FENCE_H) {
      float post = bars(xw, PXM * 4., PXM * .12, blurLen);
      float mesh = .07 + .03 * vn(vec2(xw / blurLen, fy / 4.));
      col = mix(col, vec3(.20, .21, .22), (mesh + post * .08) * smoothstep(FENCE_H, FENCE_H * .85, fy));
    }
  } else if (yrh < ROAD_TOP) {
    float wy = (yrh - wallTop) / WALL_H;                       // 0 top .. 1 foot of the barrier
#if BARRIER == 0
    // concrete wall: lit cap, weathered face with panel joints, muted sponsor band, grimy foot
    vec3 conc = WALL_TINT * (.93 + .08 * vn(vec2(xw / (blurLen * 2.), wy * 3.)) + .04 * vn(vec2(xw / blurLen, wy * 30.)));
    conc *= mix(1.1, .72, smoothstep(.0, 1., wy));
    conc = mix(conc, WALL_TINT * 1.22, smoothstep(.12, .0, wy));
    conc *= 1. - .12 * bars(xw, PXM * 3., PXM * .05, blurLen);
    float cell = floor(xw / (PXM * 5.));
    vec3 pA = mix(vec3(.16, .22, .40), vec3(.55, .16, .16), step(.5, h11(cell)));
    vec3 pP = mix(vec3(.16, .22, .40), vec3(.55, .16, .16), step(.5, h11(cell - 1.)));
    vec3 paint = mix(pP, pA, smoothstep(-blurLen * .5, blurLen * .5, fract(xw / (PXM * 5.)) * PXM * 5.));
    col = mix(conc, mix(conc, paint, .55), smoothstep(.34, .40, wy) * smoothstep(.70, .64, wy));
    col *= 1. - .25 * smoothstep(.75, 1., wy) * (.7 + .3 * vn(vec2(xw / blurLen, 3.)));
#else
    // grass verge + double armco rail
    vec3 grass = vec3(.20, .30, .13) * (.85 + .2 * vn(vec2(xw / (blurLen * 3.), wy * 12.)));
    col = grass;
    float rail1 = smoothstep(.12, .16, wy) * smoothstep(.36, .32, wy);
    float rail2 = smoothstep(.42, .46, wy) * smoothstep(.66, .62, wy);
    vec3 steel = vec3(.62, .64, .66) * (.85 + .3 * smoothstep(.0, 1., fract(wy * 4.5)));
    col = mix(col, steel, max(rail1, rail2));
    col = mix(col, vec3(.25, .26, .27), bars(xw, PXM * 4., PXM * .15, blurLen) * smoothstep(.1, .2, wy) * smoothstep(.75, .7, wy) * .7);
#endif
    col *= .95 + .05 * smoothstep(1., .8, wy);
  } else {
    // ---- tarmac: real texture, perspective falloff, rubbered line, motion blur
    float depth = clamp((yrh - ROAD_TOP) / (KERB.y + 200. - ROAD_TOP), 0., 1.);   // 0 far .. 1 near
    float sc = mix(.78, 1.12, depth);                                               // farther = finer grain
    vec3 a = vec3(0.);
    for (int i = 0; i < 10; i++) {
      float o = (float(i) / 9. - .5) * blurLen;
      vec2 uv = vec2(fract((xw - o) / (uAsphaltSize.x * sc)), fract((yrh - ROAD_TOP) / (uAsphaltSize.y * sc)));
      a += texture2D(uAsphalt, uv).rgb;
    }
    col = a / 10.;
    col *= .94 + .12 * vn(vec2(xw / (PXM * 6.), yrh / (PXM * .8)));               // patched / resurfaced areas
    col *= 1. - .35 * exp(-(yrh - ROAD_TOP) / 22.);                                 // contact shadow along the barrier foot
    // rubber laid down on the racing line, through and just ahead of the car
    float line = exp(-pow((yrh + CONTACT * .15) / (CONTACT * .35), 2.));
    col *= 1. - .2 * line * (.7 + .3 * vn(vec2(xw / (blurLen * 2.), yrh / 12.)));
    // grazing light: the far tarmac catches the sky, the near tarmac is darker
    col = mix(col, HAZE_COL * .85, (1. - depth) * .14);
    col *= mix(1.02, .9, depth);
    float soft = 1.5 + abs(yrh) * .004;
    col = mix(col, vec3(.86, .86, .84) * .97, band(yrh, FAR_LINE, soft * 1.5));
    col = mix(col, vec3(.86, .86, .84) * .97, band(yrh, NEAR_LINE, soft));
    vec3 kc = mix(KERB_B, KERB_A, bars(xw, PXM * 2., PXM, blurLen));
    kc *= .88 + .12 * vn(vec2(xw / blurLen, yrh / 3.));
    col = mix(col, kc * mix(1.0, .9, depth), band(yrh, KERB, soft));
    // the car's shadow + dark contact patches under the tyres
    vec2 su = cph / uCarSize;
    if (su.x > 0. && su.x < 1. && su.y > 0. && su.y < 1.) {
      float sh = texture2D(uShadow, su).r;
      col *= mix(1., sh, 1.15);
    }
    for (int w = 0; w < 3; w++) {
      vec3 wh = w == 0 ? WHEEL0 : (w == 1 ? WHEEL1 : WHEEL2);
      if (wh.z < 2. || wh.y < CONTACT - wh.z * 1.5) continue;     // far-side wheels don't touch our patch
      vec2 d = (cph - vec2(wh.x, CONTACT)) / vec2(wh.z * .95, wh.z * .14);
      col *= 1. - .6 * exp(-dot(d, d) * 1.4);
    }
    col = max(col, 0.);
  }

#if SPARKS
  {
    vec3 sp = vec3(0.);
    float rear = DIR < 0. ? CAR_SIZE.x * .78 : CAR_SIZE.x * .22;
    if (abs(yr) < CONTACT * .5 && (cp.x - rear) * -DIR > -CAR_SIZE.x * .4) {
      for (int i = 0; i < 26; i++) {
        float fi = float(i);
        float life = .22 + .1 * h11(fi + 3.);
        float per = life + .05 + .25 * h11(fi + 11.);
        float age = mod(ts + h11(fi) * 9., per);
        float birth = ts - age;
        float burst = smoothstep(.45, .7, vn1(birth * 1.3 + 50.)) * .85 + .15;
        if (age > life || h11(fi + floor((ts + h11(fi) * 9.) / per) * 1.7) > burst) continue;
        float ex = rear - (.25 + 1.6 * h11(fi * 3. + 1.)) * PXM * -DIR;
        float v0 = 4. + 8. * h11(fi + 7.), acc = 180.;
        float vy = .4 + 1.6 * h11(fi + 5.);
        float a0 = max(age - .012, 0.);
        vec2 A = vec2(ex - DIR * (v0 * a0 + .5 * acc * a0 * a0) * PXM, CONTACT - (abs(vy * a0 - 4.9 * a0 * a0) * .5 + .01) * PXM);
        vec2 B = vec2(ex - DIR * (v0 * age + .5 * acc * age * age) * PXM, CONTACT - (abs(vy * age - 4.9 * age * age) * .5 + .01) * PXM);
        float d = sdSeg(cp, A, B) * k;
        float f = 1. - age / life;
        sp += mix(vec3(1., .42, .08), vec3(1., .9, .65), f) * (smoothstep(1.6, 0., d) + exp(-d / 5.) * .3) * f;
      }
    }
    col += sp * 1.5;
  }
#endif

  // ---- the car, colour-matched to the track's light, with spinning-wheel blur
  vec2 cu = cp / uCarSize;
  if (cu.x > 0. && cu.x < 1. && cu.y > 0. && cu.y < 1.) {
    vec4 c = texture2D(uCar, cu);
    for (int w = 0; w < 3; w++) {
      vec3 wh = w == 0 ? WHEEL0 : (w == 1 ? WHEEL1 : WHEEL2);
      vec2 d = cp - wh.xy;
      float rr = length(d) / wh.z;
      if (rr < 1.) {
        float spread = .55 * smoothstep(1., .85, rr);
        vec4 acc = vec4(0.);
        for (int i = 0; i < 9; i++) {
          float an = (float(i) / 8. - .5) * spread;
          vec2 rd = vec2(d.x * cos(an) - d.y * sin(an), d.x * sin(an) + d.y * cos(an));
          acc += texture2D(uCar, (wh.xy + rd) / uCarSize);
        }
        c = mix(c, acc / 9., smoothstep(1., .9, rr));
      }
    }
    vec3 cc = c.rgb * CAR_TINT;
    // a little of the surroundings' haze wraps onto the car so it sits in the same air
    cc = mix(cc, HAZE_COL * .9, HAZE * .25);
    col = mix(col, cc, c.a);
  }

  // ---- photographic grade
  float lum = dot(col, vec3(.299, .587, .114));
  col = mix(vec3(lum), col, GRADE.x);
  col = (col - .5) * GRADE.y + .5 + GRADE.z;
  col += SPLIT.y * vec3(-.6, .1, .8) * (1. - smoothstep(.0, .5, lum));          // cool shadows
  col += SPLIT.z * vec3(.8, .35, -.5) * smoothstep(.5, 1., lum);                 // warm highlights
  vec2 uv = gl_FragCoord.xy / R;
  col *= .78 + .22 * smoothstep(1.3, .3, length((uv - .5) * vec2(1.15, 1.)));
  col += (h21(gl_FragCoord.xy + floor(fract(t) * 97.)) - .5) * .02;
  gl_FragColor = vec4(clamp(col, 0., 1.), 1.);
}`;
  }

  function run(track, car) {
    const c = CARS[car], tr = TRACKS[track];
    document.body.style.background = '#000';
    window.Lumen.shader({
      frag: frag(c, tr),
      minScale: 1, // photo detail needs full resolution (the shader itself is cheap)
      maxScale: 1,
      textures: {
        uCar: A + car + '/car.png',
        uShadow: A + car + '/shadow.png',
        uAsphalt: A + car + '/asphalt.jpg',
        uBg: A + tr.bg,
      },
    });
  }

  window.RealF1 = { run, CARS, TRACKS };
})();
