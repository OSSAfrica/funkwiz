import { BlocksAvatar } from "@winkfold/avatars/blocks";
import { cn } from "@/lib/utils";

/**
 * Decorative: always shown beside the person's name. Faces are drawn locally
 * from `seed`, so names are never sent to an avatar service.
 */
export function PersonAvatar({
  seed,
  photo,
  size = 32,
  className,
}: {
  seed: string;
  photo?: string | null;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-avatar={photo ? "photo" : "generated"}
      className={cn("inline-flex shrink-0", className)}
      style={{ width: size, height: size }}
    >
      {photo ? (
        <img
          src={photo}
          alt=""
          width={size}
          height={size}
          className="size-full rounded-full object-cover"
        />
      ) : (
        <BlocksAvatar
          name={seed.trim().toLowerCase()}
          size={size}
          shape="circle"
          motion="hover"
        />
      )}
    </span>
  );
}
