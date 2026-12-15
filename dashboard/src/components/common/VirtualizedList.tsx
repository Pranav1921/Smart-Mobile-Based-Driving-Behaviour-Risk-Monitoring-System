import React, { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

interface VirtualizedListProps<T> {
  items: T[];
  estimateHeight?: number;
  maxContainerHeight?: number | string;
  renderItem: (item: T, index: number) => React.ReactNode;
  emptyMessage?: string;
  className?: string;
}

/**
 * High-performance virtualized list using @tanstack/react-virtual.
 * Only renders visible rows in the viewport, ensuring 60fps scrolling with zero DOM lag.
 */
export function VirtualizedList<T>({
  items,
  estimateHeight = 56,
  maxContainerHeight = 420,
  renderItem,
  emptyMessage = 'No records available.',
  className = '',
}: VirtualizedListProps<T>) {
  const parentRef = useRef<HTMLDivElement>(null);

  const rowVirtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateHeight,
    overscan: 5,
  });

  if (items.length === 0) {
    return (
      <div className="py-8 text-center text-slate-500 font-mono text-xs">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div
      ref={parentRef}
      className={`overflow-auto relative ${className}`}
      style={{
        maxHeight: typeof maxContainerHeight === 'number' ? `${maxContainerHeight}px` : maxContainerHeight,
        willChange: 'transform',
      }}
    >
      <div
        style={{
          height: `${rowVirtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const item = items[virtualRow.index];
          return (
            <div
              key={virtualRow.key}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start}px)`,
              }}
            >
              {renderItem(item, virtualRow.index)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
