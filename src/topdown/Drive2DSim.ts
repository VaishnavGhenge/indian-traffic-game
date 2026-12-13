import { TopDownSim, type TDInput } from './TopDownSim';
import { TD_PLAYER_SPECS } from './TopDownTypes';

/** Highway steering assistance for the overhead racer. Keep traffic, collisions,
 * reverse and handbrake physics in the base simulation. */
export class Drive2DSim extends TopDownSim {
  private rack = 0;

  override reset(...args: Parameters<TopDownSim['reset']>) {
    this.rack = 0;
    super.reset(...args);
  }

  override step(dt: number, input: TDInput, active: boolean, sharedTraffic = false) {
    const p = this.player;
    const assist = active && !p.reverse && !input.handbrake;
    if (assist) {
      const axis = input.steerAxis ?? Number(input.right) - Number(input.left);
      const speed = Math.max(1, p.vLong);
      const wheelbase = TD_PLAYER_SPECS[p.rideId].wheelbase;
      // Limit sideways travel at highway speed. Releasing the control aims
      // along the road again without pulling the car onto a lane centre.
      const target = axis * Math.min(0.38, (p.kind === 'pulsar' ? 6.4 : 5.9) / speed);
      const yawLimit = Math.min(1.1, 14 / speed);
      const yaw = Math.max(-yawLimit, Math.min(yawLimit, (target - p.heading) * (axis ? 6 : 9)));
      const angle = Math.atan((wheelbase * yaw) / speed);
      this.rack += (Math.max(-0.45, Math.min(0.45, angle)) - this.rack) * (1 - Math.exp(-14 * dt));
      p.steeringAngle = this.rack;
      p.yawRate = (p.vLong * Math.tan(this.rack)) / wheelbase;
      p.vLat += (p.yawRate * wheelbase * 0.45 - p.vLat) * (1 - Math.exp(-16 * dt));
    } else {
      this.rack = 0;
    }
    const result = super.step(dt, input, active, sharedTraffic);
    if (assist && !p.reverse) p.steeringAngle = this.rack;
    return result;
  }
}
