// Synthesized sound: engine noise and short signals. No audio files.
export function createSound() {
  let context, engine, noise;
  let muted = false;
  try { muted = localStorage.getItem('spaceflightsim.muted') === '1'; } catch { /* sound on */ }

  // Browsers allow audio only after the player has done something.
  function start() {
    if (context) return context.resume();
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) return;
    context = new Audio();
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3;
    }
    const source = context.createBufferSource();
    source.buffer = noise = buffer;
    source.loop = true;
    engine = context.createGain();
    engine.gain.value = 0;
    source.connect(engine).connect(context.destination);
    source.start();
  }
  window.addEventListener('pointerdown', start);
  window.addEventListener('keydown', start);

  // A burst of filtered noise that dies away.
  function burst(type, pitch, length, level) {
    if (!context || muted) return;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = noise;
    source.playbackRate.value = 1.6;
    filter.type = type;
    filter.frequency.value = pitch;
    gain.gain.setValueAtTime(level, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + length);
    source.connect(filter).connect(gain).connect(context.destination);
    source.start();
    source.stop(context.currentTime + length);
  }
  let alarmAt = -1;

  return {
    get muted() { return muted; },
    // Metal meeting metal at the docking port.
    clunk() {
      burst('lowpass', 500, 0.35, 0.9);
      burst('bandpass', 1800, 0.12, 0.25);
    },
    thud() { burst('lowpass', 180, 0.45, 1); },
    separate() {
      burst('bandpass', 1400, 0.3, 0.5);
      burst('lowpass', 250, 0.25, 0.8);
    },
    // Two high tones, at most once a second.
    alarm() {
      if (!context || muted || context.currentTime - alarmAt < 1) return;
      alarmAt = context.currentTime;
      for (const [delay, pitch] of [[0, 880], [0.18, 660]]) {
        const tone = context.createOscillator();
        const gain = context.createGain();
        tone.type = 'square';
        tone.frequency.value = pitch;
        gain.gain.setValueAtTime(0.08, context.currentTime + delay);
        gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + delay + 0.14);
        tone.connect(gain).connect(context.destination);
        tone.start(context.currentTime + delay);
        tone.stop(context.currentTime + delay + 0.14);
      }
    },
    toggle() {
      muted = !muted;
      try { localStorage.setItem('spaceflightsim.muted', muted ? '1' : '0'); } catch { /* session only */ }
    },
    engine(level) {
      engine?.gain.setTargetAtTime(muted ? 0 : level * 0.5, context.currentTime, 0.08);
    },
    // A burst of rumbling noise; louder and longer for a harder impact.
    boom(speed = 20) {
      if (!context || muted) return;
      const size = Math.min(1, 0.4 + speed / 200);
      const source = context.createBufferSource();
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      source.buffer = noise;
      source.playbackRate.value = 1.6;
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2500, context.currentTime);
      filter.frequency.exponentialRampToValueAtTime(120, context.currentTime + 1.2);
      gain.gain.setValueAtTime(size, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 1 + size);
      source.connect(filter).connect(gain).connect(context.destination);
      source.start();
      source.stop(context.currentTime + 1 + size);
    },
    beep(pitch = 660, length = 0.12) {
      if (!context || muted) return;
      const tone = context.createOscillator();
      const gain = context.createGain();
      tone.frequency.value = pitch;
      gain.gain.setValueAtTime(0.12, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + length);
      tone.connect(gain).connect(context.destination);
      tone.start();
      tone.stop(context.currentTime + length);
    },
  };
}
