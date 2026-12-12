type Turn = -1 | 0 | 1;

export class TurnSignals {
  private direction: Turn = 0;
  private origin = 0;
  private seconds = 0;
  private buttons = document.querySelectorAll<HTMLButtonElement>('[data-signal]');
  constructor(private lateral: () => number) {
    for (const button of this.buttons) {
      button.addEventListener('click', () => this.toggle(Number(button.dataset.signal) as Turn));
    }
  }
  toggle(request: Turn) {
    this.direction = request === this.direction ? 0 : request;
    this.origin = this.lateral();
    this.seconds = 0;
    for (const button of this.buttons) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.signal) === this.direction));
      button.classList.toggle('flashing', Number(button.dataset.signal) === this.direction);
    }
  }
  step(dt: number, heading: number): Turn {
    if (!this.direction) return 0;
    this.seconds += dt;
    const moved = (this.lateral() - this.origin) * this.direction;
    if (this.seconds >= 12 || (moved >= 2.5 && Math.abs(heading) < .055)) {
      this.toggle(0);
      return 0;
    }
    const lit = this.seconds % .72 < .36;
    for (const button of this.buttons) {
      button.classList.toggle('flashing', lit && Number(button.dataset.signal) === this.direction);
    }
    return lit ? this.direction : 0;
  }
}
