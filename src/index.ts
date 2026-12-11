import { GeminiError } from "./ai/gemini";
import { sintetizarVoz } from "./ai/tts";
import { briefing } from "./flows/briefing";
import { chat, type ChatInput } from "./flows/chat";
import { fechamento } from "./flows/fechamento";
import { semanal } from "./flows/semanal";
import { agora, agoraIso, formatarDueLocal, somarDias } from "./time";
import { Todoist } from "./todoist";
import { toolsPorNome } from "./tools";
import type { Env } from "./types";

function igual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function autorizado(req: Request, env: Env): boolean {
  const h = req.headers.get("authorization") ?? "";
  return h.startsWith("Bearer ") && igual(h.slice(7), env.APP_TOKEN);
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });

function responderErro(e: unknown): Response {
  console.error(e);
  if (e instanceof GeminiError) return json({ erro: e.message }, e.status);
  const msg = e instanceof Error ? e.message : "Erro interno";
  const status = msg === "Entrada vazia" ? 400 : 500;
  return json({ erro: msg }, status);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname.startsWith("/api/")) {
      if (!autorizado(req, env)) return json({ erro: "nao autorizado" }, 401);

      try {
        if (url.pathname === "/api/chat" && req.method === "POST") {
          const body = (await req.json()) as { texto?: string; audio?: string; mime?: string };
          const input: ChatInput = {
            texto: body.texto,
            audio: body.audio ? { mimeType: body.mime ?? "audio/webm", data: body.audio } : undefined,
          };
          return json(await chat(env, input));
        }

        if (url.pathname === "/api/tts" && req.method === "POST") {
          const { texto } = (await req.json()) as { texto?: string };
          const modelo = env.GEMINI_TTS_MODEL || "gemini-3.8-flash-lite-tts";
          const voz = env.GEMINI_TTS_VOICE || "Aoede";
          return json(await sintetizarVoz(env.GEMINI_API_KEY, modelo, voz, texto ?? ""));
        }

        if (url.pathname === "/api/desfazer" && req.method === "POST") {
          const { batch_id } = (await req.json()) as { batch_id?: string };
          const ctx = { db: env.DB, todoist: new Todoist(env.TODOIST_TOKEN), batchId: crypto.randomUUID() };
          return json(await toolsPorNome.get("desfazer_lote")!.run(ctx, { batch_id }));
        }

        if (url.pathname === "/api/messages" && req.method === "GET") {
          const r = await env.DB.prepare(
            "SELECT role, conteudo, criado_em FROM messages ORDER BY id DESC LIMIT 40",
          ).all();
          return json({ mensagens: r.results.reverse() });
        }

        if (url.pathname === "/api/hoje" && req.method === "GET") {
          const ts = await new Todoist(env.TODOIST_TOKEN).listarTarefas("today | overdue");
          const peso = (t: { labels: string[]; due: { date: string } | null }) =>
            (t.due?.date ?? "9999") + (t.labels.includes("pesado") ? "0" : "1");
          ts.sort((a, b) => peso(a).localeCompare(peso(b)));
          return json({ tarefas: ts.slice(0, 3).map((t) => ({ id: t.id, conteudo: t.content, labels: t.labels })) });
        }

        if (url.pathname === "/api/concluir" && req.method === "POST") {
          const { id } = (await req.json()) as { id: string };
          const ctx = { db: env.DB, todoist: new Todoist(env.TODOIST_TOKEN), batchId: crypto.randomUUID() };
          return json(await toolsPorNome.get("concluir_tarefa")!.run(ctx, { id }));
        }

        // ---------- Regras (Memoria Viva) ----------
        if (url.pathname === "/api/rules" && req.method === "GET") {
          const r = await env.DB.prepare("SELECT id, categoria, valor, atualizado_em FROM rules ORDER BY categoria, id").all();
          return json({ regras: r.results });
        }

        if (url.pathname.startsWith("/api/rules/")) {
          const id = decodeURIComponent(url.pathname.slice("/api/rules/".length)).trim();
          if (!id) return json({ erro: "id invalido" }, 400);

          if (req.method === "PUT") {
            const { categoria, valor } = (await req.json()) as { categoria?: string; valor?: unknown };
            if (!categoria || valor === undefined) return json({ erro: "categoria e valor obrigatorios" }, 400);
            const valorStr = typeof valor === "string" ? valor : JSON.stringify(valor);
            JSON.parse(valorStr); // valida JSON
            const existe = await env.DB.prepare("SELECT 1 FROM rules WHERE id=?").bind(id).first();
            if (existe) {
              await env.DB.prepare("UPDATE rules SET categoria=?, valor=?, atualizado_em=? WHERE id=?")
                .bind(categoria, valorStr, agoraIso(), id)
                .run();
            } else {
              await env.DB.prepare("INSERT INTO rules (id, categoria, valor, atualizado_em) VALUES (?,?,?,?)")
                .bind(id, categoria, valorStr, agoraIso())
                .run();
            }
            return json({ ok: true, id });
          }

          if (req.method === "DELETE") {
            await env.DB.prepare("DELETE FROM rules WHERE id=?").bind(id).run();
            return json({ ok: true, id });
          }
        }

        // ---------- Mini-Kanban (Hoje / Semana / Backlog) ----------
        if (url.pathname === "/api/kanban" && req.method === "GET") {
          const todoist = new Todoist(env.TODOIST_TOKEN);
          const [todas, projetos] = await Promise.all([todoist.listarTarefas(), todoist.listarProjetos()]);
          const projMap = new Map(projetos.map((p) => [p.id, p.name]));
          const hojeData = agora().data;
          const limiteSemana = somarDias(hojeData, 7);

          // Conta subtarefas por parent_id
          const subCount = new Map<string, number>();
          for (const t of todas) {
            if (t.parent_id) subCount.set(t.parent_id, (subCount.get(t.parent_id) ?? 0) + 1);
          }

          const card = (t: (typeof todas)[number]) => ({
            id: t.id,
            conteudo: t.content,
            description: t.description || "",
            projeto: projMap.get(t.project_id) ?? "",
            labels: t.labels,
            due: formatarDueLocal(t.due?.date),
            recorrente: t.due?.is_recurring ?? false,
            deadline: t.deadline?.date ?? null,
            duracao_min: t.duration?.amount ?? null,
            subtarefas: subCount.get(t.id) ?? 0,
          });

          const hoje: ReturnType<typeof card>[] = [];
          const semana: ReturnType<typeof card>[] = [];
          const backlog: ReturnType<typeof card>[] = [];

          for (const t of todas) {
            if (t.parent_id) continue; // ignora subtarefas soltas
            const dueLocal = formatarDueLocal(t.due?.date);
            const d = dueLocal ? dueLocal.slice(0, 10) : null;
            if (d && d <= hojeData) {
              hoje.push(card(t));
            } else if (t.labels.includes("semana") || (d && d <= limiteSemana)) {
              semana.push(card(t));
            } else if (!d && !t.labels.includes("bloqueado")) {
              backlog.push(card(t));
            }
          }

          return json({ hoje, semana, backlog });
        }

        if (url.pathname === "/api/kanban/mover" && req.method === "POST") {
          const { id, destino } = (await req.json()) as { id: string; destino: "hoje" | "semana" | "backlog" };
          const todoist = new Todoist(env.TODOIST_TOKEN);
          const ctx = { db: env.DB, todoist, batchId: crypto.randomUUID() };
          const atual = await todoist.obterTarefa(id);
          const hojeData = agora().data;
          const semSemana = atual.labels.filter((l) => l !== "semana");

          if (destino === "hoje") {
            const campos: Record<string, unknown> = { due_date: hojeData };
            if (atual.labels.includes("semana")) campos.labels = semSemana;
            return json(await toolsPorNome.get("atualizar_tarefa")!.run(ctx, { id, campos }));
          }
          if (destino === "semana") {
            const labels = atual.labels.includes("semana") ? atual.labels : [...atual.labels, "semana"];
            const campos: Record<string, unknown> = atual.due?.is_recurring
              ? { labels }
              : { due_date: null, labels };
            return json(await toolsPorNome.get("atualizar_tarefa")!.run(ctx, { id, campos }));
          }
          if (destino === "backlog") {
            const campos: Record<string, unknown> = { due_date: null, labels: semSemana };
            return json(await toolsPorNome.get("atualizar_tarefa")!.run(ctx, { id, campos }));
          }
          return json({ erro: "destino invalido" }, 400);
        }

        // Disparo manual dos fluxos proativos (para testar sem esperar o cron)
        const fluxos: Record<string, (e: Env) => Promise<unknown>> = {
          "/api/trigger/briefing": briefing,
          "/api/trigger/fechamento": fechamento,
          "/api/trigger/semanal": semanal,
        };
        const fluxo = fluxos[url.pathname];
        if (fluxo && req.method === "POST") {
          return json(await fluxo(env));
        }
        return json({ erro: "rota nao encontrada" }, 404);
      } catch (e) {
        return responderErro(e);
      }
    }

    return env.ASSETS.fetch(req);
  },

  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    switch (controller.cron) {
      case "0 14 * * 1-5":
        await briefing(env);
        break;
      case "0 17 * * 1":
        await semanal(env);
        break;
      case "0 0 * * 2-6":
        await fechamento(env);
        break;
      default:
        console.error(`Cron desconhecido: ${controller.cron}`);
    }
  },
} satisfies ExportedHandler<Env>;
