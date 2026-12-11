import type { ToolDecl } from "../ai/model";
import type { Todoist } from "../todoist";
import { agoraIso } from "../time";

export interface Ctx {
  db: D1Database;
  todoist: Todoist;
  batchId: string;
}

export interface Tool {
  decl: ToolDecl;
  run(ctx: Ctx, args: any): Promise<unknown>;
}

export async function registrar(
  ctx: Ctx,
  c: { entidade: "rule" | "task"; id: string; op: string; antes: unknown; depois: unknown },
): Promise<void> {
  await ctx.db
    .prepare(
      "INSERT INTO changes (batch_id, entidade, entidade_id, op, antes, depois, criado_em) VALUES (?,?,?,?,?,?,?)",
    )
    .bind(
      ctx.batchId,
      c.entidade,
      c.id,
      c.op,
      c.antes === undefined ? null : JSON.stringify(c.antes),
      c.depois === undefined ? null : JSON.stringify(c.depois),
      agoraIso(),
    )
    .run();
}
