/**
 * Copy text with the Clipboard API. Returns false when it is missing or refused
 * (insecure context, permission denied), so the caller can show the text instead
 * (REQ-STU-021). Never throws and never touches the network.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
