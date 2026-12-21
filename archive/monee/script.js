// ASCII "data texture" backgrounds + small chart details
(function () {
  // blob presets: [cx, cy, rx, ry, strength] in 0..1 of the canvas
  const BLOBS = {
    hero: [
      [0.13, 0.27, 0.16, 0.08, 1], [0.08, 0.5, 0.1, 0.18, 0.8], [0.25, 0.42, 0.1, 0.06, 0.6],
      [0.83, 0.25, 0.16, 0.08, 1], [0.9, 0.5, 0.1, 0.2, 0.8], [0.72, 0.4, 0.08, 0.05, 0.6],
      [0.5, 0.2, 0.1, 0.05, 0.45], [0.5, 0.78, 0.25, 0.1, 0.55], [0.5, 0.95, 0.2, 0.05, 0.6],
    ],
    philo: [
      [0.35, 0.12, 0.3, 0.06, 0.9], [0.7, 0.18, 0.35, 0.05, 0.8], [0.05, 0.6, 0.05, 0.25, 0.9],
      [0.25, 0.85, 0.25, 0.1, 0.7], [0.9, 0.55, 0.12, 0.2, 0.7], [0.75, 0.9, 0.2, 0.08, 0.6],
    ],
    product: [
      [0.62, 0.18, 0.2, 0.05, 0.9], [0.8, 0.2, 0.15, 0.05, 0.8], [0.4, 0.75, 0.06, 0.12, 0.6],
      [0.68, 0.92, 0.25, 0.06, 0.9], [0.99, 0.75, 0.05, 0.1, 0.6],
    ],
    cap: [
      [0.75, 0.08, 0.35, 0.06, 0.9], [0.98, 0.5, 0.06, 0.45, 0.9], [0.75, 0.94, 0.35, 0.06, 0.9],
      [0.32, 0.5, 0.06, 0.45, 0.4],
    ],
  };

  function rng(seed) {
    let s = seed * 9301 + 49297;
    return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  }

  function draw(cv) {
    const rect = cv.getBoundingClientRect();
    if (!rect.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(rect.width * dpr);
    cv.height = Math.round(rect.height * dpr);
    const ctx = cv.getContext("2d");
    ctx.scale(dpr, dpr);
    const unit = parseFloat(getComputedStyle(document.documentElement).fontSize) / 10; // 1 design px
    const cw = 7.2 * unit, ch = 22 * unit;
    ctx.font = `${12 * unit}px "IBM Plex Mono", monospace`;
    ctx.textBaseline = "middle";
    const blobs = BLOBS[cv.dataset.blobs] || BLOBS.hero;
    const rand = rng(+cv.dataset.seed || 1);
    const W = rect.width, H = rect.height;
    const glyphs = ["=", "=", "=", ":", ":", ".", ".", "-", "_", "·"];
    for (let y = ch; y < H; y += ch) {
      // each row gets its own runs of characters
      let run = 0, runGlyph = "=";
      for (let x = 0; x < W; x += cw) {
        const nx = x / W, ny = y / H;
        let d = 0;
        for (const [cx, cy, rx, ry, k] of blobs) {
          const dx = (nx - cx) / rx, dy = (ny - cy) / ry;
          d = Math.max(d, k * Math.exp(-(dx * dx + dy * dy)));
        }
        if (run <= 0) {
          run = 2 + Math.floor(rand() * 14);
          runGlyph = glyphs[Math.floor(rand() * glyphs.length)];
          if (rand() > d * 1.25) { runGlyph = null; }
        }
        run--;
        if (!runGlyph) continue;
        if (rand() > 0.15 + d) continue;
        const a = 0.12 + 0.3 * d;
        ctx.fillStyle = `rgba(120,110,102,${a.toFixed(3)})`;
        ctx.fillText(runGlyph, x, y);
      }
    }
  }

  function drawAll() { document.querySelectorAll("canvas.ascii").forEach(draw); }

  // dotted line for "Total Assets" widget
  const g = document.querySelector(".dotline");
  if (g) {
    const pts = [62,61,60,58,56,54,50,47,43,40,37,35,34,35,35,34,33,30,26,21,16,12,8,2];
    pts.forEach((y, i) => {
      const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      c.setAttribute("cx", (i * 410) / (pts.length - 1));
      c.setAttribute("cy", y);
      c.setAttribute("r", i === pts.length - 1 ? 5 : 2.6);
      if (i === pts.length - 1) c.setAttribute("fill", "#9e8577");
      g.appendChild(c);
    });
  }

  let t;
  window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(drawAll, 150); });
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(drawAll);
})();
