import { tdRoadCenterX } from './TopDownTypes';
import { LAP, LINE_AT, trackAt } from './Circuit';
import type { RaceStatus } from './LanProtocol';

export interface MinimapRacer {
  id: string;
  label: string;
  name?: string;
  s: number;
  color: string;
  isSelf?: boolean;
  isGhost?: boolean;
  status?: RaceStatus;
  place?: number;
  slot?: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_W = 84;
const VIEW_H = 176;
/** Longest side of the circuit map. */
const MAP = 150;
const PAD_X = 9;
const LABEL_X = 52;
const PAD_TOP = 16;
const PAD_BOT = 16;

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

export function formatGapMeters(deltaM: number): string {
  const abs = Math.round(Math.abs(deltaM));
  if (abs < 5) return 'EVEN';
  const sign = deltaM > 0 ? '+' : '-';
  return abs >= 1000 ? `${sign}${(abs / 1000).toFixed(2)}k` : `${sign}${abs}m`;
}

export class RaceMinimap {
  private svg: SVGSVGElement;
  private trackBg: SVGPathElement;
  private trackFg: SVGPathElement;
  private finishLine: SVGLineElement;
  private startLine: SVGLineElement;
  private markersGroup: SVGGElement;
  private gapList: HTMLDivElement;
  private roadLength = 3200;
  private centerX: (s: number) => number = tdRoadCenterX;
  private minX = -60;
  private maxX = 60;
  private dotNodes = new Map<string, {
    g: SVGGElement; line: SVGLineElement; pin: SVGCircleElement; circle: SVGCircleElement; ring?: SVGCircleElement; text: SVGTextElement;
    lastY?: string; lastDx?: string; lastDy?: string; lastColor?: string; lastOpacity?: string; lastTextFill?: string;
  }>();
  private lastGapText = '';
  private start = 0;
  private end = 0;
  /** Set on the circuit: turns a place on the lap into a point on the map. */
  private lapPoint?: (s: number) => { x: number; y: number };
  private header = document.createElement('div');

  constructor(private root: HTMLElement, private tower?: (list: HTMLElement, field: MinimapRacer[]) => void) {
    this.root.replaceChildren();
    const header = this.header;
    header.className = 'minimap-head';
    header.textContent = 'TRACK';

    this.svg = svgEl('svg', {
      viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
      class: 'minimap-svg',
      'aria-hidden': 'true',
    });

    this.trackBg = svgEl('path', {
      fill: 'none',
      stroke: 'rgba(6, 14, 22, 0.85)',
      'stroke-width': 9,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    this.trackFg = svgEl('path', {
      fill: 'none',
      stroke: 'rgba(218, 232, 245, 0.62)',
      'stroke-width': 3.2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
    this.startLine = svgEl('line', {
      stroke: 'rgba(255, 255, 255, 0.65)',
      'stroke-width': 2,
      'stroke-linecap': 'round',
    });
    this.finishLine = svgEl('line', {
      stroke: '#ffd144',
      'stroke-width': 3,
      'stroke-dasharray': '3 2',
      'stroke-linecap': 'butt',
    });
    this.markersGroup = svgEl('g');

    this.svg.append(this.trackBg, this.trackFg, this.startLine, this.finishLine, this.markersGroup);

    this.gapList = document.createElement('div');
    this.gapList.className = 'minimap-gaps';

    this.root.append(header, this.svg, this.gapList);
    this.setRoute(3200);
  }

  /** The whole lap from above, with the finish line across it. */
  setCircuit(roadLength: number): void {
    this.roadLength = roadLength;
    if (this.lapPoint) return;
    this.clearRacers();
    const outline = Array.from({ length: 200 }, (_, i) => trackAt(i * LAP / 200));
    const span = (v: number[]) => [Math.min(...v), Math.max(...v)];
    const [x0, x1] = span(outline.map(p => p.x)), [z0, z1] = span(outline.map(p => p.z));
    const scale = (MAP - 16) / Math.max(x1 - x0, z1 - z0);
    const w = (x1 - x0) * scale + 16, h = (z1 - z0) * scale + 16;
    this.svg.setAttribute('viewBox', `0 0 ${w.toFixed(1)} ${h.toFixed(1)}`);
    const point = this.lapPoint = s => {
      const { x, z } = trackAt(s);
      return { x: 8 + (x - x0) * scale, y: 8 + (z - z0) * scale };
    };
    const d = outline.map((_, i) => { const p = point(i * LAP / 200); return `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join('') + 'Z';
    this.trackBg.setAttribute('d', d);
    this.trackFg.setAttribute('d', d);
    this.root.classList.add('is-lap');
    this.startLine.style.display = 'none';
    this.finishLine.style.display = '';
    const line = point(LINE_AT), { psi } = trackAt(LINE_AT), cx = Math.cos(psi) * 6, cy = Math.sin(psi) * 6;
    for (const [k, v] of Object.entries({ x1: line.x - cx, y1: line.y - cy, x2: line.x + cx, y2: line.y + cy })) this.finishLine.setAttribute(k, v.toFixed(1));
  }

  private clearRacers() {
    for (const node of this.dotNodes.values()) node.g.remove();
    this.dotNodes.clear();
    for (const dot of this.lapDots.values()) dot.remove();
    this.lapDots.clear();
  }

  private readonly lapDots = new Map<string, SVGCircleElement>();
  private drawLap(racers: MinimapRacer[], point: (s: number) => { x: number; y: number }) {
    const seen = new Set<string>();
    // The player is drawn last, on top of the pack.
    for (const r of [...racers].sort((a, b) => Number(!!a.isSelf) - Number(!!b.isSelf))) {
      seen.add(r.id);
      let dot = this.lapDots.get(r.id);
      if (!dot) {
        dot = svgEl('circle', { r: r.isSelf ? 5.5 : 4, fill: r.color, stroke: r.isSelf ? '#fff' : '#07131e', 'stroke-width': 1.5, opacity: r.isGhost ? .6 : 1 });
        this.lapDots.set(r.id, dot);
        if (r.isSelf) this.markersGroup.append(dot); else this.markersGroup.prepend(dot);
      }
      const { x, y } = point(r.s), at = `translate(${x.toFixed(1)},${y.toFixed(1)})`;
      if (dot.getAttribute('transform') !== at) dot.setAttribute('transform', at);
    }
    for (const [id, dot] of this.lapDots) if (!seen.has(id)) { dot.remove(); this.lapDots.delete(id); }
  }

  setRoute(roadLength: number, x?: (s: number) => number): void {
    if (this.lapPoint) {
      this.lapPoint = undefined;
      this.clearRacers();
      this.svg.setAttribute('viewBox', `0 0 ${VIEW_W} ${VIEW_H}`);
      this.root.classList.remove('is-lap');
    }
    this.centerX = x ?? ((s) => tdRoadCenterX(s, roadLength));
    this.roadLength = Math.max(200, roadLength);
    this.drawWindow(0, this.roadLength);
  }

  private drawWindow(start: number, end: number) {
    this.start = start;
    this.end = end;
    this.startLine.style.display = start === 0 ? '' : 'none';
    this.finishLine.style.display = end === this.roadLength ? '' : 'none';
    const samples = Math.min(160, Math.max(32, Math.ceil((end - start) / 16)));
    let minX = Infinity;
    let maxX = -Infinity;
    const raw: Array<[number, number]> = [];
    for (let i = 0; i <= samples; i++) {
      const s = start + (i / samples) * (end - start);
      const x = this.centerX(s);
      raw.push([x, s]);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
    const span = Math.max(40, maxX - minX);
    const mid = (minX + maxX) * 0.5;
    this.minX = mid - span * 0.5;
    this.maxX = mid + span * 0.5;

    const d = raw.map(([x, s], i) => {
      const pt = this.project(x, s);
      return `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    }).join(' ');
    this.trackBg.setAttribute('d', d);
    this.trackFg.setAttribute('d', d);

    const startPt = this.pointAt(0);
    this.startLine.setAttribute('x1', (startPt.x - 6).toFixed(1));
    this.startLine.setAttribute('x2', (startPt.x + 6).toFixed(1));
    this.startLine.setAttribute('y1', startPt.y.toFixed(1));
    this.startLine.setAttribute('y2', startPt.y.toFixed(1));

    const endPt = this.pointAt(this.roadLength);
    this.finishLine.setAttribute('x1', (endPt.x - 8).toFixed(1));
    this.finishLine.setAttribute('x2', (endPt.x + 8).toFixed(1));
    this.finishLine.setAttribute('y1', endPt.y.toFixed(1));
    this.finishLine.setAttribute('y2', endPt.y.toFixed(1));
  }

  private project(worldX: number, s: number): { x: number; y: number } {
    const t = Math.max(0, Math.min(1, (s - this.start) / (this.end - this.start)));
    const nx = (worldX - this.minX) / Math.max(1, this.maxX - this.minX);
    const x = PAD_X + nx * (LABEL_X - PAD_X * 2);
    const y = VIEW_H - PAD_BOT - t * (VIEW_H - PAD_TOP - PAD_BOT);
    return { x, y };
  }

  private pointAt(s: number): { x: number; y: number } {
    const clamped = Math.max(0, Math.min(this.roadLength, s));
    return this.project(this.centerX(clamped), clamped);
  }

  private drawRoad(active: MinimapRacer[]) {
    // Fit the racing pack, with more road ahead than behind. Quantize the
    // window to avoid rebuilding a long SVG path every frame.
    const pack = active.filter(r=>!r.isGhost);
    const front = Math.max(0, ...pack.map(r=>r.s));
    const back = Math.min(front, ...pack.map(r=>r.s));
    const span = Math.min(this.roadLength, Math.max(160, Math.ceil((front - back + 90)/10)*10));
    const start = Math.min(this.roadLength-span, Math.max(0, Math.floor((back-30)/5)*5));
    if (this.start !== start || this.end !== start+span) this.drawWindow(start, start+span);
    const ordered = active.filter(r=>!r.isGhost || (r.s>=start && r.s<=start+span))
      .sort((a,b)=>b.s-a.s || (a.slot ?? 0)-(b.slot ?? 0));
    const activeIds = new Set<string>();
    // Spread labels along the track in race order when cars run side by side.
    const spacing = 16;
    let previous = PAD_TOP - spacing;
    for (const [i,r] of ordered.entries()) {
      activeIds.add(r.id);
      let node = this.dotNodes.get(r.id);
      if (!node) {
        const g = svgEl('g', { class: 'minimap-racer' });
        const line = svgEl('line', { 'stroke-width': 1, opacity: .65 });
        const pin = svgEl('circle', { r: 2.4 });
        g.append(line, pin);
        let ring: SVGCircleElement | undefined;
        if (r.isSelf) {
          ring = svgEl('circle', {
            r: 8,
            fill: 'none',
            stroke: '#ffd144',
            'stroke-width': 1.6,
            opacity: 0.7,
          });
          g.append(ring);
        }
        const circle = svgEl('circle', {
          r: r.isSelf ? 5 : r.isGhost ? 3.8 : 4.4,
          stroke: '#07131e',
          'stroke-width': 1.5,
        });
        const text = svgEl('text', {
          x: 8,
          y: 3,
          'font-size': 11,
          'font-weight': 800,
          'font-family': 'var(--mono, monospace)',
        });
        g.append(circle, text);
        this.markersGroup.append(g);
        node = { g, line, pin, circle, ring, text };
        this.dotNodes.set(r.id, node);
      }

      const y = Math.min(VIEW_H - PAD_BOT - spacing*(ordered.length-1-i),
        Math.max(previous + spacing, this.pointAt(r.s).y));
      previous = y;
      // Only move the label. The pin stays at the actual race distance.
      const pt = this.pointAt(r.s);
      const yStr = (Math.round(y * 2) / 2).toFixed(1);
      const dx = (Math.round((pt.x - LABEL_X) * 2) / 2).toFixed(1);
      const dy = (Math.round((pt.y - y) * 2) / 2).toFixed(1);
      if (node.lastY !== yStr) {
        node.lastY = yStr;
        node.g.setAttribute('transform', `translate(${LABEL_X},${yStr})`);
      }
      if (node.lastDx !== dx) {
        node.lastDx = dx;
        node.line.setAttribute('x2', dx);
        node.pin.setAttribute('cx', dx);
      }
      if (node.lastDy !== dy) {
        node.lastDy = dy;
        node.line.setAttribute('y2', dy);
        node.pin.setAttribute('cy', dy);
      }
      if (node.lastColor !== r.color) {
        node.lastColor = r.color;
        node.line.setAttribute('stroke', r.color);
        node.pin.setAttribute('fill', r.color);
        node.circle.setAttribute('fill', r.color);
      }
      const op = r.isGhost ? '0.72' : '1';
      if (node.lastOpacity !== op) {
        node.lastOpacity = op;
        node.circle.setAttribute('opacity', op);
        if (node.ring) node.ring.setAttribute('opacity', '0.75');
      }
      const tf = r.isSelf ? '#ffd144' : '#f8fafc';
      if (node.lastTextFill !== tf) {
        node.lastTextFill = tf;
        node.text.setAttribute('fill', tf);
      }
      if (node.text.textContent !== r.label) node.text.textContent = r.label;
    }

    for (const [id, node] of this.dotNodes) {
      if (!activeIds.has(id)) {
        node.g.remove();
        this.dotNodes.delete(id);
      }
    }
  }

  update(racers: MinimapRacer[]): void {
    const show = racers.length > 0;
    this.root.classList.toggle('hidden', !show);
    if (!show) return;

    const active = racers.filter(r => !r.status || r.status === 'racing');
    const field = racers.filter(r => !r.isGhost && (!r.status || r.status === 'racing' || r.status === 'finished'));
    const sorted = field.sort((a,b) => (a.place ?? Infinity) - (b.place ?? Infinity) ||
      b.s - a.s || (a.slot ?? 0) - (b.slot ?? 0));
    const self = sorted.find(r => r.isSelf);
    const rank = self ? sorted.indexOf(self) + 1 : 0;
    const title = rank && sorted.length > 1 ? `P${rank} / ${sorted.length}` : 'TRACK';
    if (this.header.textContent !== title) this.header.textContent = title;

    if (this.lapPoint) this.drawLap(active, this.lapPoint);
    else this.drawRoad(active);

    if (this.tower) {
      const key = sorted.map(r => `${r.id}:${r.name}:${r.status}:${Math.round(sorted[0].s - r.s)}`).join('|');
      if (key !== this.lastGapText) this.tower(this.gapList, sorted);
      this.lastGapText = key;
      return;
    }

    // Finished racers keep their place but no longer affect the zoom.
    if (!self || sorted.length < 2) {
      if (this.lastGapText !== '') {
        this.gapList.replaceChildren();
        this.lastGapText = '';
      }
      return;
    }

    const key = sorted.map(r => `${r.id}:${r.label}:${r.status ?? ''}:${Math.round((r.s - self.s) / 5)}`).join('|');
    if (key === this.lastGapText) return;
    this.lastGapText = key;

    this.gapList.replaceChildren();
    sorted.forEach((r, idx) => {
      const row = document.createElement('div');
      row.className = `minimap-gap-row${r.isSelf ? ' is-self' : ''}`;
      const dot = document.createElement('span');
      dot.className = 'minimap-gap-dot';
      dot.style.background = r.color;
      const name = document.createElement('span');
      name.className = 'minimap-gap-name';
      name.textContent = `P${idx + 1} ${r.label}`;
      const gap = document.createElement('span');
      gap.className = 'minimap-gap-val';
      gap.textContent = r.isSelf ? 'YOU' : r.status === 'finished' ? 'FIN' : formatGapMeters(r.s - self.s);
      row.append(dot, name, gap);
      this.gapList.append(row);
    });
  }
}
