import { createContext } from 'react';
import type { SourceId } from '../../../../shared/contract';

/** The row the source list starts with open: none by default. */
export const InitialOpenSource = createContext<SourceId | null>(null);
