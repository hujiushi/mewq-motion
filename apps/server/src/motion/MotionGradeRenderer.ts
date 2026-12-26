// @effect-diagnostics nodeBuiltinImport:off -- The loopback bridge streams bounded raw frames to FFmpeg.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeHttp from "node:http";
import * as NodeModule from "node:module";
import * as NodeWS from "@effect/platform-node/NodeWS";
import { MOTION_FPS, MOTION_GRADE_PARAMETERS } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import {
  MOTION_CURVE_LUT_SIZE,
  motionGradeStackAtFrame,
  packMotionGradeStack,
  type MotionGradeRange,
  type MotionGradeValues,
} from "@t3tools/shared/motionEffects";
import { createMotionGradeRenderer } from "@t3tools/shared/motionGradeRenderer";
import type { Page } from "playwright-core";
import { bundledMotionTools, motionToolExecutable } from "./MotionToolchain.ts";

const requirePlaywright = NodeModule.createRequire(import.meta.url);
const shaderSource = createMotionGradeRenderer.toString();
const gradeValueCount = MOTION_GRADE_PARAMETERS.length;
const curveValueCount = MOTION_CURVE_LUT_SIZE * 4;

function packGradeFrameHeader(grades: ReturnType<typeof packMotionGradeStack>) {
  const slots = grades.reduce(
    (total, { values, curves }) => total + 1 + values.length + (curves?.length ?? 0),
    1,
  );
  const header = Buffer.alloc(slots * 4);
  const floats = new Float32Array(header.buffer);
  header.writeUInt32LE(grades.length);
  let offset = 1;
  for (const { values, curves } of grades) {
    header.writeUInt32LE(Number(Boolean(curves)), offset++ * 4);
    floats.set(values, offset);
    offset += values.length;
    if (curves) {
      floats.set(curves, offset);
      offset += curves.length;
    }
  }
  return header;
}

interface GradingRequest {
  inputPath: string;
  outputPath: string;
  inFrame: number;
  frameCount: number;
  width: number;
  height: number;
  clipStartFrame: number;
  videoFilters: string;
  grade?: MotionGradeValues | undefined;
  adjustments?: readonly MotionGradeRange[] | undefined;
  signal?: AbortSignal | undefined;
  onFrame?: ((completedFrames: number) => void) | undefined;
}

function startFfmpeg(args: string[]) {
  const process = NodeChildProcess.spawn(
    motionToolExecutable("ffmpeg"),
    ["-hide_banner", "-loglevel", "error", "-nostdin", ...args],
    {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  let error = "";
  process.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    error = (error + chunk).slice(-8000);
  });
  process.stdin.on("error", () => {});
  const result = new Promise<void>((resolve, reject) => {
    process.once("error", reject);
    process.once("close", (code) =>
      code === 0 ? resolve() : reject(new Error(error || "FFmpeg grading failed.")),
    );
  });
  void result.catch(() => {});
  return {
    process,
    result,
    stop() {
      process.kill();
      process.stdin.destroy();
      // The decoder's paused rawvideo iterator can keep the process close event pending.
      process.stdout.destroy();
    },
  };
}

async function launchBrowser(args: string[]) {
  const { chromium } = requirePlaywright("playwright-core") as typeof import("playwright-core");
  const launchOptions = { headless: true, args };
  const executablePath = bundledMotionTools().chromium;
  if (executablePath) return chromium.launch({ ...launchOptions, executablePath });
  return chromium.launch(launchOptions).catch(async (error: unknown) => {
    if (!(error instanceof Error) || !error.message.includes("Executable doesn't exist"))
      throw error;
    for (const channel of ["chrome", "msedge"]) {
      try {
        return await chromium.launch({ ...launchOptions, channel });
      } catch (cause) {
        if (!(cause instanceof Error) || !cause.message.includes("is not found")) throw cause;
      }
    }
    throw new Error("Graded export needs Chromium, Google Chrome, or Microsoft Edge.");
  });
}

async function launchGradeContext(args: string[], verifyHardware: boolean) {
  const browser = await launchBrowser(args);
  try {
    const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
    const page = await context.newPage();
    if (verifyHardware) {
      const usable = await page.evaluate(() => {
        const scope = globalThis as unknown as {
          document: { createElement(tag: string): { getContext(type: string): object | null } };
        };
        return scope.document.createElement("canvas").getContext("webgl2") !== null;
      });
      if (!usable) throw new Error("Hardware WebGL2 is unavailable for Motion grading.");
    }
    return { browser, page };
  } catch (error) {
    await browser.close().catch(() => undefined);
    throw error;
  }
}

async function launchGradeBrowser() {
  if (HostProcess.Platform.defaultValue() === "win32") {
    const hardware = await launchGradeContext(
      ["--use-gl=angle", "--use-angle=d3d11", "--disable-software-rasterizer"],
      true,
    ).catch(() => null);
    if (hardware) return hardware;
  }
  return launchGradeContext(
    ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    false,
  );
}

export function createMotionGradeSession() {
  let browser: ReturnType<typeof launchGradeBrowser> | undefined;
  return {
    async grade(request: GradingRequest) {
      request.signal?.throwIfAborted();
      const { page } = await (browser ??= launchGradeBrowser());
      await gradeMotionClip(request, page);
    },
    async [Symbol.asyncDispose]() {
      await browser?.then(({ browser }) => browser.close()).catch(() => undefined);
    },
  };
}

async function gradeMotionClip(request: GradingRequest, page: Page) {
  request.signal?.throwIfAborted();
  const w = request.width;
  const h = request.height;
  const frameBytes = w * h * 4;
  const frames = request.frameCount;
  const decoder = startFfmpeg([
    "-i",
    request.inputPath,
    "-an",
    "-vf",
    [
      `trim=start_frame=${request.inFrame}:end_frame=${request.inFrame + frames}`,
      "setpts=PTS-STARTPTS",
      request.videoFilters,
      "format=rgba",
    ]
      .filter(Boolean)
      .join(","),
    "-frames:v",
    String(frames),
    "-threads",
    "1",
    "-pix_fmt",
    "rgba",
    "-f",
    "rawvideo",
    "pipe:1",
  ]);
  const encoder = startFfmpeg([
    "-f",
    "rawvideo",
    "-pixel_format",
    "rgba",
    "-video_size",
    `${w}x${h}`,
    "-framerate",
    String(MOTION_FPS),
    "-i",
    "pipe:0",
    "-an",
    "-c:v",
    "ffv1",
    "-pix_fmt",
    "bgr0",
    request.outputPath,
  ]);
  encoder.process.stdout.resume();
  const stream = decoder.process.stdout[Symbol.asyncIterator]();
  let carry = Buffer.alloc(0);
  let readFrame = 0;
  let encoded = 0;
  const token = NodeCrypto.randomBytes(24).toString("hex");
  const basePath = "/" + token;
  let failure: unknown;
  const sockets = new NodeWS.WebSocketServer({
    noServer: true,
    maxPayload: frameBytes,
    // Compressing full-resolution frames costs more than transferring them over loopback.
    perMessageDeflate: false,
  });
  let connected = false;
  let origin = "";
  let socketUrl = "";
  const server = NodeHttp.createServer((incoming, response) => {
    if (incoming.url !== basePath || incoming.method !== "GET") {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `default-src 'none'; connect-src ${socketUrl}`,
    });
    response.end("<!doctype html><meta charset=utf-8><canvas></canvas>");
  });
  server.on("upgrade", (upgrade, socket, head) => {
    if (connected || upgrade.url !== basePath + "/frames" || upgrade.headers.origin !== origin) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(upgrade, socket, head, (client) => {
      connected = true;
      let receiving = false;
      const fail = (error: unknown) => {
        failure ??= error;
        client.terminate();
      };
      const sendFrame = async () => {
        const pixels = await nextFrame();
        client.send(pixels, { binary: true }, (error) => {
          if (error) fail(error);
        });
      };
      client.on("error", fail);
      client.on("message", (data, binary) => {
        if (receiving || !binary || !Buffer.isBuffer(data) || data.byteLength !== frameBytes) {
          fail(new Error("Graded frame size or order is invalid."));
          return;
        }
        receiving = true;
        void writeFrame(data)
          .then(() => {
            receiving = false;
            if (encoded === frames) client.close(1000);
            else return sendFrame();
          })
          .catch(fail);
      });
      void sendFrame().catch(fail);
    });
  });
  let closing: Promise<void> | undefined;
  const stop = () =>
    (closing ??= (async () => {
      const closed = server.listening
        ? new Promise<void>((resolve) => server.close(() => resolve()))
        : Promise.resolve();
      for (const client of sockets.clients) client.terminate();
      sockets.close();
      server.closeAllConnections();
      decoder.stop();
      encoder.stop();
      await Promise.allSettled([
        closed,
        decoder.result,
        encoder.result,
        ...(request.signal?.aborted ? [page.close()] : []),
      ]);
    })());
  const abort = () => void stop();

  async function nextFrame() {
    request.signal?.throwIfAborted();
    const absolute = request.clipStartFrame + readFrame;
    const header = packGradeFrameHeader(
      packMotionGradeStack(
        motionGradeStackAtFrame(
          request.grade,
          request.adjustments ?? [],
          absolute,
          request.clipStartFrame,
        ),
      ),
    );
    const data = Buffer.allocUnsafe(header.length + frameBytes);
    header.copy(data);
    for (let offset = header.length; offset < data.length;) {
      if (!carry.length) {
        const chunk = await stream.next();
        if (chunk.done) throw new Error("A source frame was missing from the grading input.");
        carry = chunk.value;
      }
      const count = Math.min(carry.length, data.length - offset);
      carry.copy(data, offset, 0, count);
      offset += count;
      carry = carry.subarray(count);
    }
    readFrame++;
    return data;
  }

  async function writeFrame(data: Buffer) {
    if (readFrame !== encoded + 1) throw new Error("An unexpected graded frame was received.");
    await new Promise<void>((resolve, reject) => {
      encoder.process.stdin.write(data, (error) => (error ? reject(error) : resolve()));
    });
    encoded++;
    request.onFrame?.(encoded);
  }

  try {
    request.signal?.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });
    request.signal?.addEventListener("abort", abort, { once: true });
    request.signal?.throwIfAborted();
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Motion grading renderer could not listen.");
    origin = `http://127.0.0.1:${address.port}`;
    socketUrl = `ws://127.0.0.1:${address.port}${basePath}/frames`;
    await page.goto(origin + basePath);
    await page.evaluate(
      async ({ shader, frames, w, h, start, socketUrl, gradeValueCount, curveValueCount }) => {
        const create = new Function(`return (${shader})`)() as typeof createMotionGradeRenderer;
        const browserScope = globalThis as unknown as {
          document: { querySelector(selector: string): object };
        };
        const renderer = create(browserScope.document.querySelector("canvas"));
        const result = new Uint8Array(w * h * 4);
        try {
          await new Promise<void>((resolve, reject) => {
            const socket = new WebSocket(socketUrl);
            socket.binaryType = "arraybuffer";
            let index = 0;
            socket.addEventListener("close", ({ code }) => {
              if (code === 1000 && index === frames) resolve();
              else reject(new Error("Motion grading frame stream was interrupted."));
            });
            socket.addEventListener("message", ({ data }) => {
              try {
                if (!(data instanceof ArrayBuffer)) throw new Error("Invalid Motion frame.");
                const header = new DataView(data);
                const count = header.getUint32(0, true);
                let offset = 4;
                const grades = Array.from({ length: count }, () => {
                  const hasCurves = header.getUint32(offset, true) === 1;
                  offset += 4;
                  const values = new Float32Array(data, offset, gradeValueCount);
                  offset += gradeValueCount * 4;
                  const curves = hasCurves ? new Float32Array(data, offset, curveValueCount) : null;
                  if (curves) offset += curveValueCount * 4;
                  return { values, curves };
                });
                renderer.draw(new Uint8Array(data, offset), w, h, grades, start + index++, false);
                renderer.read(result);
                socket.send(result);
              } catch (error) {
                reject(error);
                socket.close();
              }
            });
          });
        } finally {
          renderer.dispose();
        }
      },
      {
        shader: shaderSource,
        frames,
        w,
        h,
        start: request.clipStartFrame,
        socketUrl,
        gradeValueCount,
        curveValueCount,
      },
    );
    if (encoded !== frames) throw new Error("Motion grading did not render all frames.");
    encoder.process.stdin.end();
    decoder.process.stdout.resume();
    await Promise.all([encoder.result, decoder.result]);
  } catch (error) {
    throw failure instanceof Error ? failure : error;
  } finally {
    request.signal?.removeEventListener("abort", abort);
    await stop();
  }
}
