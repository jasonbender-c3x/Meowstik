
import { useState, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ArrowLeft, Music, Play, Square, Download, Volume2, Sparkles, WandSparkles } from "lucide-react";
import { Link } from "wouter";


interface GenerationState {
  status: "idle" | "generating" | "complete" | "error";
  progress: number;
  audioUrl: string | null;
  error: string | null;
  description: string | null;
  setupInstructions: string | null;
}

const SCALES = [
  "C_MAJOR", "C_MINOR", "D_MAJOR", "D_MINOR", "E_MAJOR", "E_MINOR",
  "F_MAJOR", "F_MINOR", "G_MAJOR", "G_MINOR", "A_MAJOR", "A_MINOR",
  "B_MAJOR", "B_MINOR"
];

const MUSIC_MODES = [
  { value: "QUALITY", label: "Quality - Best audio fidelity" },
  { value: "DIVERSITY", label: "Diversity - More variation" },
  { value: "VOCALIZATION", label: "Vocalization - Vocal sounds" }
];

export default function MusicGenerationPage() {
  const [prompt, setPrompt] = useState("A calm ambient electronic track with soft synths");
  const [negativePrompt, setNegativePrompt] = useState("");
  const [bpm, setBpm] = useState([120]);
  const [density, setDensity] = useState([0.5]);
  const [brightness, setBrightness] = useState([0.5]);
  const [scale, setScale] = useState("C_MAJOR");
  const [mode, setMode] = useState("QUALITY");
  const [model, setModel] = useState("lyria-3-clip-preview");
  const [generation, setGeneration] = useState<GenerationState>({
    status: "idle",
    progress: 0,
    audioUrl: null,
    error: null,
    description: null,
    setupInstructions: null
  });

  const audioRef = useRef<HTMLAudioElement>(null);

  const generateMusic = useCallback(async () => {
    if (!prompt.trim()) return;

    setGeneration({
      status: "generating",
      progress: 0,
      audioUrl: null,
      error: null,
      description: null,
      setupInstructions: null
    });

    try {
      const response = await fetch("/api/music/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: prompt.trim(),
          negativePrompt: negativePrompt.trim() || undefined,
          bpm: bpm[0],
          density: density[0],
          brightness: brightness[0],
          scale,
          mode
          ,model
        })
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "Failed to generate music");
      }

      const data = await response.json();

      if (data.audioBase64) {
        const mimeType = data.mimeType || "audio/mpeg";
        const audioBlob = base64ToBlob(data.audioBase64, mimeType);
        const audioUrl = URL.createObjectURL(audioBlob);

        setGeneration({
          status: "complete",
          progress: 100,
          audioUrl,
          error: null,
          description: data.description || null,
          setupInstructions: null
        });
      } else if (data.description) {
        setGeneration({
          status: "complete",
          progress: 100,
          audioUrl: null,
          error: null,
          description: data.description,
          setupInstructions: data.setupInstructions || null
        });
      } else {
        throw new Error("No audio or description received");
      }
    } catch (error) {
      setGeneration({
        status: "error",
        progress: 0,
        audioUrl: null,
        error: error instanceof Error ? error.message : "Unknown error occurred",
        description: null,
        setupInstructions: null
      });
    }
// eslint-disable-next-line react-hooks/exhaustive-deps -- dependency is intentionally stable for this lifecycle effect
  }, [prompt, negativePrompt, bpm, density, brightness, scale, mode]);

  const stopGeneration = useCallback(() => {
    setGeneration(prev => ({
      ...prev,
      status: "idle",
      progress: 0
    }));
  }, []);

  const downloadAudio = useCallback(() => {
    if (!generation.audioUrl) return;

    const link = document.createElement("a");
    link.href = generation.audioUrl;
    link.download = `lyria-music-${Date.now()}.${generation.audioUrl?.includes("audio/wav") ? "wav" : "mp3"}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [generation.audioUrl]);

  return (
    <div className="min-h-screen bg-background flex flex-col" data-testid="page-music-generation">
      {/* Header */}
      <header className="border-b bg-card/80 backdrop-blur-xl px-4 py-3 flex-shrink-0">
        <div className="flex items-center gap-4">
          <Link href="/">
            <Button variant="ghost" size="icon" data-testid="button-back">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div className="flex-1">
            <h1 className="text-xl font-semibold flex items-center gap-2">
              <Music className="h-5 w-5 text-primary" />
              Music Studio
            </h1>
            <p className="text-sm text-muted-foreground">
              Compose clips and full songs with Lyria 3.5
            </p>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 overflow-hidden flex flex-col">
        <ScrollArea className="flex-1">
          <main className="max-w-4xl mx-auto p-6 w-full">
            <div className="mb-6 rounded-2xl border bg-gradient-to-r from-primary/10 via-card to-card p-5">
              <div className="flex items-start gap-3"><WandSparkles className="mt-1 h-5 w-5 text-primary" /><div><h2 className="font-semibold">Turn an idea into a playable track</h2><p className="mt-1 text-sm text-muted-foreground">Use a 30-second clip for fast iteration or Lyria 3.5 for a structured song with verses, choruses, and bridges.</p></div></div>
            </div>
            <div className="grid gap-6 md:grid-cols-2">
              <div className="border border-border rounded-lg bg-muted/20 p-6 space-y-4">
                <div>
                  <h3 className="text-lg font-semibold flex items-center gap-2 mb-1">
                    <Sparkles className="h-5 w-5 text-primary" />
                    Prompt
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Describe the music you want to create
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="prompt">Music Description</Label>
                  <Input
                    id="prompt"
                    placeholder="A calm acoustic folk song with gentle guitar..."
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    data-testid="input-prompt"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Generation model</Label>
                  <Select value={model} onValueChange={setModel}>
                    <SelectTrigger data-testid="select-model"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="lyria-3-clip-preview">Lyria 3 Clip · 30 seconds</SelectItem>
                      <SelectItem value="lyria-3.5">Lyria 3.5 · full song</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="negative-prompt">Negative Prompt (Optional)</Label>
                  <Input
                    id="negative-prompt"
                    placeholder="drums, electric guitar, loud..."
                    value={negativePrompt}
                    onChange={(e) => setNegativePrompt(e.target.value)}
                    data-testid="input-negative-prompt"
                  />
                </div>
              </div>

              <div className="border border-border rounded-lg bg-muted/20 p-6 space-y-6">
                <div>
                  <h3 className="text-lg font-semibold mb-1">Generation Settings</h3>
                  <p className="text-sm text-muted-foreground">
                    Fine-tune your music output
                  </p>
                </div>
                <div className="space-y-3">
                  <div className="flex justify-between">
                    <Label>BPM (Tempo)</Label>
                    <span className="text-sm text-muted-foreground">{bpm[0]}</span>
                  </div>
                  <Slider
                    value={bpm}
                    onValueChange={setBpm}
                    min={60}
                    max={180}
                    step={1}
                    data-testid="slider-bpm"
                  />
                </div>

                <div className="space-y-3">
                  <div className="flex justify-between">
                    <Label>Density</Label>
                    <span className="text-sm text-muted-foreground">{Math.round(density[0] * 100)}%</span>
                  </div>
                  <Slider
                    value={density}
                    onValueChange={setDensity}
                    min={0}
                    max={1}
                    step={0.1}
                    data-testid="slider-density"
                  />
                </div>

                <div className="space-y-3">
                  <div className="flex justify-between">
                    <Label>Brightness</Label>
                    <span className="text-sm text-muted-foreground">{Math.round(brightness[0] * 100)}%</span>
                  </div>
                  <Slider
                    value={brightness}
                    onValueChange={setBrightness}
                    min={0}
                    max={1}
                    step={0.1}
                    data-testid="slider-brightness"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Scale</Label>
                    <Select value={scale} onValueChange={setScale}>
                      <SelectTrigger data-testid="select-scale">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SCALES.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s.replace("_", " ")}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label>Mode</Label>
                    <Select value={mode} onValueChange={setMode}>
                      <SelectTrigger data-testid="select-mode">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MUSIC_MODES.map((m) => (
                          <SelectItem key={m.value} value={m.value}>
                            {m.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            </div>

            <div className="border border-border rounded-lg bg-muted/20 p-6 mt-6">
              <div className="flex flex-col items-center gap-6">
                <div className="flex gap-4">
                  {generation.status === "generating" ? (
                    <Button
                      size="lg"
                      variant="destructive"
                      onClick={stopGeneration}
                      data-testid="button-stop"
                    >
                      <Square className="h-5 w-5 mr-2" />
                      Stop
                    </Button>
                  ) : (
                    <Button
                      size="lg"
                      onClick={generateMusic}
                      disabled={!prompt.trim()}
                      data-testid="button-generate"
                    >
                      <Play className="h-5 w-5 mr-2" />
                      Generate Music
                    </Button>
                  )}
                </div>

                {generation.status === "generating" && (
                  <div className="w-full max-w-md space-y-2">
                    <div className="flex justify-between text-sm text-muted-foreground">
                      <span>Generating...</span>
                      <span>This may take 30-60 seconds</span>
                    </div>
                    <div className="h-2 bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary transition-all duration-300 animate-pulse"
                        style={{ width: "100%" }}
                      />
                    </div>
                  </div>
                )}

                {generation.status === "error" && (
                  <div className="text-destructive text-center p-4 bg-destructive/10 rounded-lg" data-testid="text-error">
                    {generation.error}
                  </div>
                )}

                {generation.status === "complete" && generation.audioUrl && (
                  <div className="w-full max-w-md space-y-4">
                    <div className="flex items-center justify-center gap-2 text-primary">
                      <Volume2 className="h-5 w-5" />
                      <span className="font-medium">Music Generated!</span>
                    </div>

                    <audio
                      ref={audioRef}
                      src={generation.audioUrl}
                      controls
                      className="w-full"
                      data-testid="audio-player"
                    >
                      <track kind="captions" />
                    </audio>

                    <div className="flex justify-center">
                      <Button
                        variant="outline"
                        onClick={downloadAudio}
                        data-testid="button-download"
                      >
                        <Download className="h-4 w-4 mr-2" />
                        Download WAV
                      </Button>
                    </div>
                  </div>
                )}

                {generation.status === "complete" && !generation.audioUrl && generation.description && (
                  <div className="w-full space-y-4" data-testid="section-description">
                    <div className="flex items-center justify-center gap-2 text-primary">
                      <Sparkles className="h-5 w-5" />
                      <span className="font-medium">Music Production Plan Generated</span>
                    </div>

                    <div className="p-4 bg-muted/50 rounded-lg prose prose-sm max-w-none">
                      <pre className="whitespace-pre-wrap text-sm text-foreground font-sans">
                        {generation.description}
                      </pre>
                    </div>

                    {generation.setupInstructions && (
                      <div className="p-4 border border-amber-500/30 bg-amber-500/10 rounded-lg text-sm">
                        <h4 className="font-medium text-amber-700 dark:text-amber-400 mb-2">
                          Audio Generation Setup Required
                        </h4>
                        <pre className="whitespace-pre-wrap text-muted-foreground font-sans text-xs">
                          {generation.setupInstructions}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="border border-border rounded-lg bg-muted/20 p-6 mt-6 text-sm text-muted-foreground">
              <h3 className="font-medium text-foreground mb-2">Tips for better results:</h3>
              <ul className="list-disc list-inside space-y-1">
                <li>Be specific about instruments, mood, and genre</li>
                <li>Use negative prompts to exclude unwanted elements</li>
                <li>Lower density for minimal, ambient tracks</li>
                <li>Higher brightness for brighter, more energetic sounds</li>
              </ul>
            </div>
          </main>
        </ScrollArea>
      </div>
    </div>
  );
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const byteCharacters = atob(base64);
  const byteNumbers = new Array(byteCharacters.length);
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i);
  }
  const byteArray = new Uint8Array(byteNumbers);
  return new Blob([byteArray], { type: mimeType });
}



