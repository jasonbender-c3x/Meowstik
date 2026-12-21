import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { seedThoughtBuckets } from "@shared/thoughts";

type ThoughtItem = {
  id: string;
  content: string;
  bucket: string;
  sourceId: string;
  sourceContent: string;
};

export default function ThoughtsPage() {
  const [items, setItems] = useState<ThoughtItem[]>([]);
  const [wall, setWall] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/thoughts", { credentials: "include" });
      if (!response.ok) throw new Error("Could not load thoughts");
      const data = await response.json();
      setItems(data.items);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load thoughts");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!wall.trim()) return;
    setSaving(true);
    setError("");
    try {
      const tokenResponse = await fetch("/api/thoughts/csrf-token", { credentials: "include" });
      if (!tokenResponse.ok) throw new Error("Could not verify this request");
      const { csrfToken } = await tokenResponse.json();
      const response = await fetch("/api/thoughts", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
        body: JSON.stringify({ content: wall }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not organize thoughts");
      setWall("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not organize thoughts");
    } finally {
      setSaving(false);
    }
  }

  const query = search.trim().toLocaleLowerCase();
  const matching = items.filter((item) =>
    [item.content, item.bucket, item.sourceContent].some((value) => value.toLocaleLowerCase().includes(query)));
  const buckets = [...new Set([...seedThoughtBuckets, ...matching.map((item) => item.bucket)])];

  return (
    <main className="container mx-auto max-w-4xl space-y-6 p-4 md:p-8">
      <header className="space-y-2">
        <Link href="/" className="underline">Back to chat</Link>
        <h1 className="text-3xl font-bold">Thought buckets</h1>
        <p className="text-muted-foreground">Paste a wall of thought to organize it. Submitted text is sent to Vertex AI. Review items before deciding whether to create issues.</p>
      </header>
      <form className="space-y-3" onSubmit={submit}>
        <label htmlFor="thought-wall" className="font-medium">Your message</label>
        <Textarea id="thought-wall" value={wall} onChange={(event) => setWall(event.target.value)} maxLength={20000} required rows={7} />
        <Button type="submit" disabled={saving}>{saving ? "Organizing…" : "Organize thoughts"}</Button>
      </form>
      <label htmlFor="thought-search" className="block font-medium">Search thoughts and sources</label>
      <Input id="thought-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search" />
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {loading ? <p>Loading thoughts…</p> : (
        <div className="space-y-5">
          {buckets.map((bucket) => {
            const bucketItems = matching.filter((item) => item.bucket === bucket);
            if (!bucketItems.length && query) return null;
            return (
              <section key={bucket} className="rounded-md border p-4">
                <h2 className="font-semibold">{bucket} ({bucketItems.length})</h2>
                {bucketItems.length > 0 && <ul className="mt-2 space-y-3">
                  {bucketItems.map((item) => (
                    <li key={item.id}>
                      <p className="whitespace-pre-wrap">{item.content}</p>
                      <details className="text-sm text-muted-foreground">
                        <summary className="cursor-pointer">Original message</summary>
                        <p className="whitespace-pre-wrap">{item.sourceContent}</p>
                      </details>
                    </li>
                  ))}
                </ul>}
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}
