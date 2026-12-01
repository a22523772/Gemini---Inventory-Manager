import React from 'react';
import { Minus, Plus } from 'lucide-react';

interface QuantityInputProps {
  value: string | number;
  onChange: (val: string) => void;
  min?: number;
  max?: number;
  className?: string;
}

export default function QuantityInput({ value, onChange, min = 1, max, className = '' }: QuantityInputProps) {
  const handleMinus = () => {
    const current = Number(value) || 0;
    if (current > min) {
      onChange(String(current - 1));
    } else if (current === min && min < 0) {
      onChange(String(current - 1));
    } else {
      onChange(String(min));
    }
  };

  const handlePlus = () => {
    const current = Number(value) || 0;
    if (max !== undefined && current >= max) {
      onChange(String(max));
    } else {
      onChange(String(current + 1));
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    onChange(val);
  };

  const handleBlur = () => {
    const current = Number(value);
    if (isNaN(current)) {
      onChange(String(min));
      return;
    }
    if (current < min) {
      onChange(String(min));
    } else if (max !== undefined && current > max) {
      onChange(String(max));
    }
  };

  return (
    <div
      className={`flex items-center w-full h-11 md:h-9 rounded-xl md:rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-input)] overflow-hidden focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/20 transition-colors ${className}`}
    >
      <button
        type="button"
        onClick={handleMinus}
        aria-label="減少數量"
        className="w-12 md:w-9 h-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] active:bg-[var(--bg-surface-hover)] border-r border-[var(--border-hairline)] transition-colors cursor-pointer shrink-0"
      >
        <Minus className="w-4 h-4 md:w-3.5 md:h-3.5" />
      </button>

      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={handleChange}
        onBlur={handleBlur}
        onFocus={(e) => e.target.select()}
        className="w-full h-full bg-transparent text-center px-2 text-base md:text-sm font-mono tabular-nums font-semibold text-[var(--text-primary)] outline-none"
      />

      <button
        type="button"
        onClick={handlePlus}
        aria-label="增加數量"
        className="w-12 md:w-9 h-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] active:bg-[var(--bg-surface-hover)] border-l border-[var(--border-hairline)] transition-colors cursor-pointer shrink-0"
      >
        <Plus className="w-4 h-4 md:w-3.5 md:h-3.5" />
      </button>
    </div>
  );
}
