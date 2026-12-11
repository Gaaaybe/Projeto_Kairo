const BASE = "https://api.todoist.com/api/v1";

export interface Task {
  id: string;
  content: string;
  description: string;
  project_id: string;
  parent_id: string | null;
  labels: string[];
  priority: number;
  due: { date: string; string?: string; lang?: string; is_recurring: boolean } | null;
  deadline: { date: string } | null;
  duration: { amount: number; unit: string } | null;
  postponed_count?: number;
  checked?: boolean;
}

export interface Project {
  id: string;
  name: string;
}

interface Page<T> {
  results: T[];
  next_cursor: string | null;
}

export class Todoist {
  private projetos?: Project[];

  constructor(private token: string) {}

  private async req<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.token}`,
        "content-type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) throw new Error(`Todoist ${res.status} ${path}: ${await res.text()}`);
    if (res.status === 204) return undefined as T;
    const txt = await res.text();
    return (txt ? JSON.parse(txt) : undefined) as T;
  }

  private async paginar<T>(path: string): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | null = null;
    do {
      const sep = path.includes("?") ? "&" : "?";
      const url: string = cursor ? `${path}${sep}cursor=${encodeURIComponent(cursor)}` : path;
      const page: Page<T> = await this.req<Page<T>>(url);
      out.push(...page.results);
      cursor = page.next_cursor;
    } while (cursor);
    return out;
  }

  listarTarefas(filtro?: string): Promise<Task[]> {
    if (filtro) return this.paginar<Task>(`/tasks/filter?query=${encodeURIComponent(filtro)}`);
    return this.paginar<Task>("/tasks");
  }

  obterTarefa(id: string): Promise<Task> {
    return this.req<Task>(`/tasks/${id}`);
  }

  async listarProjetos(): Promise<Project[]> {
    this.projetos ??= await this.paginar<Project>("/projects");
    return this.projetos;
  }

  async projetoId(nome: string): Promise<string> {
    const ps = await this.listarProjetos();
    const n = nome.trim().toLowerCase();
    const p = ps.find((x) => x.name.toLowerCase() === n) ?? ps.find((x) => x.name.toLowerCase().includes(n));
    if (!p) throw new Error(`Projeto nao encontrado: "${nome}". Disponiveis: ${ps.map((x) => x.name).join(", ")}`);
    return p.id;
  }

  criarTarefa(payload: Record<string, unknown>): Promise<Task> {
    return this.req<Task>("/tasks", { method: "POST", body: JSON.stringify(payload) });
  }

  atualizarTarefa(id: string, payload: Record<string, unknown>): Promise<Task> {
    return this.req<Task>(`/tasks/${id}`, { method: "POST", body: JSON.stringify(payload) });
  }

  moverTarefa(id: string, destino: { parent_id?: string; project_id?: string }): Promise<Task> {
    return this.req<Task>(`/tasks/${id}/move`, { method: "POST", body: JSON.stringify(destino) });
  }

  concluirTarefa(id: string): Promise<void> {
    return this.req<void>(`/tasks/${id}/close`, { method: "POST" });
  }

  reabrirTarefa(id: string): Promise<void> {
    return this.req<void>(`/tasks/${id}/reopen`, { method: "POST" });
  }

  apagarTarefa(id: string): Promise<void> {
    return this.req<void>(`/tasks/${id}`, { method: "DELETE" });
  }
}
