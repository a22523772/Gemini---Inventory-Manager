import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Product } from '../lib/db';
import { Search, X, Check, ChevronDown, Sparkles, Package } from 'lucide-react';
import { cn } from '../lib/utils';
import { parseSpecifications } from '../store/useStore';

interface SearchableProductComboboxProps {
  value: string;
  products: Product[];
  onSelect: (product: Product, specification?: string) => void;
  onClear: () => void;
  placeholder?: string;
  className?: string;
}

export default function SearchableProductCombobox({
  value,
  products,
  onSelect,
  onClear,
  placeholder = '輸入品名/代號搜尋系統商品...',
  className
}: SearchableProductComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const matchedProduct = useMemo(() => {
    return products.find(p => p.product_id === value);
  }, [products, value]);

  // Filter products based on search query (name, product_id, barcode, specification, category)
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return products.slice(0, 30);
    }
    return products
      .filter(p => 
        p.name.toLowerCase().includes(q) ||
        p.product_id.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)) ||
        (p.specification && p.specification.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q))
      )
      .slice(0, 40);
  }, [products, searchQuery]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div ref={containerRef} className={cn("relative w-full", className)}>
      {matchedProduct ? (
        <div className="flex items-center justify-between gap-2 min-h-[44px] md:min-h-[36px] bg-emerald-500/10 border border-emerald-500/30 rounded-xl md:rounded-lg px-2.5 py-1.5 md:py-1 text-xs text-emerald-700 dark:text-emerald-300">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="font-mono text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 rounded font-semibold shrink-0">
              {matchedProduct.product_id}
            </span>
            <span className="font-semibold text-[var(--text-primary)] truncate text-sm md:text-xs" title={matchedProduct.name}>
              {matchedProduct.name}
            </span>
            {matchedProduct.specification && (
              <span className="text-[11px] text-emerald-600 dark:text-emerald-400 truncate shrink-0">
                · {matchedProduct.specification}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setIsOpen(true);
                setTimeout(() => inputRef.current?.focus(), 50);
              }}
              className="text-xs md:text-[11px] text-sky-600 dark:text-sky-400 hover:underline px-2 py-1 cursor-pointer font-medium"
              title="更換綁定的商品"
            >
              更換
            </button>
            <button
              type="button"
              onClick={onClear}
              className="text-[var(--text-muted)] hover:text-rose-600 dark:hover:text-rose-400 p-1.5 md:p-1 rounded-md hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              title="取消系統商品綁定"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="relative flex items-center">
          <Search className="w-4 h-4 md:w-3.5 md:h-3.5 text-[var(--text-muted)] absolute left-3 md:left-2.5 pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (!isOpen) setIsOpen(true);
            }}
            onFocus={() => setIsOpen(true)}
            placeholder={placeholder}
            className="ds-input pl-9 md:pl-8 pr-9 md:pr-8"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1.5 md:p-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsOpen(!isOpen)}
              className="absolute right-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1.5 md:p-1 cursor-pointer"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl shadow-2xl z-50 max-h-64 overflow-y-auto custom-scrollbar divide-y divide-[var(--border-hairline)]">
          <div className="px-3 py-1.5 bg-[var(--bg-surface-elevated)] text-[11px] text-[var(--text-muted)] flex items-center justify-between font-semibold">
            <span className="tabular-nums">找到 {filteredProducts.length} 個相符商品</span>
            {searchQuery && (
              <span className="text-sky-600 dark:text-sky-400">關鍵字: "{searchQuery}"</span>
            )}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="p-4 text-center text-xs text-[var(--text-muted)] space-y-1">
              <Package className="w-5 h-5 mx-auto opacity-50" />
              <p>查無相符商品</p>
              <p className="text-[11px]">可直接保留原本單據品名入庫，或嘗試其他關鍵字</p>
            </div>
          ) : (
            filteredProducts.map(p => {
              const subSpecs = parseSpecifications(p.specification);
              const hasMultipleSpecs = subSpecs.length > 1;

              return (
                <div
                  key={p.product_id}
                  onClick={() => {
                    onSelect(p);
                    setIsOpen(false);
                    setSearchQuery('');
                  }}
                  className={cn(
                    "p-3 md:p-2.5 hover:bg-[var(--bg-surface-hover)] cursor-pointer transition-colors flex flex-col gap-1.5 text-left",
                    p.product_id === value && "bg-emerald-500/10"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                          {p.product_id}
                        </span>
                        <span className="text-[var(--text-muted)]">·</span>
                        <span className="font-semibold text-sm md:text-xs text-[var(--text-primary)]">
                          {p.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[var(--text-muted)] flex-wrap">
                        {p.specification && <span>規格 {p.specification}</span>}
                        {p.category && <span>· {p.category}</span>}
                        {p.barcode && <span className="font-mono">· {p.barcode}</span>}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono tabular-nums font-semibold text-xs text-amber-600 dark:text-amber-400">
                        ${p.cost_price || 0}
                      </div>
                      {p.product_id === value && (
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-0.5 justify-end mt-0.5">
                          <Check className="w-3 h-3" /> 已選
                        </span>
                      )}
                    </div>
                  </div>

                  {hasMultipleSpecs && (
                    <div className="mt-1 pt-1.5 border-t border-[var(--border-hairline)] flex items-center gap-1.5 flex-wrap" onClick={(e) => e.stopPropagation()}>
                      <span className="text-[11px] text-[var(--text-muted)] font-medium">指定規格:</span>
                      {subSpecs.map(spec => (
                        <button
                          key={spec}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelect(p, spec);
                            setIsOpen(false);
                            setSearchQuery('');
                          }}
                          className="min-h-[32px] md:min-h-[26px] px-2.5 py-0.5 rounded-md text-xs md:text-[11px] font-semibold bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25 transition-colors cursor-pointer"
                          title={`單獨加入規格：${spec}`}
                        >
                          + {spec}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelect(p);
                          setIsOpen(false);
                          setSearchQuery('');
                        }}
                        className="min-h-[32px] md:min-h-[26px] px-2.5 py-0.5 rounded-md text-xs md:text-[11px] font-semibold bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] border border-[var(--border-hairline)] transition-colors cursor-pointer"
                        title="一次加入全部規格"
                      >
                        + 全部規格
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
