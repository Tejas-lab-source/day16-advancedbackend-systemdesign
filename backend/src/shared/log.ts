// Every line starts with [CQRS] and the part that is speaking, so the logs read like a story.
export function createLogger(part: string) {
  return (message: string) => console.log(`[CQRS] [${part}] ${message}`);
}

export function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
