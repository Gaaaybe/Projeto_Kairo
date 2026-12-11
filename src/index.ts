import { GeminiError } from "./ai/gemini";
import { briefing } from "./flows/briefing";
import { chat, type ChatInput } from "./flows/chat";
import { fechamento } from "./flows/fechamento";
import { semanal } from "./flows/semanal";
import type { Env } from "./types";
import { Todoist } from "./todoist";
import { toolsPorNome } from "./tools";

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

      if (url.pathname === "/api/chat" && req.method === "POST") {
        try {
          const body = (await req.json()) as { texto?: string; audio?: string; mime?: string };
          const input: ChatInput = {
            texto: body.texto,
            audio: body.audio ? { mimeType: body.mime ?? "audio/webm", data: body.audio } : undefined,
          };
          return json(await chat(env, input));
        } catch (e) {
          return responderErro(e);
        }
      }
      if (url.pathname === "/api/messages" && req.method === "GET") {
        const r = await env.DB.prepare(
          "SELECT role, conteudo, criado_em FROM messages ORDER BY id DESC LIMIT 40",
        ).all();
        return json({ mensagens: r.results.reverse() });
      }

      if (url.pathname === "/api/hoje" && req.method === "GET") {
        try {
          const ts = await new Todoist(env.TODOIST_TOKEN).listarTarefas("today | overdue");
          const peso = (t: { labels: string[]; due: { date: string } | null }) =>
            (t.due?.date ?? "9999") + (t.labels.includes("pesado") ? "0" : "1");
          ts.sort((a, b) => peso(a).localeCompare(peso(b)));
          return json({ tarefas: ts.slice(0, 3).map((t) => ({ id: t.id, conteudo: t.content, labels: t.labels })) });
        } catch (e) {
          return json({ erro: (e as Error).message }, 500);
        }
      }

      if (url.pathname === "/api/concluir" && req.method === "POST") {
        try {
          const { id } = (await req.json()) as { id: string };
          const ctx = { db: env.DB, todoist: new Todoist(env.TODOIST_TOKEN), batchId: crypto.randomUUID() };
          return json(await toolsPorNome.get("concluir_tarefa")!.run(ctx, { id }));
        } catch (e) {
          return json({ erro: (e as Error).message }, 500);
        }
      }

      // Disparo manual dos fluxos proativos (para testar sem esperar o cron)
      const fluxos: Record<string, (e: Env) => Promise<unknown>> = {
        "/api/trigger/briefing": briefing,
        "/api/trigger/fechamento": fechamento,
        "/api/trigger/semanal": semanal,
      };
      const fluxo = fluxos[url.pathname];
      if (fluxo && req.method === "POST") {
        try {
          return json(await fluxo(env));
        } catch (e) {
          return responderErro(e);
        }
      }
      return json({ erro: "rota nao encontrada" }, 404);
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
