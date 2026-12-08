/** Pausable stopwatch (performance.now based, so wall-clock changes cannot move it). */
export class GameTimer {
  private acc = 0;
  private t0: number | null = null;

  constructor(startMs = 0) {
    this.acc = startMs;
  }
  get running(): boolean {
    return this.t0 !== null;
  }
  resume(): void {
    if (this.t0 === null) this.t0 = performance.now();
  }
  pause(): void {
    if (this.t0 !== null) {
      this.acc += performance.now() - this.t0;
      this.t0 = null;
    }
  }
  elapsed(): number {
    return Math.round(this.acc + (this.t0 === null ? 0 : performance.now() - this.t0));
  }
}
