export interface AsciiFrameData {
  /** Base64-encoded Uint8Array(cols * rows) of contrast-normalized luminance (0..255). */
  luma: string;
  /** Base64-encoded Uint8Array(cols * rows) of palette indices (0..palette.length - 1). */
  color: string;
}

export interface AsciiAnimationData {
  cols: number;
  rows: number;
  /** Playback interval in milliseconds per frame. */
  frameDelay: number;
  /** Quantized RGB palette shared across all frames. */
  palette: [number, number, number][];
  frames: AsciiFrameData[];
}
