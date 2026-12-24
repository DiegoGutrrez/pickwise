import { useEffect, useRef, useState } from 'react';
import { useIntent } from '../app/environment';

/**
 * The matchup note, edited inline. Saved after a short pause and on blur; a note emptied by the user
 * is deleted (settings lets them manage all of them). Give it a `key` per matchup: a new matchup mounts
 * a new input with that matchup's note.
 *
 * With `saveOnCommit` nothing is sent while typing, only on blur, on Enter or on leaving the view
 * (settings, where deleting an emptied note would take the row away mid-edit).
 */
export function NoteInput({
  myChampionId,
  vsChampionId,
  value,
  label,
  placeholder,
  saveOnCommit = false,
}: {
  myChampionId: number | null;
  vsChampionId: number | null;
  value: string;
  label: string;
  placeholder: string;
  saveOnCommit?: boolean;
}) {
  const intent = useIntent();
  const [text, setText] = useState(value);
  const saved = useRef(value);
  const timer = useRef<number | undefined>(undefined);

  const save = (next: string) => {
    window.clearTimeout(timer.current);
    if (vsChampionId === null || next === saved.current) return;
    saved.current = next;
    if (next.trim() === '') intent('deleteNote', { myChampionId, vsChampionId });
    else intent('setNote', { myChampionId, vsChampionId, text: next });
  };

  // An input removed while focused gets no blur, so what is left unsaved goes out on unmount.
  const flush = useRef(() => {});
  useEffect(() => {
    flush.current = () => {
      if (saveOnCommit) save(text);
    };
  });
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      flush.current();
    },
    [],
  );

  return (
    <label className="block">
      <span className="vh">{label}</span>
      <input
        className="note"
        value={text}
        maxLength={2000}
        placeholder={placeholder}
        disabled={vsChampionId === null}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          window.clearTimeout(timer.current);
          if (!saveOnCommit) timer.current = window.setTimeout(() => save(next), 600);
        }}
        onKeyDown={(event) => {
          if (saveOnCommit && event.key === 'Enter') save(text);
        }}
        onBlur={() => save(text)}
      />
    </label>
  );
}
