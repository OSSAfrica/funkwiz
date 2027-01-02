import { Building2 } from "lucide-react";

/** Decorative: the workspace's name is always written beside it. */
export function WorkspaceLogo({
  logo,
  size,
}: {
  logo: string | null;
  size: number;
}) {
  return logo ? (
    <img
      src={logo}
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-lg outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
    />
  ) : (
    <Building2
      size={Math.round(size * 0.65)}
      className="shrink-0 text-primary"
      aria-hidden="true"
    />
  );
}
