export function createMotionGradeRenderer(canvas: object): {
  draw(
    source: object | Uint8Array,
    width: number,
    height: number,
    grades: readonly { readonly values: Float32Array; readonly curves: Float32Array | null }[],
    frame: number,
    display: boolean,
  ): void;
  read(output: Uint8Array): void;
  dispose(): void;
};
