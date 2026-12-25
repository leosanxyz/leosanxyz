import type { AsciiPlayback } from './asciiTypes';

const FRAMES_KEY = '"frames":[';

function decodeBase64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Lee la animación mientras llega. Se entrega con sus dos primeros cuadros y `frames`
 * sigue creciendo en segundo plano, así la reproducción no espera la descarga completa.
 */
export async function readAsciiAnimation(
  response: Response,
  onInterrupted: () => void
): Promise<AsciiPlayback | null> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  const state: { text: string; playback: AsciiPlayback | null } = { text: '', playback: null };

  const readChunk = async () => {
    const { value, done } = await reader.read();
    state.text += decoder.decode(value, { stream: !done });

    if (!state.playback) {
      const framesStart = state.text.indexOf(FRAMES_KEY) + FRAMES_KEY.length;
      if (framesStart < FRAMES_KEY.length) return done;
      state.playback = JSON.parse(`${state.text.slice(0, framesStart)}]}}`).ascii as AsciiPlayback;
      state.text = state.text.slice(framesStart);
    }

    // El base64 no lleva llaves: cada «}» cierra un cuadro, hasta el «]» que cierra la lista.
    let end: number;
    while (!state.text.startsWith(']') && (end = state.text.indexOf('}')) >= 0) {
      const frame = JSON.parse(state.text.slice(state.text.indexOf('{'), end + 1));
      state.playback.frames.push({
        luma: decodeBase64ToBytes(frame.luma),
        color: decodeBase64ToBytes(frame.color),
      });
      state.text = state.text.slice(end + 1);
    }
    return done;
  };

  let done = false;
  while (!done && (state.playback?.frames.length ?? 0) < 2) done = await readChunk();
  if (!done) {
    void (async () => {
      while (!(await readChunk()));
    })().catch(onInterrupted);
  }
  return state.playback;
}
