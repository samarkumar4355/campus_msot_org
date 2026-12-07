import Image from "next/image";

import styles from "./practice-theme.module.css";

import type { PracticeTrack } from "@/lib/practice-catalog";

const defaultSizes = "(max-width: 640px) 100vw, (max-width: 1279px) 50vw, 33vw";

export function PracticeTrackCover({
  track,
  eager = false,
  sizes = defaultSizes,
}: {
  track: PracticeTrack;
  eager?: boolean;
  sizes?: string;
}) {
  return (
    <span className="relative mb-4 block h-28 w-full overflow-hidden rounded-control">
      <Image
        src={`/practice/tracks/${track.slug}.jpg`}
        alt=""
        fill
        loading={eager ? "eager" : "lazy"}
        sizes={sizes}
        className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
      <span aria-hidden="true" className={styles.coverShade} />
      <span className={styles.coverBadge}>Track outline</span>
    </span>
  );
}
