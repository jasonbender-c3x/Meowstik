import React, { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Agent = { name: string; systemPrompt: string; temperature: number };
type Turn = { name: string; text: string };

const initialAgents: [Agent, Agent] = [
  { name: "Conservative", systemPrompt: "Argue persuasively from a conservative perspective. Address your opponent's strongest points.", temperature: 0.7 },
  { name: "Progressive", systemPrompt: "Argue persuasively from a progressive perspective. Address your opponent's strongest points.", temperature: 0.7 },
];

export default function ExperimentsPage() {
  const [topic, setTopic] = useState("");
  const [agents, setAgents] = useState(initialAgents);
  const [turnCount, setTurnCount] = useState(4);
  const [transcript, setTranscript] = useState<Turn[]>([]);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState("");
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  function updateAgent(index: number, patch: Partial<Agent>) {
    setAgents((current) => current.map((agent, i) => i === index ? { ...agent, ...patch } : agent) as [Agent, Agent]);
  }

  async function runExperiment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setRunning(true);
    setTranscript([]);
    setStatus("Starting experiment…");
    try {
      const tokenResponse = await fetch("/api/experiments/csrf-token", { credentials: "include", signal: abort.signal });
      if (!tokenResponse.ok) throw new Error("Could not start the experiment.");
      const { csrfToken } = await tokenResponse.json();
      const turns: Turn[] = [];
      for (let i = 0; i < turnCount; i++) {
        abort.signal.throwIfAborted();
        const agent = agents[i % 2];
        setStatus(`Generating turn ${i + 1} of ${turnCount} (${agent.name})…`);
        const response = await fetch("/api/experiments/turn", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json", "CSRF-Token": csrfToken },
          body: JSON.stringify({ topic, agent, transcript: turns }),
          signal: abort.signal,
        });
        if (!response.ok) {
          const error = await response.json().catch(() => ({}));
          throw new Error(error.error || "Experiment generation failed.");
        }
        const result = await response.json();
        abort.signal.throwIfAborted();
        turns.push({ name: agent.name, text: result.text });
        setTranscript([...turns]);
      }
      setStatus("Experiment complete.");
    } catch (error) {
      setStatus(abort.signal.aborted ? "Experiment stopped." : error instanceof Error ? error.message : "Experiment failed.");
    } finally {
      controller.current = null;
      setRunning(false);
    }
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <Link href="/" className="text-sm underline">Back to chat</Link>
      <div>
        <h1 className="text-2xl font-bold">Experiments Arena</h1>
        <p className="text-muted-foreground">Compare two system prompts in a bounded conversation. Results are not automatically judged.</p>
      </div>
      <form className="space-y-4" onSubmit={runExperiment}>
        <fieldset disabled={running} className="space-y-4">
          <label htmlFor="experiment-topic" className="block space-y-1">
            <span>Topic or opening question</span>
            <Textarea id="experiment-topic" value={topic} onChange={(event) => setTopic(event.target.value)} required maxLength={2000} />
          </label>
          <div className="grid gap-4 md:grid-cols-2">
            {agents.map((agent, index) => (
              <fieldset key={index} className="space-y-3 rounded border p-4">
                <legend className="font-semibold">Agent {index + 1}</legend>
                <label htmlFor={`agent-name-${index}`} className="block space-y-1">
                  <span>Name</span>
                  <Input id={`agent-name-${index}`} value={agent.name} onChange={(event) => updateAgent(index, { name: event.target.value })} required maxLength={80} />
                </label>
                <label htmlFor={`agent-prompt-${index}`} className="block space-y-1">
                  <span>System prompt</span>
                  <Textarea id={`agent-prompt-${index}`} value={agent.systemPrompt} onChange={(event) => updateAgent(index, { systemPrompt: event.target.value })} required maxLength={4000} rows={5} />
                </label>
                <label htmlFor={`agent-temperature-${index}`} className="block space-y-1">
                  <span>Temperature (0–2)</span>
                  <Input id={`agent-temperature-${index}`} type="number" min={0} max={2} step={0.1} value={agent.temperature} onChange={(event) => updateAgent(index, { temperature: Number(event.target.value) })} required />
                </label>
              </fieldset>
            ))}
          </div>
          <label htmlFor="experiment-turns" className="block max-w-xs space-y-1">
            <span>Total turns (1–10)</span>
            <Input id="experiment-turns" type="number" min={1} max={10} step={1} value={turnCount} onChange={(event) => setTurnCount(Number(event.target.value))} required />
          </label>
          <Button type="submit">Start experiment</Button>
        </fieldset>
        {running && <Button type="button" variant="outline" onClick={() => controller.current?.abort()}>Stop</Button>}
      </form>
      <p role="status">{status}</p>
      <section aria-label="Experiment transcript" className="space-y-4">
        {transcript.map((turn, index) => (
          <article key={index} className="rounded border p-4">
            <h2 className="font-semibold">{index + 1}. {turn.name}</h2>
            <p className="whitespace-pre-wrap">{turn.text}</p>
          </article>
        ))}
      </section>
    </main>
  );
}
