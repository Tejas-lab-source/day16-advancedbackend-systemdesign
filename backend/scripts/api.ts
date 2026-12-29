// Shared by demo.ts and bench.ts. Both use the same public URLs as the dashboard.
const base = `${process.env.BASE_URL ?? "http://localhost:8080"}/api`;

export async function get<T>(path: string): Promise<T> {
  return parse<T>(await fetch(base + path), path);
}

export async function post<T>(path: string, body: unknown = {}): Promise<T> {
  return parse<T>(await fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }), path);
}

async function parse<T>(response: Response, path: string): Promise<T> {
  if (!response.ok) throw new Error(`${path} answered HTTP ${response.status}: ${await response.text()}`);
  return (await response.json()) as T;
}
