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
    .map((word) => word.charAt(0).toLocaleUpperCase())
    .join("");
}
