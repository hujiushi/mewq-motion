import { expect, it } from "vite-plus/test";
import {
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  WebMOutputFormat,
  Output,
  EncodedPacketSink,
} from "mediabunny";
import { movieTarget } from "./motionDirectRenderer";
import { analyzeMusic, localInput } from "./motionDirectSound";

for (const format of [new Mp4OutputFormat({ fastStart: false }), new WebMOutputFormat()]) {
  it("preserves packets across header rewrites in " + format.mimeType, async () => {
    const movie = movieTarget();
    const output = new Output({ format, target: movie.target });
    const video = new EncodedVideoPacketSource("vp9");
    output.addVideoTrack(video);
    await output.start();
    for (let i = 0; i < 5; i++) {
      await video.add(new EncodedPacket(new Uint8Array(900000).fill(i + 1), "key", i, 1), {
        decoderConfig: { codec: "vp09.00.10.08", codedWidth: 320, codedHeight: 240 },
      });
    }
    video.close();
    await output.finalize();
    using input = localInput(movie.finish(format.mimeType));
    const track = await input.getPrimaryVideoTrack();
    const sink = new EncodedPacketSink(track!);
    let count = 0;
    for await (const packet of sink.packets()) {
      count++;
      expect(packet.data.length).toBe(900000);
      expect(packet.data.every((value) => value === count)).toBe(true);
    }
    expect(count).toBe(5);
  });
}

async function* music(size: number) {
  const samples = Float32Array.from({ length: 48000 }, (_, i) => (i % 12000 < 2400 ? 0.5 : 0));
  for (let i = 0; i < samples.length; i += size) {
    const data = samples.subarray(i, i + size);
    yield {
      length: data.length,
      sampleRate: 48000,
      duration: data.length / 48000,
      numberOfChannels: 1,
      getChannelData: () => data,
    };
  }
}

it("keeps beat and energy windows across decoder boundaries", async () => {
  const { signal } = new AbortController();
  const whole = await analyzeMusic(music(48000), signal);
  const split = await analyzeMusic(music(1024), signal);
  expect(split.durationSeconds).toBeCloseTo(1);
  expect(split.map).toEqual(whole.map);
  expect(split.map.envelope.rms).toHaveLength(20);
});

it("stops analysis on cancellation", async () => {
  await expect(analyzeMusic(music(1024), AbortSignal.abort())).rejects.toMatchObject({
    name: "AbortError",
  });
});
