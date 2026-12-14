const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** By grapheme: `charAt` would split a letter outside the BMP. */
function firstGrapheme(word: string): string {
  for (const { segment } of graphemes.segment(word)) return segment;
  return "";
}

/**
 * Up to two capital letters for an avatar: `"Lucía García"` -> `"LG"`,
 * `"lucia.garcia@ual.es"` -> `"LG"`, `"ana@ual.es"` -> `"A"`.
 */
export function initials(nameOrEmail: string): string {
  const [name = ""] = nameOrEmail.split("@");
  return name
    .split(/[\s._-]+/)
    .filter((word) => word !== "")
    .slice(0, 2)
    .map((word) => firstGrapheme(word).toLocaleUpperCase())
    .join("");
}
