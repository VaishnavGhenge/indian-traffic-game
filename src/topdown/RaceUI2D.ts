import type { MinimapRacer } from './RaceMinimap';

export function setupJoinForm(invite: string | null, isPublic: boolean) {
  const code = document.querySelector<HTMLInputElement>('#lan-code')!;
  const form = document.getElementById('lan-join')!;
  const options = document.getElementById('race-options')!;
  const more = document.getElementById('other-races')!;
  const title = form.querySelector<HTMLElement>('.invite-title')!;
  const button = form.querySelector('button')!;
  let expanded = false;
  function update() {
    const matches = !!invite && code.value === invite;
    const invited = matches && !expanded;
    title.classList.toggle('hidden', !invited);
    more.classList.toggle('hidden', !invited);
    options.classList.toggle('hidden', invited);
    form.classList.toggle('invited', invited);
    button.textContent = matches && isPublic ? 'Join public' : 'Join room';
  }
  more.onclick = () => {
    expanded = true;
    update();
    document.getElementById('lan-host')!.focus();
  };
  document.getElementById('lan-name')!.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing && !code.value) {
      event.preventDefault();
      code.focus();
    }
  };
  code.oninput = () => {
    code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    update();
  };
  update();
}

type Entry = { name: string; points: number; self: boolean; wins?: number };
export function pointsTable(title: string, rows: Entry[], final: boolean, shared = false) {
  const table = document.createElement('table');
  table.className = 'points-table';
  const caption = table.createCaption();
  caption.textContent = title;
  const champion = final && rows[0]?.points > 0;
  if (champion) {
    const banner = document.createElement('strong');
    const leaders = shared ? rows.filter(r => r.points === rows[0].points) : rows.slice(0, 1);
    banner.textContent = (leaders.length > 1 ? 'Champions · ' : 'Champion · ') + leaders.map(r => r.name).join(' & ');
    caption.append(banner);
  }
  const head = table.createTHead().insertRow();
  const wins = rows[0]?.wins !== undefined;
  for (const label of ['Pos', 'Driver', ...(wins ? ['Wins'] : []), 'Pts']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    head.append(th);
  }
  const body = table.createTBody();
  let rank = 1;
  rows.forEach((r, i) => {
    if (!shared || r.points !== rows[i-1]?.points) rank = i + 1;
    const tr = body.insertRow();
    if (r.self) tr.classList.add('is-self');
    if (champion && rank === 1) tr.classList.add('champion');
    tr.insertCell().textContent = String(rank);
    tr.insertCell().textContent = r.name + (r.self && !shared ? ' (you)' : '');
    if (wins) tr.insertCell().textContent = String(r.wins);
    tr.insertCell().textContent = String(r.points);
  });
  return table;
}

// Reuse cells as positions change. Distances are to the leader, in metres.
/** Edits the existing text node: replacing it is a child-list change, which re-evaluates every :has() rule on the HUD. */
export function setText(el: Element, text: string) {
  const node = el.firstChild;
  if (node instanceof Text && !node.nextSibling) {
    if (node.data !== text) node.data = text;
  } else el.textContent = text;
}

export function updateTower(list: HTMLElement, field: MinimapRacer[]) {
  const count = field.length > 1 ? field.length : 0;
  while (list.childElementCount > count) list.lastElementChild!.remove();
  for (let i = 0; i < count; i++) {
    const racer = field[i];
    let row = list.children[i] as HTMLElement;
    if (!row) {
      row = document.createElement('div');
      row.className = 'minimap-gap-row';
      row.append(document.createElement('b'), document.createElement('span'), document.createElement('span'));
      list.append(row);
    }
    row.classList.toggle('is-self', !!racer.isSelf);
    row.style.setProperty('--driver', racer.color);
    const gap = Math.max(0, Math.round(field[0].s - racer.s));
    const value = racer.status === 'finished' ? 'FIN' : i === 0 ? 'Leader'
      : gap >= 1000 ? '+' + (gap / 1000).toFixed(2) + 'k' : '+' + gap + 'm';
    const name = racer.name && !/^Driver \d+$/.test(racer.name) ? racer.name : racer.label;
    const cells = [String(i + 1), racer.isSelf ? 'YOU' : name, value];
    cells.forEach((text, j) => setText(row.children[j], text));
  }
}
