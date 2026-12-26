/** Runs unchanged in the desktop preview and the isolated Chromium export worker. */
export function createMotionGradeRenderer(canvas) {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) throw new Error("WebGL2 is unavailable for Motion grading.");
  const vertexSource = `#version 300 es
  out vec2 uv;
  void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    uv = p;
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  }`;
  const fragmentSource = `#version 300 es
  precision highp float;
  precision highp int;
  uniform sampler2D source;
  uniform sampler2D curveLut;
  uniform bool hasCurves;
  uniform float v[40];
  uniform bool flipped;
  uniform bool passthrough;
  uniform uint frameIndex;
  in vec2 uv;
  out vec4 pixel;
  const vec3 weights = vec3(0.2126, 0.7152, 0.0722);
  const float centers[8] = float[8](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 275.0, 320.0);
  vec3 sampleHue(vec3 c) {
    float lo = min(min(c.r, c.g), c.b), hi = max(max(c.r, c.g), c.b);
    float d = hi - lo, l = (lo + hi) * 0.5;
    if (d < 0.0001) return vec3(0.0, 0.0, l);
    float h = hi == c.r ? (c.g - c.b) / d : hi == c.g ? 2.0 + (c.b - c.r) / d : 4.0 + (c.r - c.g) / d;
    return vec3(fract(h / 6.0 + 1.0), d / max(0.0001, 1.0 - abs(2.0 * l - 1.0)), l);
  }
  vec3 fromHue(vec3 hsl) {
    vec3 base = clamp(abs(fract(hsl.x + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
    return hsl.z + hsl.y * (1.0 - abs(2.0 * hsl.z - 1.0)) * (base - 0.5);
  }
  vec3 neighbors(vec2 p, vec2 texel) {
    return 0.25 * (texture(source, p + vec2(texel.x, 0.0)).rgb
      + texture(source, p - vec2(texel.x, 0.0)).rgb
      + texture(source, p + vec2(0.0, texel.y)).rgb
      + texture(source, p - vec2(0.0, texel.y)).rgb);
  }
  vec4 curveAt(float x) {
    int last = textureSize(curveLut, 0).x - 1;
    float position = clamp(x, 0.0, 1.0) * float(last);
    int left = int(position);
    return mix(texelFetch(curveLut, ivec2(left, 0), 0),
      texelFetch(curveLut, ivec2(min(last, left + 1), 0), 0), fract(position));
  }
  void main() {
    vec2 p = vec2(uv.x, flipped ? 1.0 - uv.y : uv.y);
    vec3 original = texture(source, p).rgb;
    if (passthrough) { pixel = vec4(original, 1.0); return; }
    vec3 c = original;
    float y = dot(c, weights);
    c = (mix(vec3(y), c, v[9]) - 0.5) * v[1] + 0.5 + v[0] * 0.3;
    float warm = v[7] * 0.15, tint = v[8] * 0.12;
    c += vec3(warm + tint * 0.4, warm * 0.16 - tint, -warm + tint * 0.4);
    float mid = 4.0 * y * (1.0 - y);
    c += v[2] * smoothstep(0.42, 0.9, y) * 0.23 + v[3] * (1.0 - smoothstep(0.08, 0.55, y)) * 0.23;
    c += v[4] * smoothstep(0.7, 1.0, y) * 0.22 + v[5] * (1.0 - smoothstep(0.0, 0.3, y)) * 0.22 + v[6] * mid * 0.16;
    vec3 hsl = sampleHue(clamp(c, 0.0, 1.0));
    vec3 shift = vec3(0.0);
    float total = 0.0;
    for (int i = 0; i < 8; i++) {
      float distance = abs(hsl.x * 360.0 - centers[i]);
      float influence = 1.0 - smoothstep(0.0, 48.0, min(distance, 360.0 - distance));
      shift += vec3(v[16 + i * 3], v[17 + i * 3], v[18 + i * 3]) * influence;
      total += influence;
    }
    shift *= smoothstep(0.015, 0.12, hsl.y) / max(total, 1.0);
    if (any(notEqual(shift, vec3(0.0))) || v[10] != 0.0) {
      hsl.x = fract(hsl.x + shift.x * 0.5 + 1.0);
      hsl.y = clamp(hsl.y + (v[10] * (1.0 - hsl.y) * 0.7 + shift.y) * hsl.y, 0.0, 1.0);
      hsl.z = clamp(hsl.z + shift.z * 0.45, 0.0, 1.0);
      c = fromHue(hsl);
    }
    if (hasCurves) {
      c = clamp(c, 0.0, 1.0);
      float luma = dot(c, weights);
      c = clamp(c + curveAt(luma).r - luma, 0.0, 1.0);
      c = vec3(curveAt(c.r).g, curveAt(c.g).b, curveAt(c.b).a);
    }
    vec2 texel = 1.0 / vec2(textureSize(source, 0));
    if (v[11] != 0.0) c += (original - neighbors(p, texel)) * (v[11] * 1.4);
    if (v[12] != 0.0) c += (original - neighbors(p, texel * 5.0)) * (v[12] * mid * 1.1);
    c = mix(c, vec3(0.13) + c * 0.73, v[14]);
    c *= 1.0 - 0.75 * v[15] * smoothstep(0.2, 0.72, length(p - 0.5));
    if (v[13] != 0.0) {
      uvec2 at = uvec2(p * vec2(textureSize(source, 0)));
      uint noise = at.x * 747796405u + at.y * 2891336453u + frameIndex * 277803737u;
      noise = ((noise >> ((noise >> 28u) + 4u)) ^ noise) * 277803737u;
      c += (float((noise >> 22u) ^ noise) / 4294967295.0 - 0.5) * v[13] * 0.22;
    }
    pixel = vec4(clamp(c, 0.0, 1.0), 1.0);
  }`;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? "Motion color shader failed.");
    }
    return shader;
  }
  const program = gl.createProgram();
  const vertex = compile(gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) ?? "Motion color shader failed.");
  const params = gl.getUniformLocation(program, "v[0]");
  const flipped = gl.getUniformLocation(program, "flipped");
  const passthrough = gl.getUniformLocation(program, "passthrough");
  const frameIndex = gl.getUniformLocation(program, "frameIndex");
  const hasCurves = gl.getUniformLocation(program, "hasCurves");
  const curveTexture = gl.createTexture();
  const textures = [gl.createTexture(), gl.createTexture(), gl.createTexture()];
  const framebuffer = gl.createFramebuffer();
  let lastCurves = null;
  let width = 0;
  let height = 0;
  gl.useProgram(program);
  gl.uniform1i(gl.getUniformLocation(program, "curveLut"), 1);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, curveTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, 1, 0, gl.RGBA, gl.FLOAT, null);
  gl.activeTexture(gl.TEXTURE0);
  for (const texture of textures) {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  return {
    draw(source, w, h, grades, frame, display) {
      if (w !== width || h !== height) {
        canvas.width = width = w;
        canvas.height = height = h;
        for (const texture of textures.slice(1)) {
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        }
      }
      gl.viewport(0, 0, w, h);
      gl.useProgram(program);
      gl.bindTexture(gl.TEXTURE_2D, textures[0]);
      if (source instanceof Uint8Array)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.uniform1ui(frameIndex, frame);
      const count = Math.max(1, grades.length);
      for (let index = 0; index < count; index++) {
        const last = index === count - 1;
        gl.bindFramebuffer(gl.FRAMEBUFFER, last ? null : framebuffer);
        if (!last)
          gl.framebufferTexture2D(
            gl.FRAMEBUFFER,
            gl.COLOR_ATTACHMENT0,
            gl.TEXTURE_2D,
            textures[1 + (index % 2)],
            0,
          );
        gl.bindTexture(gl.TEXTURE_2D, textures[index ? 1 + ((index - 1) % 2) : 0]);
        gl.uniform1i(flipped, Number(last && display));
        const grade = grades[index];
        gl.uniform1i(passthrough, Number(!grade));
        gl.uniform1i(hasCurves, Number(Boolean(grade?.curves)));
        if (grade) gl.uniform1fv(params, grade.values);
        if (grade?.curves && grade.curves !== lastCurves) {
          lastCurves = grade.curves;
          gl.activeTexture(gl.TEXTURE1);
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA32F,
            lastCurves.length / 4,
            1,
            0,
            gl.RGBA,
            gl.FLOAT,
            lastCurves,
          );
          gl.activeTexture(gl.TEXTURE0);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    },
    read(output) {
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, output);
    },
    dispose() {
      for (const texture of textures) gl.deleteTexture(texture);
      gl.deleteTexture(curveTexture);
      gl.deleteFramebuffer(framebuffer);
      gl.deleteProgram(program);
    },
  };
}
