import { analyzeMotionBeats, MOTION_BEAT_SAMPLE_RATE } from "@t3tools/shared/motionBeats";
import {
  ADTS,
  AudioBufferSink,
  AudioBufferSource,
  canEncodeAudio,
  BlobSource,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  FLAC,
  Input,
  MATROSKA,
  MP3,
  MP4,
  OGG,
  QTFF,
  WAVE,
  WEBM,
  type InputAudioTrack,
} from "mediabunny";
import { directLimit, type DirectVideo, type SoundMap } from "./motionDirectPlan";

export function localInput(blob: Blob) {
  // Accept self-contained files only, never playlists or URL references.
  return new Input({
    formats: [MP4, QTFF, WEBM, MATROSKA, MP3, WAVE, FLAC, OGG, ADTS],
    source: new BlobSource(blob),
  });
}

export async function soundtrack(spec: DirectVideo, signal: AbortSignal) {
  if (spec.music) return { file: spec.music };
  const name = spec.style === "wave" || spec.style === "moon" ? "orbit" : "afterglow";
  const url = import.meta.env.BASE_URL + "mewq-samples/" + name + "/";
  const [audio, analysis] = await Promise.all([
    fetch(url + "music.m4a", { signal }),
    fetch(url + "audio_data.json", { signal }),
  ]);
  if (!audio.ok || !analysis.ok) throw new Error("Missing template soundtrack");
  const map: SoundMap = await analysis.json();
  if (!map.envelope.rms.some((value) => value > 0) || !map.envelope.bass.length || !map.envelope_hz)
    throw new Error("Missing soundtrack energy");
  return { file: await audio.blob(), map };
}

type MusicChunk = Pick<
  AudioBuffer,
  "length" | "sampleRate" | "duration" | "numberOfChannels" | "getChannelData"
>;

export async function analyzeMusic(buffers: AsyncIterable<MusicChunk>, signal: AbortSignal) {
  const rate = MOTION_BEAT_SAMPLE_RATE;
  const mono = new Float32Array(Math.ceil((directLimit + 1) * rate));
  let count = 0,
    phase = 0,
    seconds = 0,
    sumSamples = 0,
    samples = 0;
  for await (const buffer of buffers) {
    signal.throwIfAborted();
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
      buffer.getChannelData(i),
    );
    for (let i = 0; i < buffer.length; i++) {
      for (const channel of channels) sumSamples += channel[i]!;
      samples += channels.length;
      phase += rate;
      if (phase >= buffer.sampleRate) {
        while (phase >= buffer.sampleRate) {
          if (count >= mono.length) throw new Error("Invalid music duration");
          mono[count++] = sumSamples / samples;
          phase -= buffer.sampleRate;
        }
        sumSamples = samples = 0;
      }
    }
    seconds += buffer.duration;
  }
  const data = mono.subarray(0, count);
  const { hits, soft } = analyzeMotionBeats([data], rate);
  const rms: number[] = [];
  const bass: number[] = [];
  const hop = rate / 20;
  let low = 0;
  let start = 0;
  while (start < data.length) {
    let sum = 0,
      lows = 0;
    const end = Math.min(data.length, Math.round((rms.length + 1) * hop));
    for (let i = start; i < end; i++) {
      const sample = data[i]!;
      low += 0.084 * (sample - low);
      sum += sample * sample;
      lows += low * low;
    }
    rms.push(Math.sqrt(sum / (end - start)));
    bass.push(Math.sqrt(lows / (end - start)));
    start = end;
  }
  for (const values of [rms, bass]) {
    const peak = Math.max(0.001, ...values);
    for (let i = 0; i < values.length; i++) values[i] = values[i]! / peak;
  }
  if (!rms.some((level) => level > 0)) throw new Error("Silent music");
  return {
    durationSeconds: Math.min(directLimit, seconds),
    map: { hits, soft, envelope_hz: 20, envelope: { rms, bass } },
  };
}

export async function prepareSound(
  track: InputAudioTrack,
  song: { file: Blob; map?: SoundMap },
  mp4: boolean,
  signal: AbortSignal,
) {
  const end = await track.computeDuration();
  if (
    !Number.isFinite(end) ||
    end < 0.25 ||
    end > directLimit + 0.05 ||
    song.file.size > 80 * 1024 * 1024
  )
    throw new Error("Invalid music duration or size");
  const codec = await track.getCodec();
  const copy = mp4 && (codec === "aac" || codec === "mp3");
  const stream =
    !(copy && song.map) &&
    (copy ||
      (await canEncodeAudio(mp4 ? "aac" : "opus", {
        sampleRate: await track.getSampleRate(),
        numberOfChannels: await track.getNumberOfChannels(),
        bitrate: 160000,
      }))) &&
    (await track.canDecode());
  let decoded: AudioBuffer | undefined;
  async function* buffers(stop: AbortSignal) {
    stop.throwIfAborted();
    if (stream) {
      for await (const chunk of new AudioBufferSink(track).buffers()) {
        stop.throwIfAborted();
        yield chunk.buffer;
      }
    } else {
      if (!decoded) {
        const bytes = await song.file.arrayBuffer();
        stop.throwIfAborted();
        decoded = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes);
      }
      stop.throwIfAborted();
      yield decoded;
    }
  }
  const { map, durationSeconds } = song.map
    ? { map: song.map, durationSeconds: 16 }
    : await analyzeMusic(buffers(signal), signal);
  if (copy) decoded = undefined;
  signal.throwIfAborted();
  if (copy) {
    const source = new EncodedAudioPacketSource(codec);
    const config = await track.getDecoderConfig();
    const sink = new EncodedPacketSink(track);
    return {
      map,
      durationSeconds,
      source,
      async write(duration: number, stopSignal: AbortSignal) {
        for (let offset = 0; offset < duration - 0.0001; offset += durationSeconds) {
          const stop = Math.min(duration, offset + durationSeconds);
          for await (const packet of sink.packets()) {
            stopSignal.throwIfAborted();
            if (packet.timestamp < 0) continue;
            const timestamp = packet.timestamp + offset;
            if (timestamp >= stop) break;
            await source.add(
              packet.clone({ timestamp, duration: Math.min(packet.duration, stop - timestamp) }),
              config ? { decoderConfig: config } : undefined,
            );
          }
        }
        source.close();
      },
    };
  }
  const source = new AudioBufferSource({ codec: mp4 ? "aac" : "opus", bitrate: 160000 });
  return {
    map,
    durationSeconds,
    source,
    async write(duration: number, stopSignal: AbortSignal) {
      let remaining = duration;
      while (remaining > 0.00001) {
        const before = remaining;
        for await (const audio of buffers(stopSignal)) {
          const length = Math.round(remaining * audio.sampleRate);
          if (length <= 0) {
            remaining = 0;
            break;
          }
          if (length >= audio.length) await source.add(audio);
          else {
            const tail = new AudioBuffer({
              length,
              sampleRate: audio.sampleRate,
              numberOfChannels: audio.numberOfChannels,
            });
            for (let i = 0; i < audio.numberOfChannels; i++)
              tail.getChannelData(i).set(audio.getChannelData(i).subarray(0, length));
            await source.add(tail);
          }
          remaining -= audio.duration;
          if (remaining <= 0.00001) break;
        }
        if (remaining === before) throw new Error("Empty music");
      }
      source.close();
    },
  };
}
