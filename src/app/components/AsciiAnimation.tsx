"use client";
import { createGlyphRenderer } from "@/utils/glyphRenderer";
import React, { useEffect, useMemo, useRef, useState } from "react";
import type { AsciiFrame, AsciiPlayback } from "@/utils/asciiTypes";

interface AsciiAnimationProps {
  darkMode: boolean;
  asciiData?: AsciiPlayback | null;
  hasGif?: boolean;
  postTitle?: string;
}

interface Wave {
  x: number;
  y: number;
  age: number;
  maxRadius: number;
  speed: number;
  sigma: number;
}

// Optical density ramp ordered from lightest to heaviest ink coverage
const ASCII_RAMP = "  .·:;-=+*#%@";
const RAMP_LAST = ASCII_RAMP.length - 1;
const CHAR_ASPECT = 0.56;
const CANVAS_PAD = 42; // Extra room around the grid so repelled glyphs don't clip

const FALLBACK_ART: string[][] = [
  [
    "        .-..-.        ",
    "       /  o o \\       ",
    "      |   >    |      ",
    "      |  ____  |      ",
    "       \\______/       ",
    "         |  |         ",
    "     ____|  |____     ",
    "    /    |__|    \\    ",
    "         d  b         ",
  ],
  [
    "        .-..-.        ",
    "       /  - - \\       ",
    "      |   >    |      ",
    "      |  ____  |      ",
    "       \\______/       ",
    "         |  |         ",
    "     ____|  |____     ",
    "    /    |__|    \\    ",
    "         d  b         ",
  ],
];

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) * 0.5;

  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

/**
 * Harmonize raw GIF palette colors for high-contrast editorial legibility
 * on both light paper (#f8fafc) and dark charcoal (#1a1a1a), returning
 * [r, g, b, saturation] so saturated light hues (e.g. yellow) stay visible on paper.
 */
function buildThemePalette(
  palette: [number, number, number][],
  darkMode: boolean
): [number, number, number, number][] {
  return palette.map(([r, g, b]) => {
    const [h, s, l] = rgbToHsl(r, g, b);
    if (darkMode) {
      const nextS = Math.min(0.9, s * 0.95);
      const nextL = 0.48 + l * 0.44;
      const [nr, ng, nb] = hslToRgb(h, nextS, nextL);
      return [nr, ng, nb, s];
    }
    // Keep hues rich and readable as tinted ink on #f8fafc paper
    const nextS = Math.min(0.92, s * 1.05);
    const nextL = 0.14 + l * 0.36;
    const [nr, ng, nb] = hslToRgb(h, nextS, nextL);
    return [nr, ng, nb, s];
  });
}

function buildFallbackData(): {
  cols: number;
  rows: number;
  frameDelay: number;
  palette: [number, number, number][];
  frames: AsciiFrame[];
} {
  const rows = FALLBACK_ART[0].length;
  const cols = FALLBACK_ART[0][0].length;
  const frames: AsciiFrame[] = FALLBACK_ART.map((lines) => {
    const luma = new Uint8Array(cols * rows);
    const color = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const ch = lines[r][c] ?? " ";
        luma[r * cols + c] = ch === " " ? 255 : 40;
        color[r * cols + c] = 0;
      }
    }
    return { luma, color };
  });
  return {
    cols,
    rows,
    frameDelay: 420,
    palette: [[36, 36, 40]],
    frames,
  };
}

const AsciiAnimation: React.FC<AsciiAnimationProps> = ({
  darkMode,
  asciiData,
  hasGif = false,
  postTitle,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [contextRestores, setContextRestores] = useState(0);
  const darkModeRef = useRef(darkMode);
  darkModeRef.current = darkMode;
  const redrawRef = useRef<(() => void) | null>(null);

  const waitingForGif = hasGif && asciiData === undefined;

  const decoded = useMemo(() => {
    if (waitingForGif) return null;
    if (!asciiData || asciiData.frames.length === 0) {
      return buildFallbackData();
    }
    return asciiData;
  }, [asciiData, waitingForGif]);

  // La GPU puede reiniciarse (al suspender el equipo, por ejemplo): se vuelve a preparar el canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const allowRestore = (event: Event) => event.preventDefault();
    const handleRestored = () => setContextRestores((restores) => restores + 1);
    canvas.addEventListener("webglcontextlost", allowRestore);
    canvas.addEventListener("webglcontextrestored", handleRestored);
    return () => {
      canvas.removeEventListener("webglcontextlost", allowRestore);
      canvas.removeEventListener("webglcontextrestored", handleRestored);
      // El navegador admite unos 16 contextos vivos: se suelta al cerrar el post, no al reusar el canvas
      window.setTimeout(() => {
        if (canvas.isConnected) return;
        canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
      });
    };
  }, []);

  const themePaletteRef = useRef<[number, number, number, number][]>([]);
  useEffect(() => {
    if (!decoded) return;
    themePaletteRef.current = buildThemePalette(decoded.palette, darkMode);
    redrawRef.current?.();
  }, [decoded, darkMode]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const measure = () => {
      const rect = stage.getBoundingClientRect();
      setStageSize({ width: rect.width, height: rect.height });
    };
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !decoded || stageSize.width < 80 || stageSize.height < 80) return;

    const { cols, rows, frameDelay, frames } = decoded;
    const count = cols * rows;

    // Fit the ASCII grid cleanly inside the available left-side stage
    const maxGridW = Math.max(180, stageSize.width - CANVAS_PAD * 2);
    const maxGridH = Math.max(120, stageSize.height - CANVAS_PAD * 2);
    const gridAspect = (cols * CHAR_ASPECT) / rows;

    let gridW = maxGridW;
    let gridH = gridW / gridAspect;
    if (gridH > maxGridH) {
      gridH = maxGridH;
      gridW = gridH * gridAspect;
    }

    const cellW = gridW / cols;
    const cellH = gridH / rows;
    const fontSize = Math.max(6.5, cellH * 0.94);

    const canvasW = Math.ceil(gridW + CANVAS_PAD * 2);
    const canvasH = Math.ceil(gridH + CANVAS_PAD * 2);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(canvasW * dpr);
    canvas.height = Math.round(canvasH * dpr);
    canvas.style.width = `${canvasW}px`;
    canvas.style.height = `${canvasH}px`;

    const baseFont = `500 ${fontSize.toFixed(2)}px "Geist Mono", "JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`;
    const boldFont = `700 ${fontSize.toFixed(2)}px "Geist Mono", "JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`;

    const glyphs = createGlyphRenderer(canvas, {
      glyphs: ASCII_RAMP,
      regularFont: baseFont,
      boldFont,
      cellHeight: cellH,
      dpr,
      capacity: count,
    });
    const ctx = glyphs ? null : canvas.getContext("2d");
    if (!glyphs && !ctx) return;

    // Precompute rest positions for every cell
    const baseX = new Float32Array(count);
    const baseY = new Float32Array(count);
    for (let r = 0; r < rows; r++) {
      const y = CANVAS_PAD + (r + 0.5) * cellH;
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        baseX[idx] = CANVAS_PAD + (c + 0.5) * cellW;
        baseY[idx] = y;
      }
    }

    // Per-cell spring physics state (typed arrays = zero per-frame allocations)
    const ox = new Float32Array(count);
    const oy = new Float32Array(count);
    const vx = new Float32Array(count);
    const vy = new Float32Array(count);
    const energy = new Float32Array(count);
    const waveCrest = new Float32Array(count);

    // Interactive pointer & wave state
    let pointerActive = false;
    let targetMouseX = -9999;
    let targetMouseY = -9999;
    let mouseX = -9999;
    let mouseY = -9999;
    let mouseVx = 0;
    let mouseVy = 0;
    let pointerStrength = 0;
    const waves: Wave[] = [];
    let settled = true;

    const magnetRadius = Math.max(88, Math.min(132, gridW * 0.25));
    const magnetRadiusSq = magnetRadius * magnetRadius;
    // Keep max push <= 0.27 * magnetRadius so displaced glyphs compress smoothly without piling up
    const maxPush = magnetRadius * 0.26;
    const springK = 220;
    const springDamping = 17.5;

    const toLocalCoords = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: clientX - rect.left,
        y: clientY - rect.top,
      };
    };

    const handlePointerEnter = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const p = toLocalCoords(e.clientX, e.clientY);
      targetMouseX = p.x;
      targetMouseY = p.y;
      mouseX = p.x;
      mouseY = p.y;
      mouseVx = 0;
      mouseVy = 0;
      pointerActive = true;
      disturb();
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const p = toLocalCoords(e.clientX, e.clientY);
      if (!pointerActive) {
        mouseX = p.x;
        mouseY = p.y;
        pointerActive = true;
      }
      targetMouseX = p.x;
      targetMouseY = p.y;
      disturb();
    };

    const handlePointerLeave = () => {
      pointerActive = false;
      mouseVx = 0;
      mouseVy = 0;
      disturb();
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType !== "touch") return;
      const p = toLocalCoords(e.clientX, e.clientY);
      const maxR = Math.hypot(gridW, gridH) + 64;
      waves.push({
        x: p.x,
        y: p.y,
        age: 0,
        maxRadius: maxR,
        speed: Math.max(360, gridW * 0.96),
        sigma: Math.max(26, gridW * 0.072),
      });
      if (waves.length > 6) waves.shift();
      disturb();
    };

    canvas.addEventListener("pointerenter", handlePointerEnter);
    canvas.addEventListener("pointermove", handlePointerMove);
    canvas.addEventListener("pointerleave", handlePointerLeave);
    canvas.addEventListener("pointerdown", handlePointerDown);

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    let frameIdx = 0;
    let frameAcc = 0;
    let lastTs = 0;
    let rafId = 0;
    let sleepId = 0;
    let needsDraw = true;

    function wake() {
      window.clearTimeout(sleepId);
      if (!rafId) rafId = requestAnimationFrame(tick);
    }

    function disturb() {
      settled = false;
      wake();
    }

    // Con los resortes quietos (también bajo un puntero que no se mueve) cada refresco pinta
    // lo mismo hasta el siguiente cuadro del GIF: se duerme hasta entonces.
    const sleepUntilNextFrame = (delay: number) => {
      if (frames.length < 2) return;
      sleepId = window.setTimeout(wake, delay - frameAcc - 12);
    };

    const tick = (ts: number) => {
      rafId = 0;
      if (document.hidden) {
        rafId = requestAnimationFrame(tick);
        lastTs = ts;
        return;
      }

      if (!lastTs) lastTs = ts;
      const rawDt = (ts - lastTs) / 1000;
      lastTs = ts;
      const dt = Math.min(rawDt, 0.033);
      const reducedMotion = reducedMotionQuery.matches;
      const effectiveDelay = reducedMotion ? Math.max(frameDelay * 2.5, 220) : frameDelay;

      // Advance GIF frame
      if (frames.length > 1) {
        frameAcc += Math.min(rawDt * 1000, effectiveDelay * 2);
        while (frameAcc >= effectiveDelay) {
          frameIdx = (frameIdx + 1) % frames.length;
          frameAcc -= effectiveDelay;
          needsDraw = true;
        }
      }

      const resting = settled;
      if (!resting) needsDraw = true;
      if (!needsDraw) {
        sleepUntilNextFrame(effectiveDelay);
        return;
      }
      needsDraw = false;

      // Smooth pointer tracking and velocity for fluid magnetic wake
      const prevMx = mouseX;
      const prevMy = mouseY;
      const followRate = 1 - Math.exp(-26 * dt);
      if (pointerActive) {
        mouseX += (targetMouseX - mouseX) * followRate;
        mouseY += (targetMouseY - mouseY) * followRate;
        if (dt > 0.0001) {
          const instVx = (mouseX - prevMx) / dt;
          const instVy = (mouseY - prevMy) / dt;
          mouseVx = mouseVx * 0.72 + Math.max(-900, Math.min(900, instVx)) * 0.28;
          mouseVy = mouseVy * 0.72 + Math.max(-900, Math.min(900, instVy)) * 0.28;
        }
        pointerStrength = Math.min(1, pointerStrength + dt * 10);
      } else {
        pointerStrength = Math.max(0, pointerStrength - dt * 7);
        mouseVx *= 0.85;
        mouseVy *= 0.85;
      }

      // Advance active click waves
      for (let w = waves.length - 1; w >= 0; w--) {
        waves[w].age += dt;
        if (waves[w].age * waves[w].speed > waves[w].maxRadius + waves[w].sigma * 2.5) {
          waves.splice(w, 1);
        }
      }

      // Update per-cell spring & force simulation
      const hasWaves = waves.length > 0;
      const energyDecay = Math.exp(-9 * dt);
      let restless = false;

      for (let i = 0; i < count && !resting; i++) {
        let fx = 0;
        let fy = 0;
        let nextEnergy = energy[i] * energyDecay;
        let crest = 0;

        // 1. Magnetic hover repulsion
        if (!reducedMotion && pointerStrength > 0.005) {
          const bx = baseX[i] + ox[i] * 0.22;
          const by = baseY[i] + oy[i] * 0.22;
          const dx = bx - mouseX;
          const dy = by - mouseY;
          const distSq = dx * dx + dy * dy;

          if (distSq < magnetRadiusSq) {
            const dist = Math.sqrt(distSq) || 0.001;
            const norm = 1 - dist / magnetRadius;
            // Smooth falloff without caustic bunching
            const profile = Math.pow(norm, 1.55);
            const forceMag = profile * maxPush * springK * pointerStrength;
            const invDist = 1 / dist;
            fx += dx * invDist * forceMag;
            fy += dy * invDist * forceMag;

            // Subtle directional wake when swiping fast across the canvas
            fx += mouseVx * profile * 1.6 * pointerStrength;
            fy += mouseVy * profile * 1.6 * pointerStrength;

            const magGlow = profile * 0.45 * pointerStrength;
            if (magGlow > nextEnergy) nextEnergy = magGlow;
          }
        }

        // 2. Expanding radial click waves
        if (hasWaves) {
          for (let w = 0; w < waves.length; w++) {
            const wave = waves[w];
            const radius = wave.age * wave.speed;
            const dx = baseX[i] - wave.x;
            const dy = baseY[i] - wave.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 0.001;
            const delta = dist - radius;
            const sigma = wave.sigma;

            if (Math.abs(delta) < sigma * 3) {
              const gauss = Math.exp(-(delta * delta) / (2 * sigma * sigma));
              const progress = radius / wave.maxRadius;
              const decay = Math.pow(Math.max(0, 1 - progress), 0.72);
              const amp = gauss * decay;

              if (amp > 0.008) {
                if (!reducedMotion) {
                  // Smooth fluid ripple: gentle outward surge on crest, subtle recoil behind
                  const phase = Math.cos((delta / sigma) * 1.15);
                  const push = amp * phase * maxPush * springK * 0.62;
                  const invDist = 1 / dist;
                  fx += dx * invDist * push;
                  fy += dy * invDist * push;
                }
                const waveGlow = amp * 0.95;
                if (waveGlow > nextEnergy) nextEnergy = waveGlow;
                if (amp > crest) crest = amp;
              }
            }
          }
        }

        nextEnergy = Math.min(1.25, nextEnergy);
        if (Math.abs(nextEnergy - energy[i]) > 0.0005) restless = true;
        energy[i] = nextEnergy;
        waveCrest[i] = crest;

        if (!reducedMotion) {
          // Restoring spring + damping
          const ax = fx - springK * ox[i] - springDamping * vx[i];
          const ay = fy - springK * oy[i] - springDamping * vy[i];
          if (Math.abs(ax) > 2 || Math.abs(ay) > 2 || Math.abs(vx[i]) > 0.2 || Math.abs(vy[i]) > 0.2) restless = true;
          vx[i] += ax * dt;
          vy[i] += ay * dt;
          ox[i] += vx[i] * dt;
          oy[i] += vy[i] * dt;

          // Hard safety clamp on displacement
          const dispSq = ox[i] * ox[i] + oy[i] * oy[i];
          const limit = maxPush * 1.35;
          if (dispSq > limit * limit) {
            const scale = limit / Math.sqrt(dispSq);
            ox[i] *= scale;
            oy[i] *= scale;
          }
        } else {
          ox[i] = 0;
          oy[i] = 0;
          vx[i] = 0;
          vy[i] = 0;
        }
      }

      if (!resting) {
        const pointerStill = pointerActive
          ? pointerStrength === 1 && Math.hypot(targetMouseX - mouseX, targetMouseY - mouseY) < 0.05
          : pointerStrength === 0;
        settled = !restless && pointerStill && !hasWaves;
      }
      if (settled && !resting && !pointerActive) {
        for (const state of [ox, oy, vx, vy, energy, waveCrest]) state.fill(0);
      }

      // Render crisp ASCII grid
      const isDark = darkModeRef.current;
      const palette = themePaletteRef.current;
      const currentFrame = frames[frameIdx];
      const lumaArr = currentFrame.luma;
      const colorArr = currentFrame.color;

      glyphs?.begin(isDark);
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, canvasW, canvasH);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = baseFont;
      }

      const highlightR = isDark ? 255 : 15;
      const highlightG = isDark ? 255 : 23;
      const highlightB = isDark ? 255 : 42;

      for (let i = 0; i < count; i++) {
        const rawLuma = lumaArr[i] / 255;
        const pal = palette[colorArr[i]] ?? (isDark ? [232, 232, 236, 0] : [34, 34, 40, 0]);
        // In light mode, saturated bright hues (like yellow) still carry visual ink weight
        const density = isDark
          ? rawLuma
          : Math.min(1, Math.max(1 - rawLuma, pal[3] * 0.56));
        const e = energy[i];
        const crest = waveCrest[i];

        // Lift glyph density slightly on wave crests so ripples travel clearly across quiet areas
        const boostedDensity = Math.min(1, density + crest * 0.22 + e * 0.06);
        const charIndex = Math.round(boostedDensity * RAMP_LAST);
        const ch = ASCII_RAMP[charIndex];
        if (ch === " ") continue;

        // Blend toward crisp high-contrast highlight on active wave crests & magnetic rim
        const glint = Math.min(0.5, crest * 0.45 + e * 0.14);
        const cr = Math.round(pal[0] + (highlightR - pal[0]) * glint);
        const cg = Math.round(pal[1] + (highlightG - pal[1]) * glint);
        const cb = Math.round(pal[2] + (highlightB - pal[2]) * glint);

        const alpha = Math.min(
          1,
          0.22 + Math.pow(boostedDensity, 0.72) * 0.78 + crest * 0.18
        );

        const drawX = baseX[i] + ox[i];
        const drawY = baseY[i] + oy[i];
        const energized = e > 0.12 && !reducedMotion;
        const scale = energized ? 1 + Math.min(0.24, e * 0.12 + crest * 0.18) : 1;
        glyphs?.add(charIndex, drawX, drawY, scale, energized && crest > 0.42, cr, cg, cb, alpha);
        if (!ctx) continue;

        ctx.fillStyle = `rgba(${cr},${cg},${cb},${alpha.toFixed(2)})`;
        if (energized) {
          ctx.save();
          ctx.translate(drawX, drawY);
          ctx.scale(scale, scale);
          if (crest > 0.42) ctx.font = boldFont;
          ctx.fillText(ch, 0, 0);
          ctx.restore();
        } else {
          ctx.fillText(ch, drawX, drawY);
        }
      }

      if (resting) sleepUntilNextFrame(effectiveDelay);
      else rafId = requestAnimationFrame(tick);
    };

    redrawRef.current = () => {
      needsDraw = true;
      wake();
    };
    wake();

    return () => {
      redrawRef.current = null;
      window.clearTimeout(sleepId);
      cancelAnimationFrame(rafId);
      canvas.removeEventListener("pointerenter", handlePointerEnter);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerleave", handlePointerLeave);
      canvas.removeEventListener("pointerdown", handlePointerDown);
      glyphs?.dispose();
    };
  }, [decoded, stageSize.width, stageSize.height, contextRestores]);

  return (
    <div
      ref={stageRef}
      className="ascii-stage"
      data-ready={!waitingForGif && decoded !== null}
      aria-label={postTitle ? `Animación ASCII de ${postTitle}` : "Animación ASCII interactiva"}
    >
      <canvas
        ref={canvasRef}
        className="ascii-canvas"
      />
    </div>
  );
};

export default AsciiAnimation;
