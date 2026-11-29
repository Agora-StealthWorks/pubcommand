/** Where Chrome's sign-in window may send the key: the extension's own chromiumapp.org address. */
export function extensionRedirect(value: string | undefined): string | null {
  return value && /^https:\/\/[a-p]{32}\.chromiumapp\.org\/connected$/.test(value) ? value : null;
}

export function extensionState(value: string | undefined): string | null {
  return value && /^[A-Za-z0-9_-]{8,80}$/.test(value) ? value : null;
}
