import { cn } from "cn";

import { ToggleGroup, ToggleGroupItem } from "#components/toggle-group";

type Language<T extends string> = {
  /** The app's locale, also the button's `lang`. */
  value: T;
  /** The language's own name ("Español"), so anyone finds theirs. */
  label: string;
};

type LanguageToggleProps<T extends string> = {
  languages: readonly Language<T>[];
  value: T;
  onValueChange: (value: T) => void;
  /** Accessible name of the group, already translated by the app. */
  label: string;
  className?: string;
};

/**
 * Every language side by side, the current one pressed: for screens with
 * room, where the header's `LanguageMenu` would hide them. The app owns the
 * locale and its persistence.
 */
function LanguageToggle<T extends string>({
  languages,
  value,
  onValueChange,
  label,
  className,
}: LanguageToggleProps<T>) {
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      onValueChange={([next]) => {
        // Pressing the current language again would leave none selected.
        const language = languages.find((option) => option.value === next);
        if (language) onValueChange(language.value);
      }}
      size="sm"
      className={cn("text-muted-foreground", className)}
    >
      {languages.map((language) => (
        <ToggleGroupItem
          key={language.value}
          value={language.value}
          lang={language.value}
          className="aria-pressed:bg-secondary aria-pressed:text-secondary-foreground"
        >
          {language.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export { LanguageToggle };
