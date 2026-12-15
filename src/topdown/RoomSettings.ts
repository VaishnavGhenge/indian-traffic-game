import type { RoomView } from './LanProtocol';

export function canEditRoom(room: RoomView): boolean {
  return room.host && !room.publicRace && room.startsIn === null;
}

// Guests get a live value in place of a disabled set of choices.
export function showRoomSetting(id: string, value: string, room?: RoomView) {
  const group = document.getElementById(id + '-buttons')!;
  const summary = document.getElementById(id + '-summary')!;
  const locked = !!room && !canEditRoom(room);
  group.classList.toggle('hidden', locked);
  summary.classList.toggle('hidden', !locked);
  if (locked) {
    const source = room.publicRace ? 'Public race' : room.startsIn !== null ? 'Race in progress' : 'Set by host';
    summary.textContent = value + ' · ' + source;
  }
}
