import { tdRoadCenterX } from './TopDownTypes';
import type { RaceStatus } from './LanProtocol';

export interface MinimapRacer {
  id: string;
  label: string;
  s: number;
  color: string;
  isSelf?: boolean;
  isGhost?: boolean;
  status?: RaceStatus;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_W = 84;
const VIEW_H = 176;
const PAD_X = 18;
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
  private dotNodes = new Map<string, { g: SVGGElement; circle: SVGCircleElement; ring?: SVGCircleElement; text: SVGTextElement }>();
  private lastGapText = '';

  constructor(private root: HTMLElement) {
    this.root.replaceChildren();
    const header = document.createElement('div');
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

  setRoute(roadLength: number, x?: (s: number) => number): void {
    this.centerX = x ?? ((s) => tdRoadCenterX(s, roadLength));
    this.roadLength = Math.max(200, roadLength);
    const samples = 48;
    let minX = Infinity;
    let maxX = -Infinity;
    const raw: Array<[number, number]> = [];
    for (let i = 0; i <= samples; i++) {
      const s = (i / samples) * this.roadLength;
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
    const t = Math.max(0, Math.min(1, s / this.roadLength));
    const nx = (worldX - this.minX) / Math.max(1, this.maxX - this.minX);
    const x = PAD_X + nx * (VIEW_W - PAD_X * 2);
    const y = VIEW_H - PAD_BOT - t * (VIEW_H - PAD_TOP - PAD_BOT);
    return { x, y };
  }

  private pointAt(s: number): { x: number; y: number } {
    const clamped = Math.max(0, Math.min(this.roadLength, s));
    return this.project(this.centerX(clamped), clamped);
  }

  update(racers: MinimapRacer[]): void {
    const show = racers.length > 0;
    this.root.classList.toggle('hidden', !show);
    if (!show) return;

    // Draw non-self markers first, self last so player dot stays clearly visible on top.
    const ordered = racers.slice().sort((a, b) => Number(!!a.isSelf) - Number(!!b.isSelf));
    const activeIds = new Set<string>();

    for (const r of ordered) {
      activeIds.add(r.id);
      let node = this.dotNodes.get(r.id);
      if (!node) {
        const g = svgEl('g', { class: 'minimap-racer' });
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
          'font-size': 8.5,
          'font-weight': 800,
          'font-family': 'var(--mono, monospace)',
        });
        g.append(circle, text);
        this.markersGroup.append(g);
        node = { g, circle, ring, text };
        this.dotNodes.set(r.id, node);
      }

      const pt = this.pointAt(r.s);
      node.g.setAttribute('transform', `translate(${pt.x.toFixed(1)},${pt.y.toFixed(1)})`);
      const isOut = r.status === 'crashed' || r.status === 'dnf';
      node.circle.setAttribute('fill', r.color);
      node.circle.setAttribute('opacity', isOut ? '0.45' : r.isGhost ? '0.72' : '1');
      if (node.ring) {
        node.ring.setAttribute('opacity', isOut ? '0.2' : '0.75');
      }
      // Flip label to the left side if dot is near right edge of SVG
      const onRight = pt.x > VIEW_W - 26;
      node.text.setAttribute('x', onRight ? '-8' : '8');
      node.text.setAttribute('text-anchor', onRight ? 'end' : 'start');
      node.text.setAttribute('fill', r.isSelf ? '#ffd144' : isOut ? '#94a3b8' : '#f8fafc');
      node.text.textContent = r.label;
      // Ensure self stays on top in DOM order
      if (r.isSelf) this.markersGroup.append(node.g);
    }

    for (const [id, node] of this.dotNodes) {
      if (!activeIds.has(id)) {
        node.g.remove();
        this.dotNodes.delete(id);
      }
    }

    // Update F1-style gap readout when racing against other players/rivals/ghost
    const self = racers.find(r => r.isSelf);
    const others = racers.filter(r => !r.isSelf);
    if (!self || others.length === 0) {
      if (this.lastGapText !== '') {
        this.gapList.replaceChildren();
        this.lastGapText = '';
      }
      return;
    }

    const sorted = racers.slice().sort((a, b) => b.s - a.s);
    const key = sorted.map(r => `${r.id}:${r.status ?? ''}:${Math.round((r.s - self.s) / 5)}`).join('|');
    if (key === this.lastGapText) return;
    this.lastGapText = key;

    this.gapList.replaceChildren();
    sorted.forEach((r, idx) => {
      const isOut = r.status === 'crashed' || r.status === 'dnf';
      const row = document.createElement('div');
      row.className = `minimap-gap-row${r.isSelf ? ' is-self' : ''}${isOut ? ' is-out' : ''}`;
      const dot = document.createElement('span');
      dot.className = 'minimap-gap-dot';
      dot.style.background = r.color;
      const name = document.createElement('span');
      name.className = 'minimap-gap-name';
      name.textContent = `P${idx + 1} ${r.label}`;
      const gap = document.createElement('span');
      gap.className = 'minimap-gap-val';
      gap.textContent = r.isSelf ? 'YOU' : isOut ? 'OUT' : r.status === 'finished' ? 'FIN' : formatGapMeters(r.s - self.s);
      row.append(dot, name, gap);
      this.gapList.append(row);
    });
  }
}
