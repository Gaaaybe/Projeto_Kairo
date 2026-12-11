import { agoraIso } from "../time";
import { paraPayload } from "./tarefas";
import type { Ctx, Tool } from "./ctx";

interface Linha {
  id: number;
  entidade: "rule" | "task";
  entidade_id: string;
  op: string;
  antes: string | null;
  depois: string | null;
}

async function reverter(ctx: Ctx, c: Linha): Promise<string | null> {
  const antes = c.antes ? JSON.parse(c.antes) : null;
  if (c.entidade === "task") {
    switch (c.op) {
      case "add":
        await ctx.todoist.apagarTarefa(c.entidade_id);
        return null;
      case "update":
      case "reschedule":
        await ctx.todoist.atualizarTarefa(c.entidade_id, paraPayload(antes));
        return null;
      case "move":
        await ctx.todoist.moverTarefa(
          c.entidade_id,
          antes.parent_id ? { parent_id: antes.parent_id } : { project_id: antes.project_id },
        );
        return null;
      case "complete":
        if (antes?.recorrente) {
          return `"${antes.conteudo}" e recorrente: nao reabri via API para nao corromper a proxima data. Ajuste no app do Todoist se precisar.`;
        }
        await ctx.todoist.reabrirTarefa(c.entidade_id);
        return null;
    }
  } else {
    switch (c.op) {
      case "add":
        await ctx.db.prepare("DELETE FROM rules WHERE id=?").bind(c.entidade_id).run();
        return null;
      case "update":
        await ctx.db
          .prepare("UPDATE rules SET valor=?, atualizado_em=? WHERE id=?")
          .bind(antes.valor, agoraIso(), c.entidade_id)
          .run();
        return null;
      case "remove":
        await ctx.db
          .prepare("INSERT INTO rules (id, categoria, valor, atualizado_em) VALUES (?,?,?,?)")
          .bind(c.entidade_id, antes.categoria, antes.valor, agoraIso())
          .run();
        return null;
    }
  }
  return `Operacao nao reversivel: ${c.entidade}/${c.op}`;
}

export const reversaoTools: Tool[] = [
  {
    decl: {
      name: "listar_lotes",
      description: "Lista os ultimos lotes de alteracoes (mais recente primeiro), com horario UTC e resumo.",
      parameters: { type: "object", properties: { n: { type: "integer" } } },
    },
    async run(ctx, a) {
      const r = await ctx.db
        .prepare(
          `SELECT batch_id, MIN(criado_em) AS inicio, COUNT(*) AS alteracoes,
                  SUM(revertido) AS revertidas, GROUP_CONCAT(entidade || ':' || op, ', ') AS resumo
           FROM changes GROUP BY batch_id ORDER BY MAX(id) DESC LIMIT ?`,
        )
        .bind(Math.min(a.n ?? 5, 20))
        .all();
      return { lotes: r.results };
    },
  },
  {
    decl: {
      name: "desfazer_lote",
      description:
        "Reverte as alteracoes ainda nao revertidas de um lote, em ordem inversa. Sem batch_id, usa o ultimo lote com alteracoes pendentes de reversao.",
      parameters: { type: "object", properties: { batch_id: { type: "string" } } },
    },
    async run(ctx, a) {
      let batch: string | undefined = a.batch_id;
      if (!batch) {
        const r = await ctx.db
          .prepare("SELECT batch_id FROM changes WHERE revertido=0 AND batch_id<>? ORDER BY id DESC LIMIT 1")
          .bind(ctx.batchId)
          .first<{ batch_id: string }>();
        batch = r?.batch_id;
      }
      if (!batch) return { ok: false, aviso: "Nada para desfazer." };

      const linhas = await ctx.db
        .prepare("SELECT id, entidade, entidade_id, op, antes, depois FROM changes WHERE batch_id=? AND revertido=0 ORDER BY id DESC")
        .bind(batch)
        .all<Linha>();
      const avisos: string[] = [];
      let revertidas = 0;
      for (const c of linhas.results) {
        try {
          const aviso = await reverter(ctx, c);
          if (aviso) avisos.push(aviso);
          // Linhas puladas (aviso) tambem sao marcadas, para nao tentar de novo.
          await ctx.db.prepare("UPDATE changes SET revertido=1 WHERE id=?").bind(c.id).run();
          if (!aviso) revertidas++;
        } catch (e) {
          avisos.push(`Falha ao reverter ${c.entidade}/${c.op} ${c.entidade_id}: ${(e as Error).message}`);
        }
      }
      return { ok: true, batch_id: batch, revertidas, avisos };
    },
  },
];
