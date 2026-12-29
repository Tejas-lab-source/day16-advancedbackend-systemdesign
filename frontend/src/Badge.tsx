type Tone = "good" | "warning" | "critical";
const ICONS: Record<Tone, string> = { good: "✓", warning: "⚠", critical: "✕" };

export function Badge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={`badge ${tone}`}><b aria-hidden>{ICONS[tone]}</b> {children}</span>;
}

export function Freshness({ stale }: { stale: boolean }) {
  return stale ? <Badge tone="warning">Stale</Badge> : <Badge tone="good">Up to date</Badge>;
}
