/** File-name-safe slug: lowercase ASCII letters, digits and single dashes. */
export function slugify(name: string, maxLength = 40): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
  return slug === '' ? 'scene' : slug;
}

/** `<slug>-<first 12 hash chars>.swf` (REQ-STU-007). */
export function exportFileName(name: string, hash: string): string {
  return `${slugify(name)}-${hash.slice(0, 12)}.swf`;
}
