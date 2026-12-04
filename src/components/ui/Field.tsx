import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import type { Option } from '@/lib/constants';

const base =
  'w-full rounded-lg border bg-white px-3 text-sm text-gray-900 placeholder:text-gray-400 transition focus:outline-none focus:ring-2 focus:ring-gold/60 disabled:bg-gray-50 disabled:text-gray-500';
const border = (err?: string | null) => (err ? 'border-red-400 focus:border-red-400' : 'border-gray-300 focus:border-gold');

interface WrapProps { label?: ReactNode; error?: string | null; hint?: ReactNode; className?: string; id: string; children: ReactNode }

function Wrap({ label, error, hint, className = '', id, children }: WrapProps) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="mb-1 block text-xs font-medium text-gray-700">
          {label}
        </label>
      )}
      {children}
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : hint ? <p className="mt-1 text-xs text-gray-500">{hint}</p> : null}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode; error?: string | null; hint?: ReactNode; wrapClassName?: string; suffix?: ReactNode };

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, wrapClassName, className = '', suffix, id, ...rest },
  ref,
) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Wrap label={label} error={error} hint={hint} className={wrapClassName} id={fid}>
      <div className="relative">
        <input ref={ref} id={fid} className={`${base} ${border(error)} h-10 ${suffix ? 'pr-12' : ''} ${className}`} {...rest} />
        {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-gray-500">{suffix}</span>}
      </div>
    </Wrap>
  );
});

/** Campo numérico que aceita vírgula decimal (padrão brasileiro). */
export const NumberInput = forwardRef<HTMLInputElement, InputProps>(function NumberInput(props, ref) {
  return <Input ref={ref} inputMode="decimal" autoComplete="off" {...props} />;
});

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label?: ReactNode; error?: string | null; hint?: ReactNode; wrapClassName?: string;
  options?: Option[]; placeholder?: string;
};

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, error, hint, wrapClassName, className = '', options, placeholder, children, id, ...rest },
  ref,
) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Wrap label={label} error={error} hint={hint} className={wrapClassName} id={fid}>
      <select ref={ref} id={fid} className={`${base} ${border(error)} h-10 pr-8 ${className}`} {...rest}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options?.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
        {children}
      </select>
    </Wrap>
  );
});

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: ReactNode; error?: string | null; hint?: ReactNode; wrapClassName?: string };

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, error, hint, wrapClassName, className = '', id, rows = 3, ...rest },
  ref,
) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Wrap label={label} error={error} hint={hint} className={wrapClassName} id={fid}>
      <textarea ref={ref} id={fid} rows={rows} className={`${base} ${border(error)} py-2 ${className}`} {...rest} />
    </Wrap>
  );
});

export function Checkbox({ label, checked, onChange, hint, disabled }: {
  label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode; disabled?: boolean;
}) {
  return (
    <label className={`flex cursor-pointer items-start gap-2.5 ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}>
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 rounded border-gray-300 text-forest accent-[#293B31] focus:ring-gold"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="text-sm text-gray-800">
        {label}
        {hint && <span className="block text-xs text-gray-500">{hint}</span>}
      </span>
    </label>
  );
}
