/*
 * A voice that says each objective's name (D-157), made by build/make-sounds.mjs: none comes from the game.
 * They play one after the other, so two objectives at once are both heard.
 */
import baron from '../assets/sounds/baron.wav';
import dragon from '../assets/sounds/dragon.wav';
import elder from '../assets/sounds/elder.wav';
import grubs from '../assets/sounds/grubs.wav';
import herald from '../assets/sounds/herald.wav';

/** In the order they appear in a game. */
export const SOUND_IDS = ['dragon', 'grubs', 'herald', 'baron', 'elder'] as const;
export type SoundId = (typeof SOUND_IDS)[number];

const FILES: Record<SoundId, string> = { dragon, grubs, herald, baron, elder };

let waiting: SoundId[] = [];
let playing: HTMLAudioElement | null = null;
let volume = 1;

/** From 0 to 100, also for the one being said. */
export function setSoundVolume(percent: number): void {
  volume = percent / 100;
  if (playing) playing.volume = volume;
}

function playNext(): void {
  const id = waiting.shift();
  if (!id) {
    playing = null;
    return;
  }
  const audio = new Audio(FILES[id]);
  audio.volume = volume;
  playing = audio;
  const done = () => {
    if (playing === audio) playNext();
  };
  audio.addEventListener('ended', done);
  audio.play().catch((error: unknown) => {
    // Pausing it for another one also ends here, and that is not a failure.
    if (playing === audio) console.warn(`Could not play the ${id} sound`, error);
    done();
  });
}

/** Plays a sound after the ones already on their way. */
export function playSound(id: SoundId): void {
  waiting.push(id);
  if (!playing) playNext();
}

/** Plays a sound now, in place of any other: the buttons in settings. */
export function previewSound(id: SoundId): void {
  const before = playing;
  waiting = [id];
  playNext();
  before?.pause();
}
