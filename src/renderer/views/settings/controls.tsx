import { useId, type ReactNode } from 'react';

/** One setting: what it does on the left, its control on the right (D-046). */
export function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="st-set">
      <div>
        <b>{title}</b>
        {description && <small>{description}</small>}
      </div>
      {children}
    </div>
  );
}

export function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="st-sw">
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span />
    </label>
  );
}

/** A card per option with a preview, the chosen one outlined with a check (D-046). */
export function CardChoice<T extends string>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string;
  value: T;
  options: { value: T; title: string; description: string; preview: string }[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="st-choice">
      <legend>{legend}</legend>
      <div>
        {options.map((option) => (
          <label key={option.value} className="st-opt">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span className="st-pv" aria-hidden="true">
              {option.preview}
            </span>
            <b>{option.title}</b>
            <small>{option.description}</small>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Placeholder({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div className="st-skeleton" role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, row) => (
        <i key={row} />
      ))}
    </div>
  );
}
