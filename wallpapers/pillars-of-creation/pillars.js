// Pillars of Creation — the real James Webb NIRCam photo, animated as a slow 2.5D dolly.
//
// The photo was split offline into three textures (see wallpaper.json for the source):
//   nebula-*.jpg  the nebula with the stars removed (inpainted)
//   stars-*.jpg   just the stars (nebula + stars = the original photo, exactly)
//   data.png      R = depth of the gas (Depth-Anything V2), G = a random id per star
//                 (spread a little around each star), B = bright-star / diffraction-spike mask
// The shader re-projects each layer through a slowly moving camera: the depth map drives
// parallax inside the nebula, small stars are dealt into three depth planes by id, bright stars stay locked to the gas.
(function () {
  const frag = (opts) => `
${opts.freeze != null ? '#define FREEZE ' + Number(opts.freeze).toFixed(2) : ''}
${opts.camAt != null ? '#define CAM_AT ' + Number(opts.camAt).toFixed(2) : ''}
uniform sampler2D uNeb, uStars, uData;
uniform vec2 uNebSize, uDataSize;

#define MARGIN 1.05      // image overscan so the camera has room to move
#define DOLLY 0.075      // how far the camera pushes in at the end of a dolly
#define TAU 6.2831853

float perm(float x) { return mod((34. * x + 1.) * x, 289.); }
float h21(vec2 p) { p = mod(floor(p), 289.); return fract(sin(perm(perm(p.x) + p.y) + 1.) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return .55 * vn(p) + .3 * vn(p * 2.03 + 7.1) + .15 * vn(p * 4.1 + 3.7); }

void main() {
  vec2 R = uRes;
#ifdef FREEZE
  float t = FREEZE + uTime * 0.;
#else
  float t = uTime;
#endif
  vec2 P = vec2(gl_FragCoord.x, R.y - gl_FragCoord.y);
  float A = uNebSize.x / uNebSize.y;
  vec2 S = vec2(max(R.x, R.y * A)) * vec2(1., 1. / A) * MARGIN;   // photo size on screen (cover)
  vec2 q = (P - .5 * R) / S;                                      // screen -> photo uv offset at zoom 1
  vec2 m = .5 - .5 * R / S;                                       // free travel inside the photo
  vec2 bias = vec2(0., -min(.04, m.y * .45));                     // frame a little high: keep the tallest pillar's head
  m -= abs(bias);

  // camera: slow dolly in and back out (4 min), a lazy drift, a nudge from the cursor.
  // periods divide uTime's 7200 s wrap so the motion never jumps.
#ifdef CAM_AT
  float tc = CAM_AT;
#else
  float tc = t;
#endif
  float a = DOLLY * (.5 - .5 * cos(tc * TAU / 240.));
  vec2 dir = vec2(sin(tc * TAU / 225. + 1.3), sin(tc * TAU / 180. + .4)) * .8 + uMouse * vec2(.2, -.2);
  vec2 c0 = .5 + bias;                                            // view centre in the photo
  vec2 pan = clamp(dir, -1., 1.) * min(m / 1.5, vec2(.022, .03));

  // ---- nebula: 2.5D re-projection through the depth map (near gas grows and slides faster)
  float d = .5;
  vec2 uv;
  for (int i = 0; i < 2; i++) {
    uv = c0 + pan * (.82 + .36 * d) + q / (1. + a * (.85 + .3 * d));
    d = texture2D(uData, uv).r;
  }
  uv = c0 + pan * (.82 + .36 * d) + q / (1. + a * (.85 + .3 * d));
  vec3 neb = texture2D(uNeb, uv).rgb;

  // living light: slow drifting brightness in the glowing gas (shadows stay put)
  float lum = dot(neb, vec3(.3, .55, .15));
  vec2 nq = uv * vec2(A, 1.) * 2.6;
  float f1 = fbm(nq + vec2(t * .009, -t * .006));
  float f2 = fbm(nq * 1.6 + vec2(-t * .007, t * .011) + 11.);
  neb *= 1. + (.13 * (f1 - .5) + .02 * sin(t * TAU / 30.)) * smoothstep(.04, .45, lum);
  neb += neb * .22 * smoothstep(.45, .85, f2) * (1. - .6 * d);   // faint glow wandering through the haze

  // ---- stars. Bright stars (ids with id % 4 == 3) and their diffraction spikes stay locked to the
  // gas around them, so the photo's big spikes never tear; the rest are dealt into three depth
  // planes by id and each plane only draws its own stars.
  vec3 st = vec3(0.);
  for (int g = 0; g < 4; g++) {
    float fg = float(g);
    vec2 su = g == 3 ? uv : c0 + pan * (.72 + .26 * fg) + q / (1. + a * (.75 + .22 * fg));
    float v = floor(texture2D(uData, (floor(su * uDataSize) + .5) / uDataSize).g * 255. + .5);   // id: nearest texel
    if (v < .5 || abs(mod(v, 4.) - fg) > .1) continue;
    vec3 s = texture2D(uStars, su).rgb;
    float ph = v * 2.39996;
    float w = .5 + .7 * fract(v * .618034);
    float tw = sin(t * w + ph) * .6 + sin(t * w * 2.37 + ph * 3.) * .4;
    float spike = g == 3 ? texture2D(uData, uv).b : 0.;
    s *= 1. + (.12 + .25 * spike) * tw;         // gentle twinkle; diffraction spikes shimmer a bit more
    st += s;
  }
  vec3 col = neb + st;

  vec2 sv = P / R - .5;
  col *= 1. - .16 * smoothstep(.25, .85, length(sv * vec2(1.2, 1.)));
  col += (h21(gl_FragCoord.xy + floor(fract(t * 3.7) * 97.)) - .5) / 255.;   // dither: no banding in the dark sky
  gl_FragColor = vec4(clamp(col, 0., 1.), 1.);
}`;

  // opts (dev only): freeze = fixed scene time, camAt = fixed camera time, res = 'hi' | 'lo', base = asset dir
  function run(opts = {}) {
    const base = opts.base || '../_assets/pillars/';
    // on-screen width of the (cover-fitted, 3:2) photo decides which copy to load:
    // the 2304 px one is ~1:1 on 1080p screens, the 3840 px one covers 1440p / 4K / portrait.
    const need = Math.max(innerWidth, innerHeight * 1.5) * (window.devicePixelRatio || 1) * 1.05;
    const tag = opts.res || (need > 2420 ? 'hi' : 'lo');
    window.Lumen.shader({
      frag: frag(opts),
      minScale: 1, // photo detail needs full resolution (the shader is a handful of texture reads)
      maxScale: 1,
      textures: {
        uNeb: base + 'nebula-' + tag + '.jpg',
        uStars: base + 'stars-' + tag + '.jpg',
        uData: base + 'data.png',
      },
    });
  }

  window.Pillars = { run };
})();
