// Exporting an on-camera video (ADR 0037, C4c): the files the worker writes in the edit's folder
// before the render, and how the voice is cleaned (as in the real test, spikes/video-camera). No I/O.

/** The recording's voice, cleaned, on the recording's own timeline. */
export const CAMERA_VOICE_FILE = "sound/voice.wav";
/** One per recording (C10); the first keeps the name of always. */
export const cameraVoiceFile = (index: number) =>
  index === 0 ? CAMERA_VOICE_FILE : `sound/voice-${index + 1}.wav`;
/** The music and the effects the code made for this cut. */
export const CAMERA_MUSIC_FILE = "sound/music.wav";
export const CAMERA_EFFECTS_FILE = "sound/effects.wav";
/** The loudest point of the code's music in its file (its level in the mix is the volume). */
export const CAMERA_MUSIC_PEAK = 0.8;

/**
 * ffmpeg: the recording's voice, cleaned as in C0. No rumble below 85 Hz, less of the room's «box»
 * (280 Hz), more presence (3.4 kHz) and air, an even level (compressor), no hard esses, and at
 * −15 LUFS so the music and the effects sit the same under any recording. The picture is left out.
 */
export function cameraVoiceArgs(input: string, output: string): string[] {
  return [
    "-v",
    "error",
    "-y",
    "-i",
    input,
    "-vn",
    "-af",
    [
      "highpass=f=85",
      "equalizer=f=280:t=q:w=1.1:g=-3",
      "equalizer=f=3400:t=q:w=1:g=3.5",
      "treble=g=2:f=9000",
      "acompressor=threshold=-22dB:ratio=3.2:attack=8:release=140:makeup=2",
      "deesser=i=0.25",
      "loudnorm=I=-15:TP=-2:LRA=7",
      "aresample=48000",
      "aformat=channel_layouts=stereo",
    ].join(","),
    "-c:a",
    "pcm_s16le",
    output,
  ];
}
