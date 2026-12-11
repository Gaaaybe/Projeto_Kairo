import { formatarDueLocal } from "../time";
import type { Task } from "../todoist";
import { registrar, type Tool } from "./ctx";

const CAMPOS = ["content", "description", "labels", "priority", "due_date", "due_datetime", "deadline_date", "duration"] as const;

/** Extrai de uma tarefa os valores atuais dos campos editaveis informados. */
function estadoAtual(t: Task, chaves: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of chaves) {
    if (k === "due_date") out[k] = t.due?.date && !t.due.date.includes("T") ? t.due.date : null;
    else if (k === "due_datetime") out[k] = t.due?.date && t.due.date.includes("T") ? t.due.date : null;
    else if (k === "deadline_date") out[k] = t.deadline?.date ?? null;
    else if (k === "duration") out[k] = t.duration ? t.duration.amount : null;
    else out[k] = (t as any)[k];
  }
  if (t.due?.is_recurring && t.due.string && (chaves.includes("due_date") || chaves.includes("due_datetime"))) {
    out.due_string = t.due.string;
    if (t.due.lang) out.due_lang = t.due.lang;
  }
  return out;
}

/** Converte campos "amigaveis" em payload da API do Todoist. */
export function paraPayload(c: Record<string, unknown>): Record<string, unknown> {
  const p: Record<string, unknown> = { ...c };
  if ("duration" in p) {
    const d = p.duration as number | null;
    if (d) {
      p.duration = d;
      p.duration_unit = "minute";
    } else {
      p.duration = null;
      p.duration_unit = null;
    }
  }
  if (p.due_date === null || p.due_datetime === null) {
    delete p.due_date;
    delete p.due_datetime;
    p.due_string = "no date";
  }
  return p;
}

const resumo = (t: Task) => ({
  id: t.id,
  conteudo: t.content,
  projeto_id: t.project_id,
  labels: t.labels,
  due: formatarDueLocal(t.due?.date),
  recorrente: t.due?.is_recurring ?? false,
  deadline: t.deadline?.date ?? null,
  duracao_min: t.duration?.amount ?? null,
  adiada_vezes: t.postponed_count ?? 0,
  parent_id: t.parent_id,
});

export const tarefaTools: Tool[] = [
  {
    decl: {
      name: "listar_tarefas",
      description:
        "Lista tarefas abertas do Todoist. Sem filtro retorna todas. Filtro usa a sintaxe do Todoist (ex.: 'today | overdue', '@pesado', 'due before: 2026-12-20', 'deadline before: 2026-12-31').",
      parameters: { type: "object", properties: { filtro: { type: "string" } } },
    },
    async run(ctx, a) {
      const ts = await ctx.todoist.listarTarefas(a.filtro);
      return { total: ts.length, tarefas: ts.slice(0, 100).map(resumo) };
    },
  },
  {
    decl: {
      name: "listar_projetos",
      description: "Lista os projetos (areas) do Todoist.",
      parameters: { type: "object", properties: {} },
    },
    async run(ctx) {
      return { projetos: await ctx.todoist.listarProjetos() };
    },
  },
  {
    decl: {
      name: "criar_tarefa",
      description:
        "Cria uma tarefa. 'projeto' e o NOME do projeto. Use due_date (YYYY-MM-DD) para dia inteiro OU due_datetime (YYYY-MM-DDTHH:MM:00-03:00) para compromisso com hora marcada. deadline_date em YYYY-MM-DD. 'recorrencia' em ingles (ex.: 'every mon, tue, thu, fri'). duration em minutos. Sempre informe 'labels' adequadas. Tarefas 'bloqueado' nunca recebem data.",
      parameters: {
        type: "object",
        properties: {
          conteudo: { type: "string" },
          projeto: { type: "string" },
          description: { type: "string" },
          due_date: { type: "string" },
          due_datetime: { type: "string" },
          deadline_date: { type: "string" },
          duration: { type: "integer" },
          labels: { type: "array", items: { type: "string" } },
          parent_id: { type: "string" },
          recorrencia: { type: "string" },
        },
        required: ["conteudo", "projeto"],
      },
    },
    async run(ctx, a) {
      const p: Record<string, unknown> = { content: a.conteudo, project_id: await ctx.todoist.projetoId(a.projeto) };
      for (const k of ["description", "deadline_date", "labels", "parent_id"]) if (a[k] != null) p[k] = a[k];
      if (a.duration) {
        if (a.recorrencia || a.due_datetime || a.due_date) {
          p.duration = a.duration;
          p.duration_unit = "minute";
        } else {
          // API do Todoist so aceita duration com data; preserva a estimativa na descricao
          const est = `Tempo previsto: ~${a.duration} min`;
          p.description = p.description ? `${p.description}\n${est}` : est;
        }
      }
      if (a.recorrencia) {
        p.due_string = a.recorrencia;
        p.due_lang = "en";
      } else if (a.due_datetime) {
        p.due_datetime = a.due_datetime;
      } else if (a.due_date) {
        p.due_date = a.due_date;
      }
      const t = await ctx.todoist.criarTarefa(p);
      await registrar(ctx, { entidade: "task", id: t.id, op: "add", antes: null, depois: resumo(t) });
      return resumo(t);
    },
  },
  {
    decl: {
      name: "atualizar_tarefa",
      description:
        "Atualiza campos de uma tarefa. 'campos' pode ter: content, description, labels, priority, due_date (data planejada de FAZER, YYYY-MM-DD ou null para remover), due_datetime (YYYY-MM-DDTHH:MM:00-03:00), deadline_date (PRAZO FINAL limite, YYYY-MM-DD — mudar deadline_date NAO deve mudar due_date), duration (minutos), parent_id (move para subtarefa). Reagendar tarefa recorrente para nova data/hora preserva a recorrencia automaticamente.",
      parameters: {
        type: "object",
        properties: { id: { type: "string" }, campos: { type: "object" } },
        required: ["id", "campos"],
      },
    },
    async run(ctx, a) {
      const todosCampos = Object.keys(a.campos ?? {});
      const permitidos = new Set<string>([...CAMPOS, "parent_id"]);
      const invalidos = todosCampos.filter((k) => !permitidos.has(k));
      if (invalidos.length) {
        throw new Error(`Campos nao suportados: ${invalidos.join(", ")}. Permitidos: ${[...permitidos].join(", ")}`);
      }
      if (!todosCampos.length) throw new Error(`Nenhum campo informado. Permitidos: ${[...permitidos].join(", ")}`);

      const antes = await ctx.todoist.obterTarefa(a.id);

      // Tarefa recorrente: bloquear remocao total da data (null), mas PERMITIR reagendar preservando due_string
      if (antes.due?.is_recurring && (a.campos.due_date === null || a.campos.due_datetime === null)) {
        throw new Error(
          `Bloqueado: "${antes.content}" e recorrente (${antes.due.string ?? "recorrente"}). Nao e possivel remover a data sem apagar a recorrencia. Reagende para outra data ou ajuste no app do Todoist.`,
        );
      }

      let t = antes;
      if ("parent_id" in a.campos && a.campos.parent_id) {
        t = await ctx.todoist.moverTarefa(a.id, { parent_id: String(a.campos.parent_id) });
        await registrar(ctx, {
          entidade: "task",
          id: a.id,
          op: "move",
          antes: { parent_id: antes.parent_id, project_id: antes.project_id },
          depois: { parent_id: String(a.campos.parent_id) },
        });
      }

      const chaves = todosCampos.filter((k) => (CAMPOS as readonly string[]).includes(k));
      if (chaves.length) {
        const campos = Object.fromEntries(chaves.map((k) => [k, a.campos[k]]));
        const payload = paraPayload(campos);
        // Preserva recorrencia ao mover uma ocorrencia (ex.: adiar calistenia para amanha ou antecipar sabado para sexta)
        if (antes.due?.is_recurring && antes.due.string && ("due_date" in campos || "due_datetime" in campos)) {
          payload.due_string = antes.due.string;
          payload.due_lang = antes.due.lang ?? "en";
        }
        t = await ctx.todoist.atualizarTarefa(a.id, payload);
        const op = "due_date" in campos || "due_datetime" in campos ? "reschedule" : "update";
        await registrar(ctx, { entidade: "task", id: a.id, op, antes: estadoAtual(antes, chaves), depois: campos });
      }
      return resumo(t);
    },
  },
  {
    decl: {
      name: "concluir_tarefa",
      description: "Marca uma tarefa como concluida.",
      parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    },
    async run(ctx, a) {
      const antes = await ctx.todoist.obterTarefa(a.id);
      await ctx.todoist.concluirTarefa(a.id);
      await registrar(ctx, {
        entidade: "task",
        id: a.id,
        op: "complete",
        antes: { recorrente: antes.due?.is_recurring ?? false, conteudo: antes.content },
        depois: null,
      });
      return { ok: true, concluida: antes.content };
    },
  },
  {
    decl: {
      name: "mover_para_backlog",
      description:
        "Move tarefas para o backlog (remove due_date/due_datetime e a etiqueta 'semana', preservando deadlines). Se 'ids' for omitido, move TODAS as tarefas nao-recorrentes que estejam hoje, atrasadas, nos proximos 7 dias ou com etiqueta 'semana'. Tarefas recorrentes sao sempre preservadas automaticamente.",
      parameters: {
        type: "object",
        properties: {
          ids: { type: "array", items: { type: "string" }, description: "IDs especificos; omita para mover todas as tarefas ativas da semana/hoje." },
        },
      },
    },
    async run(ctx, a) {
      let alvos: Task[];
      if (Array.isArray(a.ids) && a.ids.length) {
        alvos = await Promise.all((a.ids as string[]).map((id) => ctx.todoist.obterTarefa(id)));
      } else {
        alvos = await ctx.todoist.listarTarefas("overdue | 7 days | @semana");
      }

      const movidas: string[] = [];
      const mantidasRecorrentes: string[] = [];
      const erros: string[] = [];

      for (const t of alvos) {
        if (t.due?.is_recurring) {
          mantidasRecorrentes.push(t.content);
          continue;
        }
        const temData = Boolean(t.due?.date);
        const temSemana = t.labels.includes("semana");
        if (!temData && !temSemana) continue;

        const novasLabels = t.labels.filter((l) => l !== "semana");
        const campos: Record<string, unknown> = {};
        const antes: Record<string, unknown> = {};
        if (temData) {
          if (t.due!.date.includes("T")) {
            antes.due_datetime = t.due!.date;
            campos.due_datetime = null;
          } else {
            antes.due_date = t.due!.date;
            campos.due_date = null;
          }
        }
        if (temSemana) {
          antes.labels = t.labels;
          campos.labels = novasLabels;
        }

        try {
          await ctx.todoist.atualizarTarefa(t.id, paraPayload(campos));
          await registrar(ctx, { entidade: "task", id: t.id, op: "reschedule", antes, depois: campos });
          movidas.push(t.content);
        } catch (e) {
          erros.push(`${t.content}: ${(e as Error).message}`);
        }
      }

      return {
        movidas_count: movidas.length,
        movidas,
        mantidas_recorrentes: mantidasRecorrentes,
        erros,
      };
    },
  },
];
