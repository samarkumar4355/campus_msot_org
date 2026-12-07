import type { SVGProps } from "react";

import { cn } from "@/lib/cn";

/**
 * A small inline icon set (24×24 grid, 2 px stroke, currentColor), so no icon library is needed.
 * Icons are decorative (`aria-hidden`); the text next to them carries the meaning (plan.md §15.3).
 */
type IconProps = Omit<SVGProps<SVGSVGElement>, "children">;

function createIcon(name: string, paths: React.ReactNode) {
  function Icon({ className, ...props }: IconProps) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        data-icon={name}
        className={cn("size-4 shrink-0", className)}
        {...props}
      >
        {paths}
      </svg>
    );
  }
  Icon.displayName = `${name}Icon`;
  return Icon;
}

export const CheckIcon = createIcon("check", <path d="M20 6 9 17l-5-5" />);
export const CheckCircleIcon = createIcon(
  "check-circle",
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="m8.5 12 2.5 2.5 4.5-5" />
  </>,
);
export const AlertTriangleIcon = createIcon(
  "alert-triangle",
  <>
    <path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
    <path d="M12 9v4M12 17h.01" />
  </>,
);
export const XCircleIcon = createIcon(
  "x-circle",
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="m15 9-6 6M9 9l6 6" />
  </>,
);
export const InfoIcon = createIcon(
  "info",
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 16v-4M12 8h.01" />
  </>,
);
export const ClockIcon = createIcon(
  "clock",
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </>,
);
export const LinkIcon = createIcon(
  "link",
  <>
    <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
    <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
  </>,
);
export const LockIcon = createIcon(
  "lock",
  <>
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </>,
);
export const MinusCircleIcon = createIcon(
  "minus-circle",
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12h8" />
  </>,
);
export const XIcon = createIcon("x", <path d="M18 6 6 18M6 6l12 12" />);
export const ArrowUpIcon = createIcon("arrow-up", <path d="M12 19V5M5 12l7-7 7 7" />);
export const ArrowDownIcon = createIcon("arrow-down", <path d="M12 5v14M19 12l-7 7-7-7" />);
export const ArrowUpDownIcon = createIcon("arrow-up-down", <path d="m7 15 5 5 5-5M7 9l5-5 5 5" />);
export const ChevronLeftIcon = createIcon("chevron-left", <path d="m15 18-6-6 6-6" />);
export const ChevronRightIcon = createIcon("chevron-right", <path d="m9 18 6-6-6-6" />);
export const MenuIcon = createIcon("menu", <path d="M4 6h16M4 12h16M4 18h16" />);
export const FilterIcon = createIcon("filter", <path d="M3 5h18l-7 8v6l-4 2v-8L3 5Z" />);
export const ColumnsIcon = createIcon(
  "columns",
  <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M9 4v16M15 4v16" />
  </>,
);
export const ChevronDownIcon = createIcon("chevron-down", <path d="m6 9 6 6 6-6" />);
export const ExternalLinkIcon = createIcon(
  "external-link",
  <>
    <path d="M15 3h6v6M10 14 21 3" />
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
  </>,
);
export const RefreshIcon = createIcon(
  "refresh",
  <>
    <path d="M21 12a9 9 0 0 1-15.4 6.4L3 16" />
    <path d="M3 12a9 9 0 0 1 15.4-6.4L21 8" />
    <path d="M21 3v5h-5M3 21v-5h5" />
  </>,
);
export const DownloadIcon = createIcon(
  "download",
  <>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <path d="m7 10 5 5 5-5M12 15V3" />
  </>,
);
export const InboxIcon = createIcon(
  "inbox",
  <>
    <path d="M22 12h-6l-2 3h-4l-2-3H2" />
    <path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1Z" />
  </>,
);

/** Spinner: decorative and hidden from assistive tech; motion stops under prefers-reduced-motion. */
export function SpinnerIcon({ className, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      data-icon="spinner"
      className={cn("size-4 shrink-0 motion-safe:animate-spin", className)}
      {...props}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity={0.25} strokeWidth={3} />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
    </svg>
  );
}
