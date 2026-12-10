'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface ParsedSelectOption {
  value: string;
  label: string;
  disabled: boolean;
}

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement> & {
  'data-compact-select'?: string | boolean;
};

function extractText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

function collectOptions(children: React.ReactNode, acc: ParsedSelectOption[]): void {
  React.Children.forEach(children, (child) => {
    if (!child || typeof child === 'boolean') return;
    if (Array.isArray(child)) {
      collectOptions(child, acc);
      return;
    }
    if (!React.isValidElement<{ children?: React.ReactNode; value?: string | number | readonly string[]; disabled?: boolean }>(child)) {
      return;
    }
    if (child.type === React.Fragment) {
      collectOptions(child.props.children, acc);
      return;
    }
    if (child.type === 'option') {
      const label = extractText(child.props.children).trim();
      const rawVal = child.props.value;
      const value = rawVal !== undefined ? String(rawVal) : label;
      acc.push({
        value,
        label,
        disabled: Boolean(child.props.disabled),
      });
      return;
    }
    if (child.type === 'optgroup' && child.props.children) {
      collectOptions(child.props.children, acc);
    }
  });
}

/**
 * Viewport-contained accessible Select replacement for native `<select>`.
 * Renders a button trigger matching native layout + Tailwind styling, and portals
 * the option listbox cleanly within viewport edges so options wrap and never clip
 * outside mobile frames or scrollable tables/modals.
 */
export function Select({
  value,
  defaultValue,
  onChange,
  disabled = false,
  multiple,
  className = '',
  children,
  'aria-label': ariaLabel,
  title,
  id,
  name,
  required,
  'data-compact-select': compactSelect,
  ...rest
}: SelectProps) {
  const isControlled = value !== undefined;
  const options = useMemo(() => {
    const out: ParsedSelectOption[] = [];
    collectOptions(children, out);
    return out;
  }, [children]);

  const initialDefault = useMemo(() => {
    if (defaultValue !== undefined) {
      return Array.isArray(defaultValue) ? String(defaultValue[0] ?? '') : String(defaultValue);
    }
    return options.find((o) => !o.disabled)?.value ?? '';
  }, [defaultValue, options]);

  const [internalValue, setInternalValue] = useState<string>(initialDefault);
  const currentValue = isControlled
    ? Array.isArray(value)
      ? String(value[0] ?? '')
      : value !== null && value !== undefined
      ? String(value)
      : ''
    : internalValue;

  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [menuStyle, setMenuStyle] = useState<{
    left: number;
    width: number;
    maxHeight: number;
    top?: number;
    bottom?: number;
  }>({ left: 8, width: 220, maxHeight: 240, top: 0 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const selectedOption = useMemo(() => {
    return options.find((o) => o.value === currentValue) ?? (!isControlled ? options[0] : undefined);
  }, [options, currentValue, isControlled]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === 'undefined') return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 8;

    if (rect.bottom < 0 || rect.top > vh) {
      setOpen(false);
      return;
    }

    const availW = Math.max(120, vw - pad * 2);
    const minDesired = vw < 640 ? Math.min(220, availW) : Math.min(Math.max(rect.width, 180), availW);
    const width = Math.min(Math.max(rect.width, minDesired), availW);
    const left = Math.max(pad, Math.min(rect.left, vw - width - pad));

    const spaceBelow = Math.max(0, vh - rect.bottom - pad);
    const spaceAbove = Math.max(0, rect.top - pad);
    const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(110, Math.min(280, (openUp ? spaceAbove : spaceBelow) - 4));

    setMenuStyle(
      openUp
        ? { left, width, maxHeight, bottom: vh - rect.top + 4 }
        : { left, width, maxHeight, top: rect.bottom + 4 },
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    const onResize = () => updatePosition();
    const onScroll = (ev: Event) => {
      if (listboxRef.current && ev.target instanceof Node && listboxRef.current.contains(ev.target)) {
        return;
      }
      updatePosition();
    };
    const onPointerDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || listboxRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, updatePosition]);

  // Preserve standard native `<select multiple>` rendering when multi-select is needed
  if (multiple) {
    return (
      <select
        value={value}
        defaultValue={defaultValue}
        onChange={onChange}
        disabled={disabled}
        multiple
        className={className}
        aria-label={ariaLabel}
        title={title}
        id={id}
        name={name}
        required={required}
        {...rest}
      >
        {children}
      </select>
    );
  }

  const commitSelection = (opt: ParsedSelectOption) => {
    if (opt.disabled) return;
    if (!isControlled) {
      setInternalValue(opt.value);
    }
    if (onChange) {
      const synthetic = {
        target: { value: opt.value, name },
        currentTarget: { value: opt.value, name },
      } as unknown as React.ChangeEvent<HTMLSelectElement>;
      onChange(synthetic);
    }
    setOpen(false);
  };

  const toggleOpen = () => {
    if (disabled) return;
    if (!open) {
      const idx = options.findIndex((o) => o.value === currentValue);
      setHighlightIdx(idx >= 0 ? idx : 0);
      updatePosition();
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  const handleKeyDown = (ev: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || options.length === 0) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!open) {
        updatePosition();
        setOpen(true);
      }
      const step = ev.key === 'ArrowDown' ? 1 : -1;
      setHighlightIdx((prev) => {
        let next = prev;
        for (let i = 0; i < options.length; i += 1) {
          next = (next + step + options.length) % options.length;
          if (!options[next]?.disabled) return next;
        }
        return prev;
      });
    } else if (ev.key === 'Enter' || ev.key === ' ') {
      if (open) {
        ev.preventDefault();
        const opt = options[highlightIdx];
        if (opt && !opt.disabled) commitSelection(opt);
      }
    }
  };

  const hasCustomBg = /\bbg-(?!opacity)/.test(className);
  const hasCustomText = /\btext-(slate|gray|zinc|neutral|stone|red|rose|blue|emerald|amber|white|black)/.test(className);
  const displayLabel = selectedOption?.label || options.find((o) => o.value === '')?.label || '';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        disabled={disabled}
        title={title ?? (displayLabel || undefined)}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        data-custom-select="true"
        data-compact-select={compactSelect ? 'true' : undefined}
        onClick={toggleOpen}
        onKeyDown={handleKeyDown}
        className={`inline-flex items-center justify-between gap-1.5 text-left min-w-0 max-w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[#0061F2]/25 ${hasCustomBg ? '' : 'bg-white'} ${hasCustomText ? '' : 'text-slate-900'} ${className}`}
      >
        <span className="truncate flex-1 min-w-0">{displayLabel || '\u00A0'}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
            open ? 'rotate-180 text-[#0061F2]' : ''
          }`}
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={listboxRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              left: `${menuStyle.left}px`,
              width: `${menuStyle.width}px`,
              maxHeight: `${menuStyle.maxHeight}px`,
              ...(menuStyle.top !== undefined ? { top: `${menuStyle.top}px` } : {}),
              ...(menuStyle.bottom !== undefined ? { bottom: `${menuStyle.bottom}px` } : {}),
              zIndex: 9999,
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="overflow-y-auto overflow-x-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl ring-1 ring-slate-900/5"
          >
            {options.length === 0 ? (
              <div className="px-3 py-2 text-xs text-slate-400">No options available</div>
            ) : (
              options.map((opt, idx) => {
                const selected = opt.value === currentValue;
                const active = idx === highlightIdx;
                return (
                  <button
                    key={`${idx}-${opt.value}`}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    disabled={opt.disabled}
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      commitSelection(opt);
                    }}
                    className={`flex w-full items-start justify-between gap-2 rounded-lg px-3 py-2.5 sm:py-2 text-left text-sm sm:text-xs transition-colors whitespace-normal break-words leading-snug ${
                      opt.disabled
                        ? 'cursor-not-allowed text-slate-400 opacity-60'
                        : selected
                        ? 'bg-blue-50 font-semibold text-[#0052CC]'
                        : active
                        ? 'bg-slate-100 text-slate-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="min-w-0 flex-1 break-words">{opt.label}</span>
                    {selected && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0061F2]" />}
                  </button>
                );
              })
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
