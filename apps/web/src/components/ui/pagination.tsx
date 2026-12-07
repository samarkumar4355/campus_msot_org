"use client";

import { useId } from "react";

import { Button } from "./button";
import { ChevronLeftIcon, ChevronRightIcon } from "./icons";

import { cn } from "@/lib/cn";

const countFormat = new Intl.NumberFormat("en-IN");

export interface PaginationProps {
  /** 1-based. */
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];
  className?: string;
}

/** Server pagination controls: range summary (announced politely), previous/next and page size. */
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50, 100],
  className,
}: PaginationProps) {
  const sizeId = useId();
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(page, 1), pageCount);
  const from = total === 0 ? 0 : (current - 1) * pageSize + 1;
  const to = Math.min(current * pageSize, total);

  return (
    <nav
      aria-label="Pagination"
      className={cn("flex flex-wrap items-center justify-between gap-3 text-sm", className)}
    >
      <p aria-live="polite" className="text-text-muted tabular-nums">
        {total === 0
          ? "No results"
          : `Showing ${countFormat.format(from)}–${countFormat.format(to)} of ${countFormat.format(total)}`}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {onPageSizeChange ? (
          <div className="flex items-center gap-2">
            <label htmlFor={sizeId} className="text-text-muted">
              Rows per page
            </label>
            <select
              id={sizeId}
              value={pageSize}
              onChange={(e) => {
                onPageSizeChange(Number(e.target.value));
              }}
              className="rounded-control border border-border-strong bg-surface px-2 py-1 text-foreground"
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={current <= 1}
            onClick={() => {
              onPageChange(current - 1);
            }}
          >
            <ChevronLeftIcon />
            Previous
          </Button>
          <span className="text-text-muted tabular-nums">
            Page {current} of {pageCount}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={current >= pageCount}
            onClick={() => {
              onPageChange(current + 1);
            }}
          >
            Next
            <ChevronRightIcon />
          </Button>
        </div>
      </div>
    </nav>
  );
}
