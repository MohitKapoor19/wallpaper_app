// Built-in looping video wallpaper. Gallery previews show a poster and only load the video on hover.
window.Clip = function (name) {
  const base = '../_assets/video/' + name;
  const preview = new URLSearchParams(location.search).has('preview');
  const v = document.createElement('video');
  Object.assign(v, { muted: true, loop: true, playsInline: true, poster: base + '.jpg' });
  v.preload = preview ? 'none' : 'auto';
  if (!preview) { v.src = base + '.mp4'; v.autoplay = true; }
  document.body.appendChild(v);
  addEventListener('message', (e) => {
    if (e.data?.type !== 'wallpaper:state') return;
    if (e.data.playing) { if (!v.src) v.src = base + '.mp4'; v.play().catch(() => {}); } else v.pause();
  });
};
