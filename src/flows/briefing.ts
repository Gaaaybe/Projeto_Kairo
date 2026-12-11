import type { Env } from "../types";
import { fluxoProativo } from "./proativo";

const INSTRUCAO = `[BRIEFING DAS 11H - execucao automatica]
O bloco de trabalho (07h-11h) acabou. Monte o plano realista do restante do dia de hoje e aplique os ajustes necessarios no Todoist com as ferramentas:
- Considere tarefas de hoje, atrasadas, coluna Esta Semana (@semana) e prazos proximos; respeite TODAS as regras (limite de 2 a 3 tarefas 'pesado' por dia, horarios, habitos).
- Ignore tarefas com etiqueta 'bloqueado' e nunca de data a elas.
- Nunca reagende compromissos/lembretes com hora marcada (due contendo "T", ex.: provas, reunioes). Tarefas recorrentes podem ser adiadas para outro dia se necessario (a recorrencia e preservada automaticamente).
- Se hoje estiver leve (abaixo do limite de 'pesado'), voce pode puxar 1 tarefa de @semana (sem data) para hoje (definindo due_date de hoje).
- Se hoje estiver sobrecarregado ou com atrasadas sobrando, reagende o excesso para outro dia ou devolva para @semana (removendo due_date e mantendo 'semana').
- Tarefas 'planejar' pedem so uma sessao curta de definicao de escopo.
Termine com um resumo curto: o plano de hoje (maximo ~5 linhas) e o que voce alterou (explicando o motivo real).`;

export function briefing(env: Env) {
  return fluxoProativo(env, "Briefing 11h", INSTRUCAO, "Seu plano de hoje esta pronto. Toque para ver.");
}
