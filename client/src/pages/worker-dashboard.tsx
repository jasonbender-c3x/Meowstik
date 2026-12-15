import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { ArrowLeft, Circle, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatWorkerLogLine, type WorkerLogEntry } from "@/lib/worker-logs";

interface Worker {
  id: string;
  name: string;
  status: string;
  currentJobId?: string | null;
}

export default function WorkerDashboardPage() {
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [connected, setConnected] = useState(false);
  const terminalContainerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const seenLogIdsRef = useRef(new Set<string>());
  const refreshInProgressRef = useRef(false);

  useEffect(() => {
    const container = terminalContainerRef.current;
    if (!container) return;

    const terminal = new Terminal({
      convertEol: true,
      cursorBlink: false,
      disableStdin: true,
      fontFamily: '"JetBrains Mono", "Fira Code", monospace',
      fontSize: 13,
      scrollback: 10000,
      theme: {
        background: "#111827",
        foreground: "#d1d5db",
        cursor: "#111827",
      },
    });
    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    terminal.open(container);
    fitAddon.fit();
    terminal.writeln("Meowstik specialist worker activity");
    terminal.writeln("Waiting for worker events...");
    terminal.writeln("");
    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;

    const resize = () => fitAddon.fit();
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      terminal.dispose();
      terminalRef.current = null;
      fitAddonRef.current = null;
    };
  }, []);

  useEffect(() => {
    let active = true;

    const refresh = async () => {
      if (refreshInProgressRef.current) return;
      refreshInProgressRef.current = true;
      try {
        const [workersResponse, logsResponse] = await Promise.all([
          fetch("/api/jobs/workers/list"),
          fetch("/api/orchestrator/logs?limit=100"),
        ]);
        if (!workersResponse.ok || !logsResponse.ok) {
          throw new Error("Worker activity is temporarily unavailable.");
        }

        const workerData = await workersResponse.json();
        const logData: { logs: WorkerLogEntry[] } = await logsResponse.json();
        if (!active) return;

        setWorkers(Array.isArray(workerData) ? workerData : []);
        setConnected(true);
        for (const entry of logData.logs ?? []) {
          if (seenLogIdsRef.current.has(entry.id)) continue;
          seenLogIdsRef.current.add(entry.id);
          terminalRef.current?.writeln(formatWorkerLogLine(entry));
        }
        if (seenLogIdsRef.current.size > 500) {
          seenLogIdsRef.current = new Set(Array.from(seenLogIdsRef.current).slice(-250));
        }
        fitAddonRef.current?.fit();
      } catch {
        if (active) setConnected(false);
      } finally {
        refreshInProgressRef.current = false;
      }
    };

    void refresh();
    const interval = window.setInterval(() => void refresh(), 2500);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  return (
    <main className="flex min-h-screen flex-col bg-background" data-testid="worker-dashboard">
      <header className="flex flex-wrap items-center gap-4 border-b bg-card px-4 py-3">
        <Link href="/projects">
          <Button variant="ghost" size="icon" aria-label="Back to projects">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <Radio className="h-5 w-5 text-primary" />
            Specialist Worker Dashboard
          </h1>
          <p className="text-sm text-muted-foreground">Live worker status and scrolling xterm.js activity logs</p>
        </div>
        <div className={`flex items-center gap-2 text-sm ${connected ? "text-green-500" : "text-muted-foreground"}`}>
          <Circle className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
          {connected ? "Connected" : "Reconnecting"}
        </div>
      </header>

      <section className="border-b px-4 py-3" aria-label="Worker status">
        <div className="flex flex-wrap gap-3">
          {workers.length === 0 ? (
            <p className="text-sm text-muted-foreground">No specialist workers are currently registered.</p>
          ) : workers.map((worker) => (
            <div key={worker.id} className="rounded-md border bg-card px-3 py-2 text-sm">
              <span className="font-medium">{worker.name}</span>
              <span className="ml-2 text-muted-foreground">{worker.status}</span>
              {worker.currentJobId && <span className="ml-2 text-xs text-muted-foreground">Job {worker.currentJobId}</span>}
            </div>
          ))}
        </div>
      </section>

      <div className="flex-1 p-4">
        <div
          ref={terminalContainerRef}
          className="h-full min-h-[24rem] overflow-hidden rounded-lg border bg-[#111827] p-2"
          data-testid="worker-log-terminal"
          aria-label="Scrolling specialist worker logs"
        />
      </div>
    </main>
  );
}
