import type { TDVehicleSpec } from './TopDownTypes';

type Point = [number, number];

/** Bike coordinates in metres, with the tyre contact line as the roll axis. */
export function drawMotorcycle(
  ctx: CanvasRenderingContext2D, spec: TDVehicleSpec, paint: string,
  scale: number, shear: number, pitch: number, yaw: number, lean: number,
  steer: number, phase: number, headYaw: number, helmet: string, jacket: string,
  brake: boolean, indicator: number, beam: boolean, damage: number,
) {
  const scooter = spec.kind === 'activa', sport = spec.kind === 'pulsar';
  const sin = Math.sin(yaw), cos = Math.cos(yaw), front = cos < 0;
  const bank = Math.sin(lean), upright = Math.cos(lean);
  const half = spec.wheelbase / 2;
  const project = (x:number, forward:number, h:number): Point => {
    const lateral = x * upright + h * bank;
    const back = lateral * sin - forward * cos;
    return [lateral*cos + forward*sin + back*shear, back*pitch - (h*upright - x*bank)*.79];
  };
  ctx.save();
  ctx.scale(scale,scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const stroke = (color:string, width:number, ...points:Point[]) => {
    ctx.strokeStyle=color;
    ctx.lineWidth=width;
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);
    ctx.stroke();
  };
  const oval = (color:string, p:Point, rx:number, ry:number, angle=0) => {
    ctx.fillStyle=color;
    ctx.beginPath();
    ctx.ellipse(...p,rx,ry,angle,0,Math.PI*2);
    ctx.fill();
  };
  const frame = '#141922', chrome = '#aab8c5';
  // Contact shadows stay on the ground when the rider banks.
  for (const at of [-half,half]) oval('#02070c88',project(0,at,0),.145,.085,yaw);
  const wheel = (at:number, radius:number, turn:number) => {
    const point = (a:number) => {
      const along = radius*Math.sin(a);
      return project(along*Math.sin(turn),at+along*Math.cos(turn),radius*(1-Math.cos(a)));
    };
    const ring:Point[]=[];
    for(let i=0;i<=16;i++)ring.push(point(i*Math.PI/8));
    stroke('#0a0d12',at<0 && sport ? .19 : .125,...ring);
    if(scale>11) {
      stroke('#3e4652',.032,...ring);
      for(let i=0;i<4;i++)stroke('#69737c',.022,project(0,at,radius),point(phase+i*Math.PI/2));
    }
  };
  const rear = () => {
    wheel(-half,scooter ? .245 : .315,0);
    stroke(chrome,.085,project(.18,-.08,.26),project(.23,-.78,.41));
    oval('#222832',project(.23,-.78,.41),.055,.048);
    stroke(frame,.16,project(0,-half,.31),project(0,-.22,.72));
    stroke(paint,scooter ? .47 : .38,project(0,-.18,.62),project(0,-half,.78));
    stroke(frame,.28,project(0,-.07,.81),project(0,-.59,.86));
  };
  const nose = () => {
    wheel(half,scooter ? .245 : .305,steer);
    for(const side of [-1,1])stroke(chrome,.045,project(.07*side,half,.31),project(.095*side,.44,1));
    stroke(paint,.155,project(0,half+.18,.55),project(0,half-.12,.64));
    stroke(paint,scooter ? .43 : sport ? .36 : .28,project(0,.24,.64),project(0,.52,.94));
    stroke('#263345',.24,project(0,.48,1.03),project(0,.57,1.08));
    stroke('#7f9eb5',.055,project(-.09,.57,1.08),project(.085,.57,1.08));
    if(front)oval(damage>.55?'#34313c':beam?'#fffde6':'#e3edf4',project(0,.64,.9),.116,.085);
  };
  if(front)rear(); else nose();
  stroke(frame,.29,project(0,-.28,.52),project(0,.32,.48));
  if(front)nose(); else rear();

  // A tucked sport rider and an upright commuter have different reach.
  const reach = sport ? .29 : scooter ? .06 : .14;
  const shoulders = sport ? 1.27 : 1.36;
  const seat = project(0,-.22,.88);
  for(const side of [-1,1]){
    const knee = project(side*.215,.15,.61);
    const boot = project(side*.21,scooter ? .18 : -.16,.29);
    stroke('#101724',.17,seat,knee,boot);
    stroke('#455166',.072,project(side*.18,-.15,.8),knee);
    if(sport)stroke(paint,.085,project(side*.205,-.08,.67),project(side*.148,-.55,.75));
    oval('#11151c',boot,.076,.11,yaw);
  }
  const grip = (side:number) => project(.34*side,.4-steer*side*.32,1.02);
  stroke(chrome,.048,grip(-1),grip(1));
  for(const side of [-1,1]){
    const mirror=project(side*.41,.52,1.18);
    stroke(frame,.026,grip(side),mirror);
    oval(frame,mirror,.083,.053,yaw);
    oval('#abc4d3',mirror,.058,.026,yaw);
    const elbow=project(.335*side,.05,1.065);
    stroke('#0a121e',.145,project(side*.195,reach-.1,shoulders),elbow,grip(side));
    stroke(jacket,.11,project(side*.195,reach-.1,shoulders),elbow);
    stroke(paint,.096,project(side*.215,reach-.08,shoulders),elbow);
    stroke('#dde6ec',.041,elbow,project(side*.33,.15,1.055));
    oval('#10171f',grip(side),.067,.061);
  }
  stroke('#101623',.46,seat,project(0,reach-.08,shoulders));
  stroke(jacket,.395,seat,project(0,reach-.08,shoulders));
  for(const side of [-1,1]) {
    stroke('#445467',.038,project(.14*side,reach-.13,shoulders-.08),project(.115*side,-.24,.96));
  }
  stroke(paint,.12,project(-.2,reach-.1,shoulders),project(.2,reach-.1,shoulders));
  stroke('#dbe6ed',.036,project(-.16,reach-.16,shoulders-.035),project(.16,reach-.16,shoulders-.035));
  if(!front){
    const tail = -half-.08;
    stroke(frame,.14,project(-.135,tail,.73),project(.135,tail,.73));
    if(brake)oval('#ff3e3259',project(0,tail,.74),.225,.119);
    stroke(brake?'#ff4334':'#d41e25',.073,project(-.095,tail,.74),project(.095,tail,.74));
    if(damage>.54)stroke('#181923',.078,project(-.11,tail,.74),project(-.02,tail,.74));
    if(brake)stroke('#fff3bc',.032,project(damage>.54?0:-.09,tail,.75),project(.09,tail,.75));
    stroke('#eee9d5',.071,project(-.065,tail,.58),project(.065,tail,.58));
  }
  if(damage>.65) {
    for(let i=0;i<3;i++)oval('#373a3f85',project(.18+.04*i,-.8-i*.25,.55+i*.12),.09+.05*i,.1+.045*i);
  }
  if(indicator) oval('#ffbc19',project(indicator*.22,front?half:-half,.78),.065,.055);

  // Draw the shell in screen space so road foreshortening cannot flatten the head.
  const [x,y]=project(0,reach,shoulders+.23);
  ctx.translate(x,y);
  ctx.rotate(yaw+headYaw);
  oval('#0a1421',[0,0],.191,.207);
  oval(helmet,[0,-.016],.167,.177);
  stroke('#1e2c3b',.052,[0,-.155],[0,.13]);
  oval('#172337',[0,-.105],.162,.077);
  stroke('#b8daec',.026,[-.11,-.126],[.032,-.148]);
  oval('#ffffff9c',[-.086,-.025],.039,.056,.35);
  ctx.restore();
}
