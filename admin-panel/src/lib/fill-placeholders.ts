/** Fills a dictionary string's `{name}` placeholders, so word order stays the translator's. */
export function fillPlaceholders(
  template: string,
  values: Readonly<Record<string, string | number>>,
): string {
  // A function replacer, because `replaceAll` reads `$&` and `$1` in a value as a pattern.
  return Object.entries(values).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, () => String(value)),
    template,
  );
}
