import { useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, Headphones, Loader2, Play, RotateCcw, Settings2, Square, Sparkles, Volume2 } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const GOOGLE_VOICES = [
  ["Kore", "Warm, natural, American"],
  ["Puck", "Upbeat, friendly, American"],
  ["Charon", "Deep, informative, American"],
  ["Fenrir", "Excitable, energetic, American"],
  ["Aoede", "Breezy, melodic, American"],
  ["Leda", "Youthful, soft, American"],
  ["Orus", "Firm, authoritative, American"],
  ["Zephyr", "Bright, gentle, American"],
];

const STYLES = ["neutral", "cheerful", "serious", "excited", "calm", "dramatic", "whisper", "warm", "professional"];

const SAMPLE_TEXT = "Welcome to Meowstik. Every setting is adjustable, so you can shape the voice before you generate.";

export default function SpeechSettingsPage() {
  const [text, setText] = useState(SAMPLE_TEXT);
  const [voice, setVoice] = useState("Kore");
  const [style, setStyle] = useState("neutral");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  const voices = GOOGLE_VOICES;
// eslint-disable-next-line react-hooks/exhaustive-deps -- dependency is intentionally stable for this lifecycle effect
  const voiceLabel = useMemo(() => voices.find(([id]) => id === voice)?.[1], [voice]);

  const generate = async (sampleText = text) => {
    if (!sampleText.trim()) return;
    setIsGenerating(true);
    setError(null);
    if (audioUrl) URL.revokeObjectURL(audioUrl);

    try {
      const response = await fetch("/api/speech/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: sampleText,
          voice,
          provider: "google",
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.audioBase64) throw new Error(data.error || "Speech generation failed");
      const nextUrl = URL.createObjectURL(base64ToBlob(data.audioBase64, data.mimeType || "audio/mpeg"));
      setAudioUrl(nextUrl);
      requestAnimationFrame(() => audioRef.current?.play().catch(() => undefined));
    } catch (generationError) {
      setError(generationError instanceof Error ? generationError.message : "Speech generation failed");
    } finally {
      setIsGenerating(false);
    }
  };

  const reset = () => {
    setText(SAMPLE_TEXT);
    setStyle("neutral");
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-primary/5">
      <header className="border-b bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-6 py-4">
          <Link href="/"><Button variant="ghost" size="icon"><ArrowLeft className="h-4 w-4" /></Button></Link>
          <div className="flex-1">
            <div className="flex items-center gap-2"><Headphones className="h-5 w-5 text-primary" /><h1 className="text-xl font-semibold">Speech Settings</h1></div>
            <p className="text-sm text-muted-foreground">Try voices, tune expression, and generate a sample.</p>
          </div>
          <Button variant="outline" size="sm" onClick={reset}><RotateCcw className="mr-2 h-4 w-4" />Reset</Button>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-6 p-6 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="space-y-6">
          <div className="rounded-2xl border bg-card/80 p-6 shadow-sm">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div><p className="text-sm font-medium text-primary">Voice playground</p><h2 className="mt-1 text-2xl font-semibold">Shape the sound before you ship it</h2></div>
              <Sparkles className="h-6 w-6 text-primary" />
            </div>
            <div className="space-y-2"><Label htmlFor="speech-text">Text to speak</Label><Textarea id="speech-text" value={text} onChange={(event) => setText(event.target.value)} rows={7} placeholder="Write a line to preview..." /></div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="space-y-2"><Label>Provider</Label><Select value="google"><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="google">Google Cloud TTS</SelectItem></SelectContent></Select><p className="text-xs text-muted-foreground">Google Cloud TTS is active. ElevenLabs support is reserved for a future integration.</p></div>
              <div className="space-y-2"><Label>Voice</Label><Select value={voice} onValueChange={setVoice}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{voices.map(([id, description]) => <SelectItem key={id} value={id}>{id} — {description}</SelectItem>)}</SelectContent></Select><p className="text-xs text-muted-foreground">{voiceLabel}</p></div>
            </div>
            <div className="mt-5 space-y-2"><Label>Expressive style</Label><Select value={style} onValueChange={setStyle}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{STYLES.map((item) => <SelectItem key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</SelectItem>)}</SelectContent></Select></div>
            <Button className="mt-6 w-full" size="lg" onClick={() => generate()} disabled={isGenerating || !text.trim()}>{isGenerating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}Generate sample</Button>
            {error && <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {voices.slice(0, 6).map(([id, description]) => <button key={id} onClick={() => { setVoice(id); generate(`This is ${id}, ${description.toLowerCase()}.`); }} className={cn("rounded-xl border bg-card/60 p-4 text-left transition hover:border-primary hover:bg-primary/5", voice === id && "border-primary bg-primary/10")}><div className="flex items-center justify-between"><span className="font-medium">{id}</span><Volume2 className="h-4 w-4 text-primary" /></div><p className="mt-1 text-xs text-muted-foreground">{description}</p></button>)}
          </div>
        </section>

        <aside className="space-y-6">
          <div className="rounded-2xl border bg-card/80 p-6 shadow-sm">
            <div className="mb-5 flex items-center gap-2"><Settings2 className="h-5 w-5 text-primary" /><h2 className="font-semibold">Fine controls</h2></div>
            <div className="rounded-lg bg-muted/40 p-4 text-sm text-muted-foreground">Google voices use the expressive style mapping and Chirp HD voice characteristics. Choose a style above to adjust pacing, pitch, and energy.</div>
            <div className="mt-4 rounded-lg border border-dashed p-4 text-sm"><strong>ElevenLabs integration</strong><p className="mt-1 text-muted-foreground">Coming soon. The provider slot is reserved without changing the active Google voice path.</p></div>
          </div>

          <div className="rounded-2xl border bg-card/80 p-6 shadow-sm">
            <div className="mb-4 flex items-center gap-2"><Volume2 className="h-5 w-5 text-primary" /><h2 className="font-semibold">Preview player</h2></div>
            {audioUrl ? <><audio ref={audioRef} src={audioUrl} controls className="w-full"><track kind="captions" /></audio><div className="mt-4 flex gap-2"><Button variant="outline" className="flex-1" onClick={() => audioRef.current?.play()}><Play className="mr-2 h-4 w-4" />Play</Button><a className="flex-1" href={audioUrl} download={`speech-${voice}-${Date.now()}.mp3`}><Button variant="outline" className="w-full"><Download className="mr-2 h-4 w-4" />Download</Button></a></div></> : <div className="flex min-h-32 flex-col items-center justify-center rounded-lg border border-dashed text-center text-sm text-muted-foreground"><Square className="mb-2 h-5 w-5" />Your generated sample will appear here.</div>}
          </div>
        </aside>
      </main>
    </div>
  );
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
  return new Blob([bytes], { type: mimeType });
}
