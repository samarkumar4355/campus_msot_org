import type { MemberPreview } from "@campus-msot/core/dal";

import { SafeExternalLink } from "@/components/ui/safe-external-link";

interface MemberPreviewCardProps {
  readonly preview: MemberPreview;
}

export function MemberPreviewCard({ preview }: MemberPreviewCardProps) {
  return (
    <div
      className="rounded-card border border-border-subtle bg-card-bg p-4 [overflow-wrap:anywhere]"
      data-testid="member-preview"
      aria-label="Preview of your profile as other students see it"
    >
      <p className="text-lg font-semibold">{preview.fullName}</p>
      <p className="text-sm text-text-muted">
        {[preview.campusLabel, preview.batchLabel, preview.track].filter(Boolean).join(" · ")}
      </p>
      {preview.bio ? (
        <p className="mt-3 whitespace-pre-wrap text-sm">{preview.bio}</p>
      ) : (
        <p className="mt-3 text-sm text-text-muted">No bio added yet.</p>
      )}
      {preview.skills.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2 text-xs" aria-label="Skills">
          {preview.skills.map((skill) => (
            <li key={skill} className="rounded-control border border-border-subtle px-2 py-0.5">
              {skill}
            </li>
          ))}
        </ul>
      ) : null}
      {preview.interests.length > 0 ? (
        <p className="mt-3 text-sm">Interests: {preview.interests.join(", ")}</p>
      ) : null}
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Links">
        {preview.links.map((link, index) => (
          <li key={`${index}:${link.url}`}>
            <SafeExternalLink href={link.url}>{link.label}</SafeExternalLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
