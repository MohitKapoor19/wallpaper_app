// Shared runtime for Lumen's shader wallpapers.
//
// Handles everything that matters for battery life so each wallpaper is just a
// fragment shader: frame-rate cap, render-resolution scaling, stopping the
// render loop completely while paused/hidden, and live setting changes
// (e.g. dropping to battery-saver values when the charger is unplugged).
//
// Uniforms available to shaders:
//   vec2  uRes    render target size in pixels
//   float uTime   seconds of scene time (frozen while paused)
//   vec2  uMouse  cursor, -1..1, smoothed
//   vec4  uClock  (hours 0..24 as float, minutes, seconds, day-of-year)
(function () {
  const params = new URLSearchParams(location.search);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const isPreview = params.has('preview');

  const cfg = {
    fps: clamp(Number(params.get('fps')) || 60, 5, 240),
    quality: clamp(Number(params.get('quality')) || 0.6, 0.2, 1),
  };

  // Optional extras:
  //   textures: { uName: 'file.png' }  sampler2D uniforms (+ vec2 uNameSize); drawing starts once loaded
  //   minScale: lowest render scale (photo wallpapers stay sharp even on "Eco" quality)
  function shader({ frag, scale = 1, minScale = 0, maxScale = 1, timeScale = 1, textures = {} }) {
    const canvas = document.createElement('canvas');
    Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', display: 'block' });
    document.body.appendChild(canvas);

    const gl = canvas.getContext('webgl', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
      preserveDrawingBuffer: false,
    });
    if (!gl) return;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const header = 'precision highp float;\nuniform vec2 uRes;\nuniform float uTime;\nuniform vec2 uMouse;\nuniform vec4 uClock;\n';
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, header + frag));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const U = (n) => gl.getUniformLocation(prog, n);
    const uRes = U('uRes'), uTime = U('uTime'), uMouse = U('uMouse'), uClock = U('uClock');

    // textures: clamp + linear (works for any size in WebGL1; shaders wrap with fract() themselves)
    let ready = Object.keys(textures).length === 0;
    const loads = Object.entries(textures).map(([name, url], unit) => new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const tex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.uniform1i(U(name), unit);
        gl.uniform2f(U(name + 'Size'), img.naturalWidth, img.naturalHeight);
        res();
      };
      img.onerror = () => rej(new Error('texture failed: ' + url));
      img.src = url;
    }));
    Promise.all(loads).then(() => { ready = true; draw(); start(); });

    function resize() {
      const dpr = window.devicePixelRatio || 1;
      const s = Math.max(minScale, Math.min(cfg.quality * scale, maxScale));
      canvas.width = Math.max(1, Math.round(innerWidth * dpr * s));
      canvas.height = Math.max(1, Math.round(innerHeight * dpr * s));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
    }

    const target = { x: 0, y: 0 }, mouse = { x: 0, y: 0 };
    const setCursor = (nx, ny) => {
      target.x = clamp(nx * 2 - 1, -1, 1);
      target.y = clamp(1 - ny * 2, -1, 1);
    };
    addEventListener('mousemove', (e) => setCursor(e.clientX / innerWidth, e.clientY / innerHeight));

    let playing = !isPreview;
    let simTime = 5 + Math.random() * 400;
    let last = performance.now(), lastDraw = -1e9, raf = 0;

    function draw() {
      if (!ready) return;
      const d = new Date();
      const start = new Date(d.getFullYear(), 0, 0);
      gl.uniform1f(uTime, simTime % 7200);
      gl.uniform2f(uMouse, mouse.x, mouse.y);
      gl.uniform4f(uClock, d.getHours() + d.getMinutes() / 60, d.getMinutes(), d.getSeconds(), Math.floor((d - start) / 864e5));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (now - lastDraw < 1000 / cfg.fps - 1.5) return; // frame-rate cap: skipped frames cost ~nothing
      const dt = Math.min(0.1, (now - last) / 1000);
      last = lastDraw = now;
      simTime += dt * timeScale;
      const k = 1 - Math.exp(-dt * 2.5);
      mouse.x += (target.x - mouse.x) * k;
      mouse.y += (target.y - mouse.y) * k;
      draw();
    }
    function start() {
      cancelAnimationFrame(raf);
      if (playing && !document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    }

    addEventListener('message', (e) => {
      const m = e.data || {};
      if (m.type === 'wallpaper:state') {
        playing = !!m.playing;
        start();
      } else if (m.type === 'wallpaper:cursor') {
        setCursor(m.x, m.y);
      } else if (m.type === 'wallpaper:settings') {
        if (m.fps) cfg.fps = clamp(m.fps, 5, 240);
        if (m.quality) cfg.quality = clamp(m.quality, 0.2, 1);
        resize();
        draw();
      }
    });
    addEventListener('resize', () => { resize(); draw(); });
    document.addEventListener('visibilitychange', start);

    resize();
    draw(); // always show one frame, even when starting paused (previews)
    start();
  }

  window.Lumen = { shader, params, isPreview };
})();
