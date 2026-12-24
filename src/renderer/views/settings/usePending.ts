import { useRef, useState } from 'react';
import type { IntentPayload } from '../../../shared/contract';
import { useEnv } from '../../app/environment';

/**
 * For settings whose next value is built from the current one: what was last sent stands in for the
 * published value until main answers, so two quick changes do not undo each other.
 */
export function usePending<T>(published: T) {
  const { bridge } = useEnv();
  const [pending, setPending] = useState<{ value: T } | null>(null);
  const latest = useRef(0);
  const send = (value: T, patch: IntentPayload<'updateSettings'>) => {
    const mine = ++latest.current;
    setPending({ value });
    const answered = () => {
      if (mine === latest.current) setPending(null);
    };
    bridge.invoke('updateSettings', patch).then(answered, (error: unknown) => {
      console.warn('Intent updateSettings failed', error);
      answered();
    });
  };
  return [pending ? pending.value : published, send] as const;
}
