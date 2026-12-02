/**
 * Animated Classroom Lighting VFX:
 * 1. Diagonal golden sunlight shafts & warm desk reflections from the right windows
 * 2. Cool-white fluorescent ceiling light halos (aligned to object-fit: cover)
 * 3. Ceiling projector lens glint, volumetric light cone & subtle flicker onto the screen
 * 4. Sunlit & projector-lit pixel dust motes
 */
(() => {
  const canvas = document.getElementById('bgVfxCanvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  let width = 0;
  let height = 0;

  // Map normalized image coords (0..1) -> viewport coords matching object-fit: cover
  function getCoverMapper() {
    const img = document.querySelector('#bgContainer img.vn-bg-media');
    const natW = (img && img.naturalWidth) ? img.naturalWidth : 16;
    const natH = (img && img.naturalHeight) ? img.naturalHeight : 9;
    const scale = Math.max(width / natW, height / natH);
    const drawW = natW * scale;
    const drawH = natH * scale;
    const offsetX = (width - drawW) * 0.5;
    const offsetY = (height - drawH) * 0.5;
    return {
      x: (u) => offsetX + u * drawW,
      y: (v) => offsetY + v * drawH,
      w: (du) => du * drawW,
      h: (dv) => dv * drawH,
    };
  }

  // Perspective-aligned ceiling fluorescent light panels on classroom.png
  const CEILING_LIGHTS = [
    { u: 0.03, v: 0.02, w: 0.08, h: 0.03, angle: -0.25, strength: 0.85 },
    { u: 0.29, v: 0.21, w: 0.085, h: 0.026, angle: -0.26, strength: 0.90 },
    { u: 0.48, v: 0.11, w: 0.125, h: 0.036, angle: -0.24, strength: 0.95 },
    { u: 0.71, v: 0.19, w: 0.105, h: 0.028, angle: -0.22, strength: 0.92 },
    { u: 0.65, v: 0.32, w: 0.072, h: 0.018, angle: -0.18, strength: 0.75 },
    { u: 0.76, v: 0.32, w: 0.068, h: 0.018, angle: -0.16, strength: 0.75 },
    { u: 0.85, v: 0.26, w: 0.095, h: 0.024, angle: -0.18, strength: 0.85 },
    { u: 0.97, v: 0.09, w: 0.08, h: 0.03, angle: -0.22, strength: 0.85 },
  ];

  const dustMotes = [];
  const MOTE_COUNT = 34;

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width;
    canvas.height = height;
    ctx.imageSmoothingEnabled = false;
  }

  function spawnMote(randomPos = true) {
    // 25% of motes drift in the projector cone; 75% in the sunlit window beams
    const isProjector = Math.random() < 0.25;
    if (isProjector) {
      return {
        kind: 'projector',
        u: 0.31 + Math.random() * 0.18,
        v: 0.34 + Math.random() * 0.18,
        vu: -0.00012 + (Math.random() - 0.5) * 0.00014,
        vv: (Math.random() - 0.5) * 0.00018,
        size: 2,
        alpha: 0.3 + Math.random() * 0.35,
        phase: Math.random() * Math.PI * 2,
        life: randomPos ? Math.random() * 140 : 0,
        maxLife: 160 + Math.random() * 160,
      };
    }

    const progress = randomPos ? Math.random() : Math.random() * 0.25;
    return {
      kind: 'sun',
      u: 0.98 - progress * 0.56 + (Math.random() - 0.5) * 0.16,
      v: 0.36 + progress * 0.56 + (Math.random() - 0.5) * 0.14,
      vu: -0.00014 - Math.random() * 0.00012,
      vv: 0.00008 + (Math.random() - 0.5) * 0.00014,
      size: Math.random() < 0.65 ? 3 : 4,
      alpha: 0.28 + Math.random() * 0.35,
      phase: Math.random() * Math.PI * 2,
      life: 0,
      maxLife: 240 + Math.random() * 260,
    };
  }

  function initMotes() {
    dustMotes.length = 0;
    for (let i = 0; i < MOTE_COUNT; i++) {
      dustMotes.push(spawnMote(true));
    }
  }

  function drawSunbeam(x1, y1, x2, y2, x3, y3, x4, y4, intensity) {
    const grad = ctx.createLinearGradient(x1, y1, (x3 + x4) * 0.5, (y3 + y4) * 0.5);
    grad.addColorStop(0, `rgba(255, 232, 165, ${(0.34 * intensity).toFixed(3)})`);
    grad.addColorStop(0.45, `rgba(255, 214, 125, ${(0.18 * intensity).toFixed(3)})`);
    grad.addColorStop(0.82, `rgba(255, 200, 105, ${(0.07 * intensity).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(255, 195, 95, 0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.lineTo(x4, y4);
    ctx.closePath();
    ctx.fill();
  }

  function drawCeilingLights(m, t) {
    for (let i = 0; i < CEILING_LIGHTS.length; i++) {
      const light = CEILING_LIGHTS[i];
      // Smooth emissive bloom pulse (expanding aura + bright core like pixel lightbulb bloom)
      const wave = 0.5 + 0.5 * Math.sin(t * 2.1 + i * 0.55);
      const intensity = (0.72 + 0.32 * wave) * light.strength;
      const spread = 1.0 + 0.22 * wave;

      const cx = m.x(light.u);
      const cy = m.y(light.v);
      const lw = m.w(light.w);
      const lh = m.h(light.h);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(light.angle);

      // Outer feathered emissive bloom halo
      const haloR = lw * 1.15 * spread;
      ctx.save();
      ctx.scale(1, (lh * 2.6) / lw);
      const haloGrad = ctx.createRadialGradient(0, 0, haloR * 0.08, 0, 0, haloR);
      haloGrad.addColorStop(0, `rgba(255, 250, 220, ${(0.58 * intensity).toFixed(3)})`);
      haloGrad.addColorStop(0.35, `rgba(255, 244, 190, ${(0.32 * intensity).toFixed(3)})`);
      haloGrad.addColorStop(0.7, `rgba(235, 240, 210, ${(0.11 * intensity).toFixed(3)})`);
      haloGrad.addColorStop(1, 'rgba(255, 244, 190, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(0, 0, haloR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Tight incandescent core glow hugging the lamp edges
      ctx.save();
      ctx.filter = `blur(${Math.max(4, Math.round(lh * 0.65))}px)`;
      ctx.fillStyle = `rgba(255, 252, 232, ${(0.48 * intensity).toFixed(3)})`;
      ctx.fillRect(-lw * 0.5, -lh * 0.45, lw, lh * 0.9);
      ctx.restore();

      ctx.restore();
    }
  }

  function drawProjectorLight(m, t) {
    // Noticeable breathing lamp glow + subtle projector shimmer
    const breathe = 0.78 + 0.28 * (0.5 + 0.5 * Math.sin(t * 2.4));
    const flicker = breathe + Math.sin(t * 13.5) * 0.04 + Math.cos(t * 21.0) * 0.02;

    const lensX = m.x(0.498);
    const lensY = m.y(0.342);
    const scrTopX = m.x(0.398);
    const scrTopY = m.y(0.372);
    const scrBotX = m.x(0.398);
    const scrBotY = m.y(0.528);

    // Volumetric bluish-white cone from lens to projector screen
    const coneGrad = ctx.createLinearGradient(lensX, lensY, m.x(0.28), m.y(0.46));
    coneGrad.addColorStop(0, `rgba(225, 246, 255, ${(0.52 * flicker).toFixed(3)})`);
    coneGrad.addColorStop(0.55, `rgba(186, 230, 253, ${(0.22 * flicker).toFixed(3)})`);
    coneGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');

    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(lensX, lensY - m.h(0.01));
    ctx.lineTo(scrTopX, scrTopY);
    ctx.lineTo(m.x(0.265), m.y(0.365));
    ctx.lineTo(m.x(0.265), m.y(0.535));
    ctx.lineTo(scrBotX, scrBotY);
    ctx.lineTo(lensX, lensY + m.h(0.012));
    ctx.closePath();
    ctx.fill();

    // Animated glowing screen bounce on the Fasilkom projection
    const scrCx = m.x(0.335);
    const scrCy = m.y(0.448);
    const scrR = m.w(0.115) * (0.94 + 0.12 * (0.5 + 0.5 * Math.sin(t * 2.4)));
    const scrGrad = ctx.createRadialGradient(scrCx, scrCy, scrR * 0.08, scrCx, scrCy, scrR);
    scrGrad.addColorStop(0, `rgba(220, 245, 255, ${(0.30 * flicker).toFixed(3)})`);
    scrGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx.fillStyle = scrGrad;
    ctx.beginPath();
    ctx.arc(scrCx, scrCy, scrR, 0, Math.PI * 2);
    ctx.fill();

    // Animated breathing lens glint right on the projector nose
    const glintR = m.w(0.032) * (0.85 + 0.3 * (0.5 + 0.5 * Math.sin(t * 2.4)));
    const glintGrad = ctx.createRadialGradient(lensX, lensY, 1, lensX, lensY, glintR);
    glintGrad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(1, 0.95 * flicker).toFixed(3)})`);
    glintGrad.addColorStop(0.38, `rgba(190, 236, 255, ${(0.55 * flicker).toFixed(3)})`);
    glintGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx.fillStyle = glintGrad;
    ctx.beginPath();
    ctx.arc(lensX, lensY, glintR, 0, Math.PI * 2);
    ctx.fill();
  }

  window.addEventListener('resize', () => {
    resize();
    initMotes();
  });

  const startTime = performance.now();

  function render(now) {
    const t = (now - startTime) * 0.001;
    const m = getCoverMapper();

    // Organic cloud & tree-leaf modulation
    const cloudWave = 0.88 + Math.sin(t * 0.55) * 0.1 + Math.sin(t * 1.25) * 0.05;
    const sway1 = Math.sin(t * 0.65) * 18 + Math.sin(t * 1.4) * 6;
    const sway2 = Math.sin(t * 0.65 + 0.9) * 20 + Math.cos(t * 1.15) * 5;
    const swayY = Math.cos(t * 0.5) * 8;

    ctx.clearRect(0, 0, width, height);

    // 1. Ceiling fluorescent light halos
    drawCeilingLights(m, t);

    // 2. Projector lens glint, volumetric cone & screen glow
    drawProjectorLight(m, t);

    // 3. Diagonal window sunlight shafts
    drawSunbeam(
      m.x(0.77), m.y(0.38),
      m.x(0.87), m.y(0.39),
      m.x(0.56) + sway1, m.y(0.96) + swayY,
      m.x(0.36) + sway1 * 0.85, m.y(0.84) + swayY,
      cloudWave
    );

    drawSunbeam(
      m.x(0.92), m.y(0.38),
      m.x(1.02), m.y(0.39),
      m.x(0.78) + sway2, m.y(1.02) + swayY,
      m.x(0.55) + sway2 * 0.9, m.y(0.94) + swayY,
      cloudWave * 1.06
    );

    // 4. Moving warm desk reflection highlight synced with the beams
    const refX = m.x(0.64) + sway1 * 0.7;
    const refY = m.y(0.78) + swayY * 0.6;
    const refGrad = ctx.createRadialGradient(refX, refY, 12, refX, refY, m.w(0.22));
    refGrad.addColorStop(0, `rgba(255, 224, 145, ${(0.2 * cloudWave).toFixed(3)})`);
    refGrad.addColorStop(1, 'rgba(255, 224, 145, 0)');
    ctx.fillStyle = refGrad;
    ctx.fillRect(0, 0, width, height);

    // 5. Crisp pixel dust motes (warm gold in sunbeams, cool white in projector cone)
    for (let i = 0; i < dustMotes.length; i++) {
      const p = dustMotes[i];
      p.u += p.vu;
      p.v += p.vv;
      p.life += 1;

      if (p.life > p.maxLife || p.u < 0.24 || p.v > 1.02 || p.v < 0.25) {
        dustMotes[i] = spawnMote(false);
        continue;
      }

      const fadeIn = Math.min(1, p.life / 40);
      const fadeOut = Math.min(1, (p.maxLife - p.life) / 40);
      const twinkle = 0.65 + 0.35 * Math.sin(t * 2.4 + p.phase);
      const a = p.alpha * fadeIn * fadeOut * twinkle * (p.kind === 'sun' ? cloudWave : 1);

      ctx.fillStyle = p.kind === 'projector'
        ? `rgba(215, 244, 255, ${a.toFixed(3)})`
        : `rgba(255, 240, 185, ${a.toFixed(3)})`;
      ctx.fillRect(Math.round(m.x(p.u)), Math.round(m.y(p.v)), p.size, p.size);
    }

    requestAnimationFrame(render);
  }

  resize();
  initMotes();
  requestAnimationFrame(render);
})();
