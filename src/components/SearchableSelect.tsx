import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';

export interface SearchableSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SearchableSelectProps {
  value?: string | number;
  onChange?: (e: { target: { value: string } }) => void;
  onValueChange?: (value: string) => void;
  options?: SearchableSelectOption[];
  children?: React.ReactNode;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  allowCreate?: boolean;
  onCreateOption?: (newValue: string) => void;
  createLabelPrefix?: string;
  'aria-label'?: string;
  id?: string;
  name?: string;
}

function extractNodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return '';
}

interface OptionChildProps {
  value?: string | number;
  disabled?: boolean;
  children?: React.ReactNode;
}

function collectOptionsFromChildren(children: React.ReactNode): SearchableSelectOption[] {
  const result: SearchableSelectOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    const props = child.props as OptionChildProps;
    if (child.type === 'option') {
      const label = extractNodeText(props.children).trim();
      const rawVal = props.value !== undefined ? String(props.value) : label;
      result.push({
        value: rawVal,
        label: label || rawVal,
        disabled: Boolean(props.disabled),
      });
    } else if (child.type === 'optgroup' || child.type === React.Fragment) {
      result.push(...collectOptionsFromChildren(props.children));
    }
  });
  return result;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value = '',
  onChange,
  onValueChange,
  options,
  children,
  className = '',
  disabled = false,
  required = false,
  placeholder = '-- Pilih --',
  searchPlaceholder = 'Ketik untuk mencari...',
  emptyText = 'Tidak ada pilihan yang cocok.',
  allowCreate = false,
  onCreateOption,
  createLabelPrefix = 'Simpan & pilih penyedia baru:',
  'aria-label': ariaLabel,
  id,
  name,
}) => {
  const strValue = value === null || value === undefined ? '' : String(value);

  const parsedOptions = useMemo(() => {
    if (options) return options;
    return collectOptionsFromChildren(children);
  }, [options, children]);

  // Ensure if allowCreate is enabled and strValue isn't in parsedOptions yet, we still display it
  const effectiveOptions = useMemo(() => {
    if (!allowCreate || !strValue) return parsedOptions;
    const exists = parsedOptions.some((o) => o.value === strValue);
    if (exists) return parsedOptions;
    return [{ value: strValue, label: strValue }, ...parsedOptions];
  }, [allowCreate, parsedOptions, strValue]);

  const selectedOption = useMemo(
    () => effectiveOptions.find((o) => o.value === strValue),
    [effectiveOptions, strValue],
  );

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    openUpward: boolean;
  }>({ top: 0, left: 0, width: 260, openUpward: false });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return effectiveOptions;
    const tokens = q.split(/\s+/).filter(Boolean);
    return effectiveOptions.filter((opt) => {
      const haystack = `${opt.label} ${opt.value}`.toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [effectiveOptions, query]);

  const trimmedQuery = query.trim();
  const canCreateQuery =
    allowCreate &&
    trimmedQuery.length > 0 &&
    !effectiveOptions.some((o) => o.label.toLowerCase() === trimmedQuery.toLowerCase());

  const updateMenuPosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const minMenuWidth = Math.max(rect.width, 250);
    const maxAllowedWidth = Math.min(window.innerWidth - 16, Math.max(rect.width, 480));
    const width = Math.min(minMenuWidth, maxAllowedWidth);
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < 260 && spaceAbove > spaceBelow;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const top = openUpward ? Math.max(8, rect.top - 6) : rect.bottom + 6;
    setMenuPos({ top, left, width, openUpward });
  };

  useEffect(() => {
    if (!isOpen) return;
    updateMenuPosition();
    setHighlightIdx(0);
    const focusTimer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    const handleReposition = () => updateMenuPosition();
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setIsOpen(false);
    };

    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    document.addEventListener('mousedown', handleOutside);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      document.removeEventListener('mousedown', handleOutside);
    };
  }, [isOpen]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query]);

  const emitChange = (nextVal: string) => {
    onChange?.({ target: { value: nextVal } });
    onValueChange?.(nextVal);
  };

  const handleSelectOption = (opt: SearchableSelectOption) => {
    if (opt.disabled) return;
    emitChange(opt.value);
    setIsOpen(false);
    setQuery('');
  };

  const handleCreate = () => {
    if (!canCreateQuery) return;
    onCreateOption?.(trimmedQuery);
    emitChange(trimmedQuery);
    setIsOpen(false);
    setQuery('');
  };

  const displayLabel = selectedOption
    ? selectedOption.label
    : strValue || parsedOptions[0]?.label || placeholder;

  const isEmptySelection = !strValue;

  const totalNavigableCount = filteredOptions.length + (canCreateQuery ? 1 : 0);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalNavigableCount > 0) {
        setHighlightIdx((prev) => (prev + 1) % totalNavigableCount);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalNavigableCount > 0) {
        setHighlightIdx((prev) => (prev - 1 + totalNavigableCount) % totalNavigableCount);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (canCreateQuery && (filteredOptions.length === 0 || highlightIdx === 0)) {
        handleCreate();
        return;
      }
      const offset = canCreateQuery ? 1 : 0;
      const opt = filteredOptions[highlightIdx - offset];
      if (opt && !opt.disabled) {
        handleSelectOption(opt);
      }
    }
  };

  const portalMenu =
    isOpen && !disabled && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            style={{
              position: 'fixed',
              left: menuPos.left,
              width: menuPos.width,
              ...(menuPos.openUpward
                ? { bottom: window.innerHeight - menuPos.top }
                : { top: menuPos.top }),
              zIndex: 9999,
            }}
            className="bg-white border border-slate-300 rounded-xl shadow-xl overflow-hidden text-slate-900"
          >
            {/* Search Box */}
            <div className="p-2 border-b border-slate-200 bg-slate-50 flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={searchPlaceholder}
                className="w-full text-xs bg-white border border-slate-200 rounded-md px-2 py-1.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  className="p-1 rounded text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="Hapus pencarian"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Options List */}
            <div className="max-h-60 overflow-y-auto py-1 divide-y divide-slate-50">
              {canCreateQuery && (
                <button
                  type="button"
                  onClick={handleCreate}
                  className={`w-full text-left px-3 py-2 text-xs flex items-center gap-2 cursor-pointer transition-colors ${
                    highlightIdx === 0
                      ? 'bg-[#288C54] text-white'
                      : 'bg-emerald-50 text-[#1B4D35] hover:bg-emerald-100'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate font-semibold">
                    {createLabelPrefix} &ldquo;{trimmedQuery}&rdquo;
                  </span>
                </button>
              )}

              {filteredOptions.length === 0 && !canCreateQuery ? (
                <div className="px-3 py-4 text-center text-xs text-slate-500">{emptyText}</div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const navIndex = idx + (canCreateQuery ? 1 : 0);
                  const isSelected = opt.value === strValue;
                  const isHighlighted = navIndex === highlightIdx;
                  return (
                    <button
                      key={`${opt.value}_${idx}`}
                      type="button"
                      disabled={opt.disabled}
                      onMouseEnter={() => setHighlightIdx(navIndex)}
                      onClick={() => handleSelectOption(opt)}
                      className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors ${
                        opt.disabled
                          ? 'opacity-45 cursor-not-allowed text-slate-400'
                          : isSelected
                            ? 'bg-sky-50 text-blue-700 font-semibold cursor-pointer'
                            : isHighlighted
                              ? 'bg-slate-100 text-slate-900 cursor-pointer'
                              : 'text-slate-700 hover:bg-slate-50 cursor-pointer'
                      }`}
                    >
                      <span className="break-words leading-snug">{opt.label}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )
      : null;

  const hasFullWidth = /\bw-full\b/.test(className);
  return (
    <div className={`relative ${hasFullWidth ? 'block w-full' : 'inline-block'}`}>
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={strValue}
          onChange={() => {}}
          style={{
            position: 'absolute',
            width: 1,
            height: 1,
            bottom: 0,
            left: '50%',
            opacity: 0,
            pointerEvents: 'none',
          }}
        />
      )}
      <button
        ref={triggerRef}
        id={id}
        name={name}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => {
          if (!disabled) setIsOpen((prev) => !prev);
        }}
        className={`flex items-center justify-between gap-2 text-left cursor-pointer disabled:cursor-not-allowed ${className}`}
      >
        <span className={`truncate ${isEmptySelection && !selectedOption ? 'text-slate-400' : ''}`}>
          {displayLabel}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-slate-500 transition-transform ${
            isOpen ? 'rotate-180 text-blue-600' : ''
          }`}
        />
      </button>
      {portalMenu}
    </div>
  );
};
