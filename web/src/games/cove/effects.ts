/** A filtered noise loop follows the wind speed and wheel rumble on the train. */
export function effects() {
  const audio = new AudioContext();
  const air = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
  const samples = air.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const noise = audio.createBufferSource(),
    filter = audio.createBiquadFilter(),
    gain = audio.createGain();
  noise.buffer = air;
  noise.loop = true;
  filter.type = 'lowpass';
  gain.gain.value = 0;
  noise.connect(filter);
  filter.connect(gain);
  gain.connect(audio.destination);
  noise.start();
  let last = -1;
  return {
    wind(kmh: number) {
      if (last === kmh) return;
      last = kmh;
      const t = audio.currentTime;
      filter.frequency.setTargetAtTime(170 + kmh * 12, t, 0.14);
      gain.gain.setTargetAtTime(kmh / 400, t, 0.1);
    },
    beep(ok: boolean) {
      if (audio.state === 'suspended') void audio.resume();
      const o = audio.createOscillator(),
        v = audio.createGain(),
        t = audio.currentTime;
      o.type = 'sine';
      o.frequency.value = ok ? 520 : 240;
      o.frequency.exponentialRampToValueAtTime(ok ? 940 : 110, t + 0.12);
      v.gain.setValueAtTime(0.07, t);
      v.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.connect(v);
      v.connect(audio.destination);
      o.start();
      o.stop(t + 0.2);
    },
    dispose() {
      void audio.close();
    },
  };
}
