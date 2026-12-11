import { Gemini } from "../ai/gemini";
import type { Content } from "../ai/model";
import { notificar } from "../notify";
import { agoraIso } from "../time";
import type { Ctx } from "../tools";
import { Todoist } from "../todoist";
import type { Env } from "../types";
import { montarContexto, rodarLoop, SYSTEM } from "./chat";

/** Executa um fluxo proativo: roda o loop sem historico, salva em messages e notifica. */
export async function fluxoProativo(
  env: Env,
  rotulo: string,
  instrucao: string,
  aviso: string,
): Promise<{ resposta: string; batch_id: string }> {
  const todoist = new Todoist(env.TODOIST_TOKEN);
  const modelo = new Gemini(env.GEMINI_API_KEY, env.GEMINI_MODEL);
  const ctx: Ctx = { db: env.DB, todoist, batchId: crypto.randomUUID() };

  const system = `${SYSTEM}\n\n${await montarContexto(env, todoist)}`;
  const contents: Content[] = [{ role: "user", parts: [{ text: instrucao }] }];
  const resposta = await rodarLoop(modelo, ctx, system, contents);

  const t = agoraIso();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO messages (role, conteudo, criado_em) VALUES ('user', ?, ?)").bind(`[${rotulo} automático]`, t),
    env.DB.prepare("INSERT INTO messages (role, conteudo, criado_em) VALUES ('assistant', ?, ?)").bind(resposta, t),
  ]);
  await notificar(env.NTFY_TOPIC, env.APP_URL, aviso, `Kairo - ${rotulo}`);
  return { resposta, batch_id: ctx.batchId };
}
