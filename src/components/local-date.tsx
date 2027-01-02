import { useHydrated } from "@/lib/use-hydrated";

/** The server doesn't know the reader's time zone, so it writes the UTC date. */
export function LocalDate({
  at,
  time = false,
}: {
  at: Date | number | string;
  time?: boolean;
}) {
  const hydrated = useHydrated();
  const date = new Date(at);
  return (
    <time dateTime={date.toISOString()}>
      {hydrated
        ? date.toLocaleString(undefined, {
            dateStyle: "long",
            ...(time ? { timeStyle: "short" } : {}),
          })
        : date.toISOString().slice(0, 10)}
    </time>
  );
}
