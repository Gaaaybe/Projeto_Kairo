import type { Env } from "../types";
import { fluxoProativo } from "./proativo";

const INSTRUCAO = `[FECHAMENTO DAS 21H - execucao automatica]
Faca o fechamento do dia. NAO reagende nem altere nada agora: o reagendamento acontece quando o usuario responder no chat.
- Liste o que ficou pendente hoje (tarefas de hoje e atrasadas).
- Destaque tarefas com adiada_vezes >= 3 e sugira quebrar em subtarefas ou reclassificar como 'planejar'.
- Se hoje for sexta-feira, lembre a regra de fechamento de sexta (sobras de estudos/projetos vao para segunda ou voltam para @semana, sabado fica para casa).
- Pergunte como o usuario quer reorganizar as sobras (reagendar para amanha/outro dia, devolver para @semana ou jogar para o backlog).
Resumo curto e direto.`;

export function fechamento(env: Env) {
  return fluxoProativo(env, "Fechamento 21h", INSTRUCAO, "Hora do fechamento do dia. Toque para revisar.");
}
