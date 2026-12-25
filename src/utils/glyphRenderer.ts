/**
 * Dibuja miles de letras sueltas en una sola orden a la GPU. Con canvas 2D cada letra es
 * una orden aparte y, a varios cuadros por segundo, eso ocupa buena parte de un núcleo.
 */
export interface GlyphRenderer {
  /** Empieza un cuadro. Las letras que se añadan en la misma tarea se envían juntas al terminarla. */
  begin: (darkMode: boolean) => void;
  add: (
    glyph: number, x: number, y: number, scale: number, bold: boolean,
    r: number, g: number, b: number, alpha: number
  ) => void;
  dispose: () => void;
}

interface GlyphRendererOptions {
  glyphs: string;
  regularFont: string;
  boldFont: string;
  /** Alto de celda en píxeles CSS. */
  cellHeight: number;
  dpr: number;
  capacity: number;
}

// Una fila del atlas por peso, tamaño y cuarto de píxel, que es como el navegador coloca el
// texto. Así cada letra se copia sin estirarla y queda nítida.
const SUBPIXELS = 4;
const SCALE_STEP = 0.04;
const SCALES = 7;
const ROWS = 2 * SCALES * SUBPIXELS;
const STRIDE = 20;

const VERTEX_SHADER = `#version 300 es
in vec4 glyph; // x, y, columna, fila
in vec4 color;
uniform vec2 resolution;
uniform vec2 atlasCells;
uniform float size;
out vec2 uv;
out vec4 tint;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 position = (glyph.xy + corner * size) / resolution;
  gl_Position = vec4(position * vec2(2, -2) + vec2(-1, 1), 0, 1);
  uv = (glyph.zw + corner) / atlasCells;
  tint = color;
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
in vec2 uv;
in vec4 tint;
uniform sampler2D atlas;
out vec4 fragment;
void main() {
  float ink = texture(atlas, uv).a * tint.a;
  fragment = vec4(tint.rgb * ink, ink);
}`;

function createProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX_SHADER],
    [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

// Sin GPU el navegador puede emular WebGL con el procesador, y sale varias veces más caro que el
// canvas 2D. Se averigua en otro canvas: uno que ya abrió WebGL no puede volver a 2D.
let gpuAvailable: boolean | undefined;

function detectGpu() {
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  if (!gl) return false;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
}

/** Devuelve null si no hay WebGL2 con GPU; en ese caso el canvas sigue libre para usarse en 2D. */
export function createGlyphRenderer(
  canvas: HTMLCanvasElement,
  { glyphs, regularFont, boldFont, cellHeight, dpr, capacity }: GlyphRendererOptions
): GlyphRenderer | null {
  gpuAvailable ??= detectGpu();
  if (!gpuAvailable) return null;

  const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'low-power' });
  const program = gl && createProgram(gl);
  const atlas = document.createElement('canvas');
  const ink = atlas.getContext('2d');
  if (!gl || !program || !ink) return null;

  const size = Math.ceil(cellHeight * dpr * 1.5);
  const pad = Math.floor(size / 4);
  const baseline = Math.round(size * 0.72);
  atlas.width = size * glyphs.length;
  atlas.height = size * ROWS;

  // Distancias en píxeles reales desde el centro de la celda hasta donde empieza la letra
  ink.font = regularFont;
  const alphabetic = ink.measureText('@');
  ink.textBaseline = 'middle';
  const left = (alphabetic.width * dpr) / 2;
  const drop = (alphabetic.actualBoundingBoxAscent - ink.measureText('@').actualBoundingBoxAscent) * dpr;

  // El suavizado de las letras depende de si la tinta es clara u oscura
  const paintAtlas = (darkMode: boolean) => {
    ink.setTransform(1, 0, 0, 1, 0, 0);
    ink.clearRect(0, 0, atlas.width, atlas.height);
    ink.textBaseline = 'alphabetic';
    ink.fillStyle = darkMode ? '#ccc' : '#333';
    for (let row = 0; row < ROWS; row++) {
      const step = Math.floor(row / SUBPIXELS);
      const zoom = dpr * (1 + (step % SCALES) * SCALE_STEP);
      const shift = (row % SUBPIXELS) / SUBPIXELS;
      ink.font = step < SCALES ? regularFont : boldFont;
      for (let column = 0; column < glyphs.length; column++) {
        ink.setTransform(zoom, 0, 0, zoom, column * size + pad + shift, row * size + baseline);
        ink.fillText(glyphs[column], 0, 0);
      }
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  };

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  for (const [key, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ]) gl.texParameteri(gl.TEXTURE_2D, key, value);

  const bytes = new Uint8Array(capacity * STRIDE);
  const floats = new Float32Array(bytes.buffer);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, bytes.byteLength, gl.DYNAMIC_DRAW);
  gl.useProgram(program);
  for (const [name, length, type, normalized, offset] of [
    ['glyph', 4, gl.FLOAT, false, 0],
    ['color', 4, gl.UNSIGNED_BYTE, true, 16],
  ] as const) {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, length, type, normalized, STRIDE, offset);
    gl.vertexAttribDivisor(location, 1);
  }
  gl.uniform2f(gl.getUniformLocation(program, 'resolution'), canvas.width, canvas.height);
  gl.uniform2f(gl.getUniformLocation(program, 'atlasCells'), glyphs.length, ROWS);
  gl.uniform1f(gl.getUniformLocation(program, 'size'), size);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  let count = 0;
  let paintedDark: boolean | null = null;

  const flush = () => {
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, bytes, 0, count * STRIDE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  };

  return {
    begin(darkMode) {
      count = 0;
      queueMicrotask(flush);
      if (paintedDark === darkMode) return;
      paintedDark = darkMode;
      paintAtlas(darkMode);
    },
    add(glyph, x, y, scale, bold, r, g, b, alpha) {
      const f = (count * STRIDE) / 4;
      const c = count * STRIDE + 16;
      count += 1;
      const step = Math.min(SCALES - 1, Math.round((scale - 1) / SCALE_STEP));
      const zoom = 1 + step * SCALE_STEP;
      const quarter = Math.floor((x * dpr - left * zoom) * SUBPIXELS + 0.5);
      floats[f] = Math.floor(quarter / SUBPIXELS) - pad;
      floats[f + 1] = Math.floor(y * dpr + drop * zoom + 0.5) - baseline;
      floats[f + 2] = glyph;
      floats[f + 3] = ((bold ? SCALES : 0) + step) * SUBPIXELS + (quarter & (SUBPIXELS - 1));
      bytes[c] = r;
      bytes[c + 1] = g;
      bytes[c + 2] = b;
      bytes[c + 3] = Math.round(alpha * 255);
    },
    dispose() {
      // Si la GPU se reinició, sus objetos ya no existen
      if (!gl.isTexture(texture)) return;
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
