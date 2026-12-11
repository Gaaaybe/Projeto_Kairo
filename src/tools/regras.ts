import { agoraIso } from "../time";
import { registrar, type Tool } from "./ctx";

export const regraTools: Tool[] = [
  {
    decl: {
      name: "listar_regras",
      description: "Lista as regras (memoria viva) do usuario.",
      parameters: { type: "object", properties: {} },
    },
    async run(ctx) {
      const r = await ctx.db.prepare("SELECT id, categoria, valor FROM rules ORDER BY categoria, id").all();
      return { regras: r.results };
    },
  },
  {
    decl: {
      name: "add_rule",
      description: "Adiciona uma regra. categoria: limite | horario | habito | bloqueio | geral. valor: objeto JSON.",
      parameters: {
        type: "object",
        properties: { id: { type: "string" }, categoria: { type: "string" }, valor: { type: "object" } },
        required: ["id", "categoria", "valor"],
      },
    },
    async run(ctx, a) {
      const valor = JSON.stringify(a.valor);
      await ctx.db
        .prepare("INSERT INTO rules (id, categoria, valor, atualizado_em) VALUES (?,?,?,?)")
        .bind(a.id, a.categoria, valor, agoraIso())
        .run();
      await registrar(ctx, { entidade: "rule", id: a.id, op: "add", antes: null, depois: { categoria: a.categoria, valor: a.valor } });
      return { ok: true };
    },
  },
  {
    decl: {
      name: "update_rule",
      description: "Substitui o valor (JSON) de uma regra existente.",
      parameters: {
        type: "object",
        properties: { id: { type: "string" }, valor: { type: "object" } },
        required: ["id", "valor"],
      },
    },
    async run(ctx, a) {
      const antes = await ctx.db.prepare("SELECT categoria, valor FROM rules WHERE id=?").bind(a.id).first<{ categoria: string; valor: string }>();
      if (!antes) throw new Error(`Regra inexistente: ${a.id}`);
      await ctx.db
        .prepare("UPDATE rules SET valor=?, atualizado_em=? WHERE id=?")
        .bind(JSON.stringify(a.valor), agoraIso(), a.id)
        .run();
      await registrar(ctx, { entidade: "rule", id: a.id, op: "update", antes, depois: { valor: a.valor } });
      return { ok: true };
    },
  },
  {
    decl: {
      name: "remove_rule",
      description: "Remove uma regra.",
      parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    },
    async run(ctx, a) {
      const antes = await ctx.db.prepare("SELECT categoria, valor FROM rules WHERE id=?").bind(a.id).first<{ categoria: string; valor: string }>();
      if (!antes) throw new Error(`Regra inexistente: ${a.id}`);
      await ctx.db.prepare("DELETE FROM rules WHERE id=?").bind(a.id).run();
      await registrar(ctx, { entidade: "rule", id: a.id, op: "remove", antes, depois: null });
      return { ok: true };
    },
  },
];
