import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Check, Loader2, Plus, Trash2 } from "lucide-react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type TodoStatus = "pending" | "in_progress" | "blocked" | "completed" | "cancelled";

interface TodoItem {
  id: string;
  title: string;
  description: string | null;
  status: TodoStatus;
  priority: number;
  category: string | null;
  createdAt: string;
}

const statuses: Array<{ value: TodoStatus; label: string }> = [
  { value: "pending", label: "Pending" },
  { value: "in_progress", label: "In progress" },
  { value: "blocked", label: "Blocked" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

export default function TodosPage() {
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [priority, setPriority] = useState("0");
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const loadSequence = useRef(0);

  const loadTodos = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoading(true);
    try {
      const response = await fetch(`/api/todos?includeCompleted=${includeCompleted}`);
      const result = await response.json();
      if (sequence !== loadSequence.current) return;
      if (!response.ok || !result.success) throw new Error(result.error || "Could not load tasks");
      setTodos(result.data);
      setError("");
    } catch (loadError) {
      if (sequence === loadSequence.current) {
        setError(loadError instanceof Error ? loadError.message : "Could not load tasks");
      }
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [includeCompleted]);

  useEffect(() => {
    void loadTodos();
  }, [loadTodos]);

  const createTodo = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!title.trim()) return;

    setSaving(true);
    try {
      const response = await fetch("/api/todos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || undefined,
          category: category.trim() || undefined,
          priority: Number(priority),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || "Could not create task");
      setTitle("");
      setDescription("");
      setCategory("");
      setPriority("0");
      await loadTodos();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not create task");
    } finally {
      setSaving(false);
    }
  };

  const updateTodo = async (id: string, updates: Partial<Pick<TodoItem, "status" | "priority">>) => {
    try {
      const response = await fetch(`/api/todos/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || "Could not update task");
      await loadTodos();
      return true;
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Could not update task");
      return false;
    }
  };

  const deleteTodo = async (id: string) => {
    if (!window.confirm("Delete this task?")) return;
    try {
      const response = await fetch(`/api/todos/${encodeURIComponent(id)}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || "Could not delete task");
      await loadTodos();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete task");
    }
  };

  return (
    <main className="container mx-auto max-w-4xl space-y-6 p-4 md:p-8">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold">Tasks</h1>
        <p className="text-muted-foreground">
          Your tasks are stored in Meowstik and inform the assistant&apos;s planning.{" "}
          <Link className="underline" href="/google">Google Tasks</Link> remains a separate integration.
        </p>
      </header>

      <Card>
        <CardHeader><CardTitle>Add a task</CardTitle></CardHeader>
        <CardContent>
          <form className="space-y-3" onSubmit={createTodo}>
            <Input aria-label="Task title" placeholder="Task title" value={title} onChange={(event) => setTitle(event.target.value)} required />
            <Textarea aria-label="Description" placeholder="Description (optional)" value={description} onChange={(event) => setDescription(event.target.value)} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input aria-label="Category" placeholder="Category (optional)" value={category} onChange={(event) => setCategory(event.target.value)} />
              <Input aria-label="Priority" type="number" step="1" value={priority} onChange={(event) => setPriority(event.target.value)} />
            </div>
            <Button type="submit" disabled={saving || !title.trim()}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
              Add task
            </Button>
          </form>
        </CardContent>
      </Card>

      <section className="space-y-4" aria-labelledby="task-list-heading">
        <div className="flex items-center justify-between gap-4">
          <h2 id="task-list-heading" className="text-xl font-semibold">Your task list</h2>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={includeCompleted} onChange={(event) => setIncludeCompleted(event.target.checked)} />
            Include completed
          </label>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {loading ? (
          <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading tasks…</div>
        ) : todos.length === 0 ? (
          <p className="text-muted-foreground">No tasks yet.</p>
        ) : (
          <div className="space-y-3">
            {todos.map((todo) => (
              <Card key={todo.id}>
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium">{todo.title}</h3>
                      <Badge variant="outline">Priority {todo.priority}</Badge>
                      {todo.category && <Badge variant="secondary">{todo.category}</Badge>}
                    </div>
                    {todo.description && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{todo.description}</p>}
                    <p className="text-xs text-muted-foreground">Created {new Date(todo.createdAt).toLocaleDateString()}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Input
                      key={`${todo.id}-${todo.priority}`}
                      aria-label={`Priority for ${todo.title}`}
                      type="number"
                      step="1"
                      defaultValue={todo.priority}
                      className="w-20"
                      onBlur={async (event) => {
                        const input = event.currentTarget;
                        const priority = Number(input.value);
                        if (!input.value.trim() || !Number.isInteger(priority)) {
                          input.value = String(todo.priority);
                        } else if (priority !== todo.priority && !(await updateTodo(todo.id, { priority }))) {
                          input.value = String(todo.priority);
                        }
                      }}
                    />
                    <Select value={todo.status} onValueChange={(status) => void updateTodo(todo.id, { status: status as TodoStatus })}>
                      <SelectTrigger aria-label={`Status for ${todo.title}`} className="w-36"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {statuses.map((status) => <SelectItem key={status.value} value={status.value}>{status.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    {todo.status !== "completed" && (
                      <Button size="icon" variant="outline" aria-label={`Complete ${todo.title}`} onClick={() => void updateTodo(todo.id, { status: "completed" })}>
                        <Check className="h-4 w-4" />
                      </Button>
                    )}
                    <Button size="icon" variant="ghost" aria-label={`Delete ${todo.title}`} onClick={() => void deleteTodo(todo.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
