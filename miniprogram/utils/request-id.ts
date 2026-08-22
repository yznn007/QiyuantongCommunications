export function createRequestId(random: () => number = Math.random): string {
  const suffix = String(Math.floor(random() * 1_000_000)).padStart(6, '0');
  return String(Date.now()) + '-' + suffix;
}
