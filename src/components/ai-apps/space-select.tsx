import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type Space = { id: string; name: string };

export function SpaceSelect({
  id,
  label,
  spaces,
  value,
  disabled,
  onChange,
}: {
  id?: string;
  label?: string;
  spaces: Space[];
  value: string;
  disabled?: boolean;
  onChange: (space: string) => void;
}) {
  return (
    <Select value={value} disabled={disabled} onValueChange={onChange}>
      <SelectTrigger id={id} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {spaces.map((space) => (
          <SelectItem key={space.id} value={space.id}>
            {space.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
