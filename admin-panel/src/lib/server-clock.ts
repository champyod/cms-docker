/** The server's clock reading, kept outside component render so JSX stays pure. */
export function serverNowMs(): number {
  return Date.now();
}
