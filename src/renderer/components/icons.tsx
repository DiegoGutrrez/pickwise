import type { Role } from '../../shared/contract';

/**
 * League's position icons, the client's own SVGs (CommunityDragon `rcp-fe-lol-static-assets/svg/position-*`,
 * D-040), redrawn with `currentColor` so they follow the theme. The dim part is the rest of the map.
 */
const DIM_TOP = 'M21,14H14v7h7V14Zm5-3V26L11.014,26l-4,4H30V7.016Z';
const DIM_MID = 'M30,12.968l-4.008,4L26,26H17l-4,4H30ZM16.979,8L21,4H4V20.977L8,17,8,8h8.981Z';
const DIM_BOT = 'M13,20h7V13H13v7ZM4,4V26.984l3.955-4L8,8,22.986,8l4-4H4Z';
const JUNGLE =
  'M25,3c-2.128,3.3-5.147,6.851-6.966,11.469A42.373,42.373,0,0,1,20,20a27.7,27.7,0,0,1,1-3C21,12.023,22.856,8.277,25,3ZM13,20c-1.488-4.487-4.76-6.966-9-9,3.868,3.136,4.422,7.52,5,12l3.743,3.312C14.215,27.917,16.527,30.451,17,31c4.555-9.445-3.366-20.8-8-28C11.67,9.573,13.717,13.342,13,20Zm8,5a15.271,15.271,0,0,1,0,2l4-4c0.578-4.48,1.132-8.864,5-12C24.712,13.537,22.134,18.854,21,25Z';
const SUPPORT =
  'M26,13c3.535,0,8-4,8-4H23l-3,3,2,7,5-2-3-4h2ZM22,5L20.827,3H13.062L12,5l5,6Zm-5,9-1-1L13,28l4,3,4-3L18,13ZM11,9H0s4.465,4,8,4h2L7,17l5,2,2-7Z';

function Dim({ d }: { d: string }) {
  return <path fill="currentColor" fillOpacity={0.35} fillRule="evenodd" d={d} />;
}

const SHAPES: Record<Role, React.ReactNode> = {
  TOP: (
    <>
      <Dim d={DIM_TOP} />
      <polygon fill="currentColor" points="4 4 4.003 28.045 9 23 9 9 23 9 28.045 4.003 4 4" />
    </>
  ),
  JUNGLE: <path fill="currentColor" fillRule="evenodd" d={JUNGLE} />,
  MIDDLE: (
    <>
      <Dim d={DIM_MID} />
      <polygon fill="currentColor" points="25 4 4 25 4 30 9 30 30 9 30 4 25 4" />
    </>
  ),
  BOTTOM: (
    <>
      <Dim d={DIM_BOT} />
      <polygon fill="currentColor" points="29.997 5.955 25 11 25 25 11 25 5.955 29.997 30 30 29.997 5.955" />
    </>
  ),
  UTILITY: <path fill="currentColor" fillRule="evenodd" d={SUPPORT} />,
};

export function PositionIcon({ role }: { role: Role }) {
  return (
    <svg className="pos" viewBox="0 0 34 34" aria-hidden="true">
      {SHAPES[role]}
    </svg>
  );
}

/** The pin on a role the user set by hand (D-025). */
export function PinIcon() {
  return (
    <svg className="pin" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
      <path d="M3 1h4l-.6 3 1.6 1.4V6H5.4L5 9.5 4.6 6H2v-.6L3.6 4z" />
    </svg>
  );
}

export function GearIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10.3 2.5h3.4l.5 2.6a7.5 7.5 0 0 1 1.9 1.1l2.5-.9 1.7 2.9-2 1.7a7.6 7.6 0 0 1 0 2.2l2 1.7-1.7 2.9-2.5-.9a7.5 7.5 0 0 1-1.9 1.1l-.5 2.6h-3.4l-.5-2.6a7.5 7.5 0 0 1-1.9-1.1l-2.5.9-1.7-2.9 2-1.7a7.6 7.6 0 0 1 0-2.2l-2-1.7 1.7-2.9 2.5.9a7.5 7.5 0 0 1 1.9-1.1z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** An icon from the static bundle, or a soft placeholder of the same size when there is none. */
export function GameIcon({
  src,
  alt = '',
  title,
  className = '',
}: {
  src: string | null;
  alt?: string;
  title?: string;
  className?: string;
}) {
  if (!src)
    return (
      <span
        className={`ph ${className}`}
        title={title}
        role={alt ? 'img' : undefined}
        aria-label={alt || undefined}
      />
    );
  return <img className={`gi ${className}`} src={src} alt={alt} title={title} draggable={false} />;
}

export function DownloadIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M8 2.5v7.5M4.8 7L8 10.2 11.2 7M3 13.3h10" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
    </svg>
  );
}
