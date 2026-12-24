import type { ReactNode } from 'react';
import { useGameData } from '../../app/environment';
import { GameIcon } from '../../components/icons';
import { useTip } from '../../components/overlays';

/** An item icon with its name for screen readers, and as a tooltip unless the row has its own. */
export function Item({ id, title = true }: { id: number; title?: boolean }) {
  const data = useGameData();
  const name = data.itemName(id);
  return <GameIcon src={data.itemIcon(id)} alt={name} title={title ? name : undefined} />;
}

export function Champion({ id, className }: { id: number; className?: string }) {
  const data = useGameData();
  const name = data.championName(id);
  return <GameIcon src={data.championIcon(id)} alt={name} title={name} className={className} />;
}

/** Hover and focus handlers that show a tooltip beside the element. */
export function useHover() {
  const tip = useTip();
  return (content: ReactNode) => ({
    onMouseEnter: (event: React.SyntheticEvent) => tip.show(event.currentTarget, content),
    onMouseLeave: tip.hide,
    onFocus: (event: React.SyntheticEvent) => tip.show(event.currentTarget, content),
    onBlur: tip.hide,
  });
}

type Size = string | number;

/** Placeholders (D-048): a line, a card (an icon or a block) and a circle. */
export const Bar = ({ w, h }: { w: Size; h: Size }) => (
  <i className="sk" style={{ display: 'block', width: w, height: h }} aria-hidden="true" />
);
export const Card = ({ w, h }: { w: Size; h: Size }) => (
  <i className="sk sq" style={{ display: 'block', width: w, height: h }} aria-hidden="true" />
);
export const Dot = ({ size }: { size: number }) => (
  <i className="sk round" style={{ display: 'block', width: size, height: size }} aria-hidden="true" />
);
