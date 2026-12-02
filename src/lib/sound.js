let context = null;

export function beep(frequencies, duration, type = "triangle") {
  try {
    context ??= new (window.AudioContext || window.webkitAudioContext)();
    frequencies.forEach((frequency, i) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime + i * duration * 0.8;
      oscillator.type = type;
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.1, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.02);
    });
  } catch {
    /* audio unavailable */
  }
}

export const sounds = {
  run: () => beep([440], 0.05),
  crash: () => beep([180, 120], 0.18, "sawtooth"),
  fail: () => beep([260, 200], 0.14),
  unstable: () => beep([300, 220], 0.16),
  win: () => beep([523, 659, 784, 1046], 0.12),
  pay: () => beep([660, 990], 0.09),
  report: () => beep([700, 880], 0.08),
  drop: () => beep([520, 780], 0.1),
};
