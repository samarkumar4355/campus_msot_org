"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useState, type ReactNode } from "react";

import { Modal } from "@/components/ui/modal";

interface StudentProfileModalProps {
  readonly slug: string;
  readonly title: string;
  readonly description?: string;
  readonly children: ReactNode;
}

export function StudentProfileModal({
  slug,
  title,
  description,
  children,
}: StudentProfileModalProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(true);
  const [opener] = useState<HTMLElement | null>(() =>
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );

  const normalizedPathname = pathname ? decodeURIComponent(pathname) : "";
  const expectedPath = `/app/students/${slug}`;
  const isRouteActive = normalizedPathname === expectedPath;

  const restoreFocusAndGoBack = useCallback(() => {
    setOpen(false);
    router.back();
    if (opener?.isConnected) {
      requestAnimationFrame(() => {
        if (opener.isConnected) opener.focus({ preventScroll: true });
      });
    }
  }, [opener, router]);

  if (!isRouteActive || !open) {
    return null;
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) restoreFocusAndGoBack();
      }}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        if (event.currentTarget instanceof HTMLElement) {
          event.currentTarget.focus({ preventScroll: true });
        }
      }}
      title={title}
      description={description}
      size="lg"
      className="max-w-4xl"
    >
      {children}
    </Modal>
  );
}
