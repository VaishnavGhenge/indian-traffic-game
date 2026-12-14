import type { TDVehicleKind } from './TopDownTypes';

type Context = CanvasRenderingContext2D;

/** Paint the faces between the wheel contact plane and the elevated body.
 * Coordinates on each panel run left to right and roof to road. */
export function drawPanels(ctx: Context, kind: TDVehicleKind, color: string, w:number, l:number,
  dx:number, dy:number, braking:boolean, signal:number, damage:number) {
  const bus = kind.endsWith('_bus'), truck = kind==='tata_truck', auto = kind==='auto';
  const side = dx > 0 ? -1 : 1, end = dy > 0 ? -1 : 1;
  const cab = auto ? '#f6b723' : truck ? '#d65c23' : color;
  const rect = (paint:string,x:number,y:number,width:number,height:number) => {
    ctx.fillStyle=paint;
    ctx.fillRect(x,y,width,height);
  };
  if (Math.abs(dx) > .45) {
    ctx.save();
    ctx.transform(0,l*.96,-dx,-dy,dx+side*w*.475,dy-l*.48);
    rect(cab,0,0,1,.86);
    rect('#09122269',0,0,1,.86);
    rect('#191c25',0,.77,1,.1);
    if (bus || auto || truck) {
      rect('#0e2436',.025,.06,truck ? .18 : .95,.42);
      const panes = bus ? 9 : auto ? 2 : 1;
      for(let i=0;i<panes;i++) {
        rect('#7294a8',.034+i*.94/panes,.08,(truck?.14:.86)/panes,.18);
      }
      rect('#ffd256',.02,.53,.96,.05);
      if(truck) for(let i=0;i<8;i++)rect('#f6ca855e',.26+i*.095,.04,.014,.64);
    } else {
      rect('#0717255e',.49,0,.012,.75);
      for(const x of [.35,.62])rect('#e1e5e7',x,.16,.067,.072);
    }
    for(const x of [.18,.81]){
      ctx.fillStyle='#12151b';
      ctx.beginPath();ctx.ellipse(x,.77,bus?.056:.093,.25,0,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#a9b1b8';
      ctx.beginPath();ctx.ellipse(x,.77,bus?.03:.05,.14,0,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
  }
  if(Math.abs(dy)<.35)return;
  ctx.save();
  ctx.transform(w,0,-dx,-dy,dx-w*.5,dy+end*l*.476);
  rect(cab,.03,0,.94,.78);
  rect('#0c192f49',.03,0,.94,.78);
  rect('#19212b',.055,.68,.89,.19);
  rect('#070c13',.09,.86,.16,.11);
  rect('#070c13',.75,.86,.16,.11);
  if(bus || auto){
    rect('#071722',.07,.02,.86,.42);
    rect('#3a5365',.09,.09,.82,.25);
    rect('#f9c645',.08,.46,.84,.055);
    if(bus && w>22){
      ctx.font='bold .115px sans-serif';ctx.textAlign='center';ctx.fillStyle='#ffdf81';
      ctx.fillText(kind==='pmpml_bus'?'PMPML':'SHIVNERI',.5,.26,.68);
    }
  } else if(truck && end===1){
    rect('#145657',.06,.04,.88,.47);
    rect('#ffac42',.06,.05,.88,.065);
    if(w>22){
      ctx.fillStyle='#fffad8';ctx.font='bold .15px sans-serif';ctx.textAlign='center';
      ctx.fillText('HORN  OK  PLEASE',.5,.37,.82);
    }
  } else {
    rect('#142332',.2,.08,.6,end===1?.1:.35);
    rect('#d2dde1',.27,.12,.46,.055);
    rect('#293440',.46,.065,.08,.17);
  }
  const lightY=bus||auto||truck?.53:.13;
  for(const side of [-1,1]){
    const x=side<0?.054:.747;
    const broken=side<0 && damage>.54;
    rect(broken?'#28181c':signal===side?'#ffbb25':end===-1?'#fff9ce':braking?'#ff3227':'#a21623',x,lightY,.2,.19);
    if(!broken)rect(braking?'#fff1aa':'#ffffff70',x+.02,lightY+.02,.15,.048);
  }
  const plate=auto||truck||bus;
  rect(plate?'#ffd34a':'#f9f7e8',.366,plate?.57:.36,.268,plate?.14:.22);
  if(w>32){
    ctx.font='bold .11px sans-serif';ctx.fillStyle='#152332';ctx.textAlign='center';
    ctx.fillText('MH 12',.5,plate?.68:.52,.23);
  }
  if(damage>.38){
    rect('#1b2430',.03,.59,.25,.1);
    rect('#433f41',.09,.7,.22,.13);
  }
  ctx.restore();
}

export function drawFracture(ctx:Context,w:number,l:number,damage:number) {
  ctx.save();
  ctx.scale(w,l);
  ctx.fillStyle='#15202adb';
  ctx.beginPath();
  ctx.moveTo(-.46,-.39);ctx.lineTo(-.26,-.45);ctx.lineTo(-.1,-.33);
  ctx.lineTo(-.32,-.28);ctx.lineTo(-.39,-.15);ctx.closePath();ctx.fill();
  ctx.strokeStyle='#dcf5ffce';ctx.lineWidth=.017;
  ctx.beginPath();
  for(let i=0;i<Math.ceil(damage*10);i++){
    const a=i*2.4;
    ctx.moveTo(-.17,-.186);
    ctx.lineTo(-.17+.085*Math.cos(a),-.186+.032*Math.sin(a));
    ctx.lineTo(-.17+.18*Math.cos(a+.23),-.186+.07*Math.sin(a+.23));
  }
  ctx.stroke();
  ctx.restore();
}
