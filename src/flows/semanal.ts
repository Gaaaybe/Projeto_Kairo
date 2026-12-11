import type { Env } from "../types";
import { fluxoProativo } from "./proativo";

const INSTRUCAO = `[PLANEJAMENTO SEMANAL - execucao automatica de segunda as 14h]
Hora de revisar o Kanban da semana. NAO altere nenhuma tarefa agora: apenas sugira e aguarde o OK do usuario no chat.
1. Use listar_tarefas com filtro "no date & !@semana & !@bloqueado & !subtask" para ver o Backlog atual.
2. Considere o que ja esta agendado na semana (TAREFAS DA SEMANA), os PROXIMOS DEADLINES e as REGRAS (limite de 2-3 tarefas 'pesado' por dia, sabado para casa, horarios de trabalho).
3. Sugira de forma enxuta (3 a 6 itens) o que vale subir do Backlog para Esta Semana (@semana), priorizando prazos proximos e equilibrio entre areas.
4. Destaque se ja houver muita coisa em @semana que talvez deva voltar para o Backlog.
5. Pergunte se o usuario aprova subir essas tarefas para @semana ou quer ajustar algo.`;

export function semanal(env: Env) {
  return fluxoProativo(env, "Planejamento Semanal", INSTRUCAO, "Hora de planejar a semana. Toque para revisar o backlog.");
}
