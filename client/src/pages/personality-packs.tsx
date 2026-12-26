import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { ArrowLeft, Download, Search, ShoppingBag, Upload } from "lucide-react";
import { personalityPackSchema, type PersonalityPack } from "@shared/personality-packs";
import { userSettingsPatchSchema } from "@shared/user-settings";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { getUserSettings, updateUserSettings } from "@/lib/user-settings";

export default function PersonalityPacksPage() {
  const [packs, setPacks] = useState<PersonalityPack[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/personality-packs")
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load personality packs.");
        const data = await response.json();
        setPacks(data.packs);
      })
      .catch(() => setStatus("The marketplace catalog could not be loaded."));
  }, []);

  const filteredPacks = packs.filter((pack) =>
    [pack.name, pack.description, pack.category, pack.creator, ...pack.tags]
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  const downloadPack = (pack: PersonalityPack) => {
    const file = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${pack.id}.personality-pack.json`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const installPack = async (pack: PersonalityPack) => {
    setLoading(pack.id);
    setStatus("");
    try {
      const csrfResponse = await fetch("/api/personality-packs/csrf-token", {
        credentials: "include",
      });
      if (!csrfResponse.ok) throw new Error("Could not verify this request.");
      const { csrfToken } = await csrfResponse.json();
      const response = await fetch(
        pack.id.startsWith("imported-")
          ? "/api/personality-packs/install"
          : `/api/personality-packs/${encodeURIComponent(pack.id)}/install`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrfToken,
          },
          credentials: "include",
          body: pack.id.startsWith("imported-") ? JSON.stringify(pack) : undefined,
        },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not install this pack.");

      const voicePatch = userSettingsPatchSchema.safeParse({ ttsVoice: pack.voiceConfiguration.voice });
      if (!voicePatch.success) {
        setStatus(`${pack.name} is installed, but its voice is not supported as a default voice.`);
        return;
      }

      try {
        await getUserSettings();
        await updateUserSettings(voicePatch.data);
        setStatus(`${pack.name} is installed on your default agent.`);
      } catch {
        setStatus(`${pack.name} is installed, but its settings could not be saved.`);
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not install this pack.");
    } finally {
      setLoading(null);
    }
  };

  const importPack = async (file?: File) => {
    if (!file) return;
    setStatus("");
    try {
      if (file.size > 50000) throw new Error("Pack files must be 50 KB or smaller.");
      const parsed = personalityPackSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) throw new Error("This file is not a valid personality pack.");
      if (parsed.data.priceUsd > 0) {
        throw new Error("Paid pack checkout is not available yet. Import a free pack instead.");
      }

      const pack = { ...parsed.data, id: `imported-${parsed.data.id.slice(0, 71)}` };
      setPacks((current) => [
        ...current.filter((item) => item.id !== pack.id),
        pack,
      ]);
      setStatus(`Imported “${pack.name}”. Install it when you’re ready.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not import this pack.");
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  return (
    <main className="min-h-screen bg-background">
      <header className="border-b bg-card px-4 py-3">
        <div className="mx-auto flex max-w-6xl items-center gap-4">
          <Link href="/">
            <Button variant="ghost" size="icon" aria-label="Back to chat">
              <ArrowLeft />
            </Button>
          </Link>
          <div className="flex-1">
            <h1 className="flex items-center gap-2 text-xl font-semibold">
              <ShoppingBag className="h-5 w-5 text-primary" />
              Personality Packs
            </h1>
            <p className="text-sm text-muted-foreground">
              Download a starting personality, constitution, memory reference, and voice setup.
            </p>
          </div>
          <Button variant="outline" onClick={() => fileInput.current?.click()}>
            <Upload className="h-4 w-4" />
            Import pack
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            className="hidden"
            aria-label="Import personality pack JSON"
            onChange={(event) => void importPack(event.target.files?.[0])}
          />
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <section className="rounded-lg border bg-muted/20 p-4 text-sm">
          <p className="font-medium">Community sharing and paid packs</p>
          <p className="mt-1 text-muted-foreground">
            Export packs as JSON to share them with others. Paid checkout and creator payouts are not
            configured yet; no charges are made here. Free packs can be installed now.
          </p>
        </section>

        <div className="relative max-w-md">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search packs"
            className="pl-9"
            aria-label="Search personality packs"
          />
        </div>

        {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}

        <section className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredPacks.map((pack) => (
            <Card key={pack.id} className="flex flex-col">
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <CardTitle>{pack.name}</CardTitle>
                  <Badge variant="secondary">{pack.priceUsd === 0 ? "Free" : `$${pack.priceUsd.toFixed(2)}`}</Badge>
                </div>
                <CardDescription>{pack.description}</CardDescription>
                <p className="text-xs text-muted-foreground">By {pack.creator} · {pack.category}</p>
              </CardHeader>
              <CardContent className="flex-1 space-y-3">
                <div className="flex flex-wrap gap-1">
                  {pack.tags.map((tag) => <Badge key={tag} variant="outline">{tag}</Badge>)}
                </div>
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium">Preview pack contents</summary>
                  <div className="mt-3 space-y-3 text-muted-foreground">
                    <p><strong>Personality:</strong> {pack.systemPrompt}</p>
                    <p><strong>Constitution:</strong> {pack.constitution}</p>
                    <p><strong>Memory:</strong> {pack.memoryDataset}</p>
                    <p><strong>Voice:</strong> {pack.voiceConfiguration.provider} · {pack.voiceConfiguration.model} · {pack.voiceConfiguration.voice}</p>
                  </div>
                </details>
              </CardContent>
              <CardFooter className="gap-2">
                <Button
                  className="flex-1"
                  disabled={loading !== null || pack.priceUsd > 0}
                  onClick={() => void installPack(pack)}
                >
                  {loading === pack.id ? "Installing…" : pack.priceUsd > 0 ? "Checkout unavailable" : "Install"}
                </Button>
                <Button variant="outline" size="icon" onClick={() => downloadPack(pack)} aria-label={`Download ${pack.name}`}>
                  <Download />
                </Button>
              </CardFooter>
            </Card>
          ))}
          {filteredPacks.length === 0 && (
            <p className="text-sm text-muted-foreground">No packs match that search.</p>
          )}
        </section>
      </div>
    </main>
  );
}
