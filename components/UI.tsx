import React, { ReactNode } from 'react';
import { X, ChevronDown } from 'lucide-react';

// --- Card ---
export interface CardProps {
  children?: ReactNode;
  className?: string;
  onClick?: () => void;
  key?: React.Key | string | number | null;
}

export const Card = ({ children, className = '', onClick }: CardProps) => (
  <div
    onClick={onClick}
    className={`bg-white rounded-2xl p-4 border border-[#E5E9F0] shadow-[0_1px_2px_rgba(15,23,42,0.04)] w-full ${className} ${
      onClick ? 'active:scale-[0.99] transition-transform cursor-pointer' : ''
    }`}
  >
    {children}
  </div>
);

// --- Button ---
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
  fullWidth?: boolean;
  children?: ReactNode;
  className?: string;
  size?: string;
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
  loading?: boolean;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
}

export const Button = ({
  children,
  variant = 'primary',
  fullWidth = false,
  className = '',
  size,
  loading = false,
  disabled,
  type = 'button',
  ...props
}: ButtonProps) => {
  const base =
    'min-h-[48px] h-auto py-2.5 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-1.5 transition-colors active:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed whitespace-normal text-center leading-tight select-none cursor-pointer';
  const variants = {
    primary: 'bg-[#1D4ED8] hover:bg-blue-700 text-white',
    success: 'bg-[#047857] hover:bg-emerald-800 text-white',
    secondary: 'bg-slate-100 hover:bg-slate-200/80 text-slate-900 border border-[#E5E9F0]',
    danger: 'bg-red-50 hover:bg-red-100 text-[#DC2626] border border-red-200',
    ghost: 'bg-transparent hover:bg-slate-100 text-slate-700',
  };

  return (
    <button
      type={type}
      className={`${base} ${variants[variant]} ${fullWidth ? 'w-full' : ''} ${className}`}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? (
        <span className="flex items-center gap-2">
          <span
            className={`w-4 h-4 border-2 rounded-full animate-spin ${
              variant === 'primary' || variant === 'success'
                ? 'border-white/30 border-t-white'
                : 'border-slate-300 border-t-slate-700'
            }`}
          />
          <span>جاري التنفيذ...</span>
        </span>
      ) : (
        children
      )}
    </button>
  );
};

// --- Input ---
export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  className?: string;
  placeholder?: string;
  type?: string;
  value?: string | number | readonly string[];
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
  autoCapitalize?: string;
  autoFocus?: boolean;
  maxLength?: number;
  min?: string | number;
  max?: string | number;
  step?: string | number;
  inputMode?: 'none' | 'text' | 'tel' | 'url' | 'email' | 'numeric' | 'decimal' | 'search';
}

export const Input = ({ label, className = '', ...props }: InputProps) => (
  <div className="flex flex-col gap-1.5 w-full">
    {label && <label className="text-xs font-bold text-slate-600 ms-0.5">{label}</label>}
    <input
      autoComplete="off"
      className={`min-h-[48px] h-auto py-2.5 px-4 rounded-xl bg-white border border-[#E5E9F0] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 outline-none transition-all text-slate-900 text-sm font-medium placeholder:text-slate-400 ${className}`}
      {...props}
    />
  </div>
);

// --- Select ---
export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  options: { value: string; label: string }[];
  className?: string;
  value?: string | number | readonly string[];
  onChange?: React.ChangeEventHandler<HTMLSelectElement>;
}

export const Select = ({ label, options, className = '', ...props }: SelectProps) => (
  <div className="flex flex-col gap-1.5 w-full">
    {label && <label className="text-xs font-bold text-slate-600 ms-0.5">{label}</label>}
    <div className="relative">
      <select
        className={`min-h-[48px] h-auto py-2.5 px-4 pe-10 rounded-xl bg-white border border-[#E5E9F0] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 outline-none transition-all text-slate-900 text-sm font-medium w-full appearance-none ${className}`}
        {...props}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <ChevronDown className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
    </div>
  </div>
);

// --- MultiSelect ---
interface MultiSelectProps {
  label?: string;
  options: { value: string; label: string }[];
  selectedValues: string[];
  onChange: (values: string[]) => void;
}

export const MultiSelect = ({ label, options, selectedValues, onChange }: MultiSelectProps) => {
  const toggleValue = (value: string) => {
    if (selectedValues.includes(value)) {
      onChange(selectedValues.filter((v) => v !== value));
    } else {
      onChange([...selectedValues, value]);
    }
  };

  return (
    <div className="flex flex-col gap-2 w-full">
      {label && <label className="text-xs font-bold text-slate-600 ms-0.5">{label}</label>}
      <div className="grid grid-cols-2 gap-2">
        {options.map((opt) => {
          const isSelected = selectedValues.includes(opt.value);
          return (
            <button
              type="button"
              key={opt.value}
              onClick={() => toggleValue(opt.value)}
              className={`min-h-[48px] px-3 py-2 rounded-xl border flex items-center justify-center text-center cursor-pointer transition-colors select-none ${
                isSelected
                  ? 'bg-[#1D4ED8] text-white border-[#1D4ED8] font-bold'
                  : 'bg-white text-slate-700 border-[#E5E9F0] hover:bg-slate-50 font-medium'
              }`}
            >
              <span className="text-sm leading-tight truncate">{opt.label}</span>
            </button>
          );
        })}
      </div>
      {selectedValues.length === 0 && (
        <p className="text-xs text-[#DC2626] font-medium ms-0.5">يرجى اختيار محصل واحد على الأقل</p>
      )}
    </div>
  );
};

// --- Radio Group ---
interface RadioGroupProps {
  label?: string;
  options: { value: string | number; label: string }[];
  name: string;
  value: string | number;
  onChange: (val: any) => void;
}

export const RadioGroup = ({ label, options, name, value, onChange }: RadioGroupProps) => (
  <div className="flex flex-col gap-1.5 w-full">
    {label && <label className="text-xs font-bold text-slate-600 ms-0.5">{label}</label>}
    <div className="flex gap-2">
      {options.map((opt) => {
        const isSelected = value == opt.value;
        return (
          <label
            key={opt.value}
            className={`flex-1 min-h-[48px] h-auto py-2 px-3 flex items-center justify-center rounded-xl border cursor-pointer transition-colors font-bold text-sm text-center leading-tight tabular-nums ${
              isSelected
                ? 'bg-blue-50 border-[#1D4ED8] text-[#1D4ED8]'
                : 'bg-white border-[#E5E9F0] text-slate-600 hover:bg-slate-50'
            }`}
          >
            <input
              type="radio"
              name={name}
              value={opt.value}
              checked={isSelected}
              onChange={() => onChange(opt.value)}
              className="hidden"
            />
            {opt.label}
          </label>
        );
      })}
    </div>
  </div>
);

// --- Modal ---
export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  titleClassName?: string;
  headerAction?: ReactNode;
}

export const Modal = ({
  isOpen,
  onClose,
  title,
  children,
  titleClassName = '',
  headerAction,
}: ModalProps) => {
  if (!isOpen) return null;
  return (
    <div
      className="fixed inset-0 z-[600] flex items-center justify-center p-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-[calc(env(safe-area-inset-bottom)+1rem)]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]" onClick={onClose} />
      <div className="bg-white rounded-2xl border border-[#E5E9F0] w-full max-w-md max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-32px)] flex flex-col relative z-10 shadow-xl animate-[scaleIn_0.16s_ease-out]">
        <div className="px-5 py-4 shrink-0 border-b border-[#E5E9F0] flex items-center justify-between gap-3">
          <h3 className={`text-lg font-bold text-slate-900 truncate ${titleClassName}`}>{title}</h3>
          <div className="flex items-center gap-2 shrink-0">
            {headerAction}
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="w-12 h-12 -me-1 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="p-5 overflow-y-auto no-scrollbar">{children}</div>
      </div>
    </div>
  );
};

// --- Stat Card ---
export const StatCard = ({
  title,
  value,
  type = 'neutral',
  subtitle,
}: {
  title: string;
  value: string | number;
  type?: 'success' | 'warning' | 'danger' | 'primary' | 'neutral';
  subtitle?: string;
}) => {
  const styles = {
    neutral: 'bg-white text-slate-900 border-[#E5E9F0]',
    primary: 'bg-white text-[#1D4ED8] border-[#E5E9F0]',
    success: 'bg-white text-[#047857] border-[#E5E9F0]',
    warning: 'bg-white text-[#B45309] border-[#E5E9F0]',
    danger: 'bg-white text-[#DC2626] border-[#E5E9F0]',
  };
  const labelStyles = {
    neutral: 'text-slate-500',
    primary: 'text-[#1D4ED8]',
    success: 'text-[#047857]',
    warning: 'text-[#B45309]',
    danger: 'text-[#DC2626]',
  };

  return (
    <div
      className={`p-4 rounded-2xl border shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between gap-1 min-w-0 ${styles[type]}`}
    >
      <p className={`text-xs font-bold truncate ${labelStyles[type]}`}>{title}</p>
      <p className="text-2xl font-extrabold tabular-nums leading-tight tracking-tight truncate">
        {value}
      </p>
      {subtitle && <p className="text-[11px] text-slate-400 font-medium truncate">{subtitle}</p>}
    </div>
  );
};

// --- Loading Overlay ---
export const LoadingOverlay = ({
  isOpen,
  message = 'جاري التحديث...',
}: {
  isOpen: boolean;
  message?: string;
}) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center">
      <div className="absolute inset-0 bg-slate-900/20 backdrop-blur-[2px]" />
      <div className="relative z-10 flex flex-col items-center gap-3 px-8 py-6 bg-white rounded-2xl shadow-xl border border-[#E5E9F0] animate-[fadeIn_0.15s_ease-out]">
        <div className="w-10 h-10 border-4 border-blue-100 border-t-[#1D4ED8] rounded-full animate-spin" />
        <p className="font-bold text-slate-800 text-sm">{message}</p>
      </div>
    </div>
  );
};