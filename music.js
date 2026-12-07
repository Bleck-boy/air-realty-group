// Music made live with Web Audio, so there is no file to load and no licence.
// A layer turns a piece on by its name. The recipe is in the maintainer's UI note.

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

// "Choir ooh + organ": 8 chords in a loop, 5.5 s each, as MIDI notes from bass to soprano.
const D = [50, 57, 66, 74];
const G_OVER_D = [50, 59, 67, 74];
const A_OVER_C_SHARP = [49, 57, 64, 73];
const B_MINOR = [47, 54, 62, 71];
const CHORDS = [D, G_OVER_D, D, A_OVER_C_SHARP, B_MINOR, D, G_OVER_D, D];
const CHORD_S = 5.5;
// How fast the voices glide to the next chord: the time constant of the glide.
const GLIDE_S = 0.25;
// Chords are set this far ahead, so a slow timer in a hidden page doesn't cut the music.
const AHEAD_S = 2 * CHORD_S;
const FADE_IN_S = 5.5;
const FADE_OUT_S = 3.5;

const CHOIR_LEVEL = 0.5;
const ORGAN_LEVEL = 0.13;
const CHOIR_VOICES = 3;
const ORGAN_VOICES = 2;
// The voices of a part, in cents from the note.
const CHOIR_DETUNE = [-8, 0, 8];
const ORGAN_DETUNE = [-3, 3];
const VIBRATO_HZ = [4.6, 5.8];
const VIBRATO_CENTS = 12;
// The slow volume drift of each voice.
const DRIFT_HZ = [0.05, 0.2];
const DRIFT_DEPTH = 0.2;
// The "ooh" vowel: band-pass filters, as [centre Hz, Q, level].
const VOWEL = [[350, 4, 1], [620, 5, 0.5], [2400, 8, 0.12]];
const BREATH_LEVEL = 0.03;
// Harmonics 1 to 8 of the organ.
const ORGAN_HARMONICS = [1, 0.55, 0.3, 0.18, 0, 0.08, 0, 0.05];
const ORGAN_LOW_PASS_HZ = 2400;
const REVERB_S = 3.5;
const REVERB_WET = 0.55;
// The band-pass filters take out most of the voice, so it gets this back.
const VOWEL_MAKEUP = 3;

const between = ([low, high]) => low + Math.random() * (high - low);

// A wave with these harmonic levels, from the first up.
function harmonicWave(context, levels) {
  const imag = new Float32Array([0, ...levels]);
  return context.createPeriodicWave(new Float32Array(imag.length), imag);
}

// Noise that decays over the reverb's length, in stereo.
function reverbImpulse(context) {
  const length = Math.round(REVERB_S * context.sampleRate);
  const impulse = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const samples = impulse.getChannelData(channel);
    for (let i = 0; i < length; i += 1) {
      samples[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
    }
  }
  return impulse;
}

function noise(context) {
  const buffer = context.createBuffer(1, 2 * context.sampleRate, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  return source;
}

function gain(context, value) {
  const node = context.createGain();
  node.gain.value = value;
  return node;
}

// Starts "Choir ooh + organ" into output. Returns a function that fades it out and ends it.
function choirOohOrgan(context, output) {
  const start = context.currentTime;
  const sources = [];
  const oscillator = (type, frequency) => {
    const node = context.createOscillator();
    if (typeof type === "string") node.type = type;
    else node.setPeriodicWave(type);
    node.frequency.value = frequency;
    sources.push(node);
    return node;
  };

  // The fades and the space: dry and reverb, then a compressor.
  const fadeIn = gain(context, 0);
  const steps = 64;
  // In on a curve that starts slowly.
  fadeIn.gain.setValueCurveAtTime(
    Float32Array.from({ length: steps }, (_, i) => (i / (steps - 1)) ** 2), start, FADE_IN_S);
  const fadeOut = gain(context, 1);
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.ratio.value = 3;
  const mix = gain(context, 1);
  const reverb = context.createConvolver();
  reverb.buffer = reverbImpulse(context);
  mix.connect(fadeIn);
  mix.connect(reverb).connect(gain(context, REVERB_WET)).connect(fadeIn);
  fadeIn.connect(fadeOut).connect(compressor).connect(output);

  // The choir: through the "ooh" filters, with a little breath noise.
  const vowel = gain(context, 1);
  const choir = gain(context, CHOIR_LEVEL * VOWEL_MAKEUP);
  for (const [frequency, q, level] of VOWEL) {
    const filter = context.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = frequency;
    filter.Q.value = q;
    vowel.connect(filter).connect(gain(context, level)).connect(choir);
  }
  choir.connect(mix);
  const breath = noise(context);
  sources.push(breath);
  breath.connect(gain(context, BREATH_LEVEL)).connect(vowel);

  // The organ, quietly under the choir.
  const organ = context.createBiquadFilter();
  organ.type = "lowpass";
  organ.frequency.value = ORGAN_LOW_PASS_HZ;
  organ.connect(gain(context, ORGAN_LEVEL)).connect(mix);

  const voiceWave = harmonicWave(context, Array.from({ length: 32 }, (_, i) => (i + 1) ** -1.6));
  const organWave = harmonicWave(context, ORGAN_HARMONICS);
  const voices = [];
  for (let part = 0; part < 4; part += 1) {
    const note = hz(CHORDS[0][part]);
    for (const cents of CHOIR_DETUNE) {
      const voice = oscillator(voiceWave, note);
      voice.detune.value = cents + between([-2, 2]);
      // Its own vibrato.
      oscillator("sine", between(VIBRATO_HZ))
        .connect(gain(context, VIBRATO_CENTS)).connect(voice.detune);
      // Its own slow volume drift.
      const level = gain(context, 1 / (4 * CHOIR_VOICES));
      oscillator("sine", between(DRIFT_HZ))
        .connect(gain(context, DRIFT_DEPTH / (4 * CHOIR_VOICES))).connect(level.gain);
      voice.connect(level).connect(vowel);
      voices.push({ voice, part });
    }
    for (const cents of ORGAN_DETUNE) {
      const pipe = oscillator(organWave, note);
      pipe.detune.value = cents;
      pipe.connect(gain(context, 1 / (4 * ORGAN_VOICES))).connect(organ);
      voices.push({ voice: pipe, part });
    }
  }

  // The voices glide to each chord when it starts.
  let chord = 0;
  let next = start;
  const setChords = () => {
    for (; next < context.currentTime + AHEAD_S; next += CHORD_S, chord += 1) {
      for (const { voice, part } of voices) {
        voice.frequency.setTargetAtTime(hz(CHORDS[chord % CHORDS.length][part]), next, GLIDE_S);
      }
    }
  };
  setChords();
  const timer = setInterval(setChords, 1000);
  for (const source of sources) source.start(start);

  return () => {
    const now = context.currentTime;
    clearInterval(timer);
    fadeOut.gain.setValueAtTime(1, now);
    fadeOut.gain.linearRampToValueAtTime(0, now + FADE_OUT_S);
    for (const source of sources) source.stop(now + FADE_OUT_S);
    return FADE_OUT_S;
  };
}

// The pieces a layer can name.
export const PIECES = { "choir-ooh-organ": choirOohOrgan };

// Plays one piece. Browsers block sound until a tap, so start() must be called from one.
export class Player {
  #piece;
  #context = null;
  #stop = null;

  constructor(name) {
    this.#piece = PIECES[name];
  }

  get playing() {
    return this.#stop !== null;
  }

  start() {
    this.#context ??= new (window.AudioContext ?? window.webkitAudioContext)();
    this.#context.resume();
    this.#stop = this.#piece(this.#context, this.#context.destination);
  }

  // Fades the music out, then pauses the sound, unless it was started again.
  stop() {
    const seconds = this.#stop();
    this.#stop = null;
    setTimeout(() => {
      if (!this.playing) this.#context.suspend();
    }, seconds * 1000 + 200);
  }
}
