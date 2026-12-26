export const MOTION_LUMA_LEVELS = 101;

export function measureMotionGrade(
  pixels: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
) {
  const waveform = new Uint16Array(width * MOTION_LUMA_LEVELS);
  const rgb = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)] as const;
  let sum = 0;
  for (let index = 0; index < width * height; index++) {
    const offset = index * 4;
    const red = pixels[offset]!;
    const green = pixels[offset + 1]!;
    const blue = pixels[offset + 2]!;
    rgb[0][red]!++;
    rgb[1][green]!++;
    rgb[2][blue]!++;
    const luma = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 2.55;
    sum += luma;
    const row = 100 - Math.min(100, Math.round(luma));
    waveform[row * width + (index % width)]!++;
  }
  return { width, waveform, rgb, average: Math.round((sum * 10) / (width * height)) / 10 };
}

export type MotionGradeSignal = ReturnType<typeof measureMotionGrade>;
