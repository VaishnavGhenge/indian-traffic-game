/** Road coordinates in metres, m/s and radians. Heading is clockwise from +s. */
export interface Body {
  s: number;
  lateral: number;
  vs: number;
  vl: number;
  heading: number;
  halfL: number;
  halfW: number;
  mass: number;
}

export interface Kick {
  ds: number;
  dl: number;
  dvs: number;
  dvl: number;
  yaw: number;
  armS: number;
  armL: number;
}

/** Oriented rectangle contact. Resolve penetration even when already separating.
 * Split the normal impulse between translation and rotation about each centre. */
export function contact(a: Body, b: Body): [Kick, Kick] | undefined {
  const ds = b.s - a.s, dl = b.lateral - a.lateral;
  const ca = Math.cos(a.heading), sa = Math.sin(a.heading);
  const cb = Math.cos(b.heading), sb = Math.sin(b.heading);
  let depth = Infinity, ns = 0, nl = 0;
  for (const [x, y] of [[ca, sa], [-sa, ca], [cb, sb], [-sb, cb]]) {
    const ra = a.halfL * Math.abs(x * ca + y * sa) + a.halfW * Math.abs(y * ca - x * sa);
    const rb = b.halfL * Math.abs(x * cb + y * sb) + b.halfW * Math.abs(y * cb - x * sb);
    const distance = ds * x + dl * y;
    const overlap = ra + rb - Math.abs(distance);
    if (overlap <= 0) return;
    if (overlap < depth) {
      depth = overlap;
      ns = distance < 0 ? -x : x;
      nl = distance < 0 ? -y : y;
    }
  }
  const arm = (body: Body, c: number, s: number, sign: number) => {
    const along = Math.max(-body.halfL, Math.min(body.halfL, sign * (ds * c + dl * s) / 2));
    const across = Math.max(-body.halfW, Math.min(body.halfW, sign * (dl * c - ds * s) / 2));
    const x = along * c - across * s, y = along * s + across * c;
    const torque = x * nl - y * ns;
    const inertia = body.mass * (body.halfL ** 2 + body.halfW ** 2) / 3;
    return { x, y, torque, inertia };
  };
  const ra = arm(a, ca, sa, 1), rb = arm(b, cb, sb, -1);
  const closing = Math.max(0, (a.vs - b.vs) * ns + (a.vl - b.vl) * nl);
  const inverseMass = 1 / a.mass + 1 / b.mass;
  const impulse = 1.16 * closing / (inverseMass + ra.torque ** 2 / ra.inertia + rb.torque ** 2 / rb.inertia);
  function kick(body: Body, r: typeof ra, sign: number): Kick {
    const dv = sign * impulse / body.mass;
    const push = sign * (depth + 0.035) / (inverseMass * body.mass);
    return { ds: push * ns, dl: push * nl, dvs: dv * ns, dvl: dv * nl,
      yaw: sign * impulse * r.torque / r.inertia, armS: r.x, armL: r.y };
  }
  return [kick(a, ra, -1), kick(b, rb, 1)];
}
