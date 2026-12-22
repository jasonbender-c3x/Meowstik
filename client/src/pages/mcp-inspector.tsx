import React, { useEffect, useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface Server {
  id: string;
  description: string;
  supported: boolean;
}

interface Tool {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

async function request(path: string, body?: unknown) {
  let token: string | undefined;
  if (body !== undefined) {
    const response = await fetch("/api/mcp-inspector/csrf-token");
    if (!response.ok) throw new Error("Could not verify this request.");
    token = (await response.json()).csrfToken;
  }
  const response = await fetch(`/api/mcp-inspector${path}`, body === undefined ? undefined : {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": token || "" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

export default function McpInspectorPage() {
  const [servers, setServers] = useState<Server[]>([]);
  const [serverId, setServerId] = useState("");
  const [tools, setTools] = useState<Tool[]>([]);
  const [cursor, setCursor] = useState<string | undefined>();
  const [loaded, setLoaded] = useState(false);
  const [toolName, setToolName] = useState("");
  const [args, setArgs] = useState("{}");
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    request("/servers").then((data) => setServers(data.servers))
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load servers."));
  }, []);

  const selectedTool = tools.find((tool) => tool.name === toolName);
  const selectedServer = servers.find((server) => server.id === serverId);

  async function loadTools(nextCursor?: string) {
    setBusy(true);
    setError(null);
    try {
      const data = await request(`/servers/${encodeURIComponent(serverId)}/tools`, nextCursor ? { cursor: nextCursor } : {});
      if (!Array.isArray(data.result?.tools)) throw new Error("The server returned an invalid tool list.");
      setTools((current) => nextCursor ? [...current, ...data.result.tools] : data.result.tools);
      setCursor(data.result.nextCursor);
      setLoaded(true);
      if (!nextCursor) {
        setToolName("");
        setResult(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not list tools.");
    } finally {
      setBusy(false);
    }
  }

  async function runTool() {
    setError(null);
    setResult(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(args);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    } catch {
      setError("Arguments must be a JSON object.");
      return;
    }
    setBusy(true);
    setConfirmed(false);
    try {
      const data = await request(`/servers/${encodeURIComponent(serverId)}/call`, { name: toolName, arguments: parsed });
      setResult(JSON.stringify(data.result ?? null, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tool execution failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="container mx-auto max-w-4xl space-y-6 p-6">
      <Link href="/" className="text-sm underline">Back to chat</Link>
      <div>
        <h1 className="text-2xl font-bold">MCP Inspector</h1>
        <p className="text-muted-foreground">Inspect registered servers and manually run their tools.</p>
        <p className="text-sm text-muted-foreground">Loading tools can start a local process or download its package. Tools may read or change shared data and use server credentials.</p>
      </div>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="space-y-2">
        <label htmlFor="mcp-server" className="block font-medium">Server</label>
        <select id="mcp-server" className="w-full rounded border bg-background p-2" value={serverId} disabled={busy} onChange={(event) => {
          setServerId(event.target.value);
          setTools([]);
          setCursor(undefined);
          setLoaded(false);
          setToolName("");
          setConfirmed(false);
          setResult(null);
          setError(null);
        }}>
          <option value="">Select a server</option>
          {servers.map((server) => <option key={server.id} value={server.id}>{server.id}{server.supported ? "" : " (unsupported transport)"}</option>)}
        </select>
        {selectedServer && <p className="text-sm text-muted-foreground">{selectedServer.description}</p>}
        <Button type="button" disabled={!selectedServer?.supported || busy} onClick={() => void loadTools()}>
          {busy ? "Working…" : "Load tools"}
        </Button>
      </div>
      {loaded && (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Tools</h2>
          {tools.length === 0 && <p>No tools returned.</p>}
          {tools.length > 0 && <>
            <label htmlFor="mcp-tool" className="block font-medium">Tool</label>
            <select id="mcp-tool" className="w-full rounded border bg-background p-2" value={toolName} disabled={busy} onChange={(event) => {
              setToolName(event.target.value);
              setConfirmed(false);
              setResult(null);
            }}>
              <option value="">Select a tool</option>
              {tools.map((tool, index) => <option key={`${tool.name}-${index}`} value={tool.name}>{tool.name}</option>)}
            </select>
          </>}
          {cursor && <Button type="button" variant="outline" disabled={busy} onClick={() => void loadTools(cursor)}>Load more tools</Button>}
        </section>
      )}
      {selectedTool && (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">{selectedTool.name}</h2>
          <p>{selectedTool.description || "No description provided."}</p>
          <h3 className="font-medium">Input schema</h3>
          <pre className="overflow-auto rounded bg-muted p-3 text-sm">{JSON.stringify(selectedTool.inputSchema ?? {}, null, 2)}</pre>
          <label htmlFor="mcp-arguments" className="block font-medium">Arguments (JSON object)</label>
          <Textarea id="mcp-arguments" value={args} disabled={busy} onChange={(event) => { setArgs(event.target.value); setConfirmed(false); }} rows={8} />
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />
            I understand this tool may change data or perform actions.
          </label>
          <Button type="button" disabled={!confirmed || busy} onClick={() => void runTool()}>Run tool</Button>
        </section>
      )}
      {result !== null && <section className="space-y-2"><h2 className="text-xl font-semibold">Result</h2><pre className="overflow-auto whitespace-pre-wrap rounded bg-muted p-3 text-sm">{result}</pre></section>}
    </main>
  );
}
