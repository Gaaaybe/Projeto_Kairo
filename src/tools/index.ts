import { regraTools } from "./regras";
import { reversaoTools } from "./reversao";
import { tarefaTools } from "./tarefas";
import type { Tool } from "./ctx";

export const tools: Tool[] = [...tarefaTools, ...regraTools, ...reversaoTools];
export const toolsPorNome = new Map(tools.map((t) => [t.decl.name, t]));
export type { Ctx } from "./ctx";
