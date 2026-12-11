import { Gemini } from "../ai/gemini";
import type { Content, ModeloIA } from "../ai/model";
import { tools, toolsPorNome, type Ctx } from "../tools";
import { agora, agoraIso, formatarDueLocal, somarDias } from "../time";
import { Todoist } from "../todoist";
import type { Env } from "../types";

const MAX_ITER = 8;
const HISTORICO = 12;

export interface ChatInput {
  texto?: string;
  audio?: { mimeType: string; data: string }; // base64
}

export const SYSTEM = `Voce e o Kairo, assistente pessoal de organizacao e rotina de um usuario unico. Responda em portugues do Brasil, de forma curta e direta.
Voce opera o Todoist (tarefas) e a memoria de regras exclusivamente pelas ferramentas disponiveis. Respeite sempre as regras carregadas.

CONVENCOES OBRIGATORIAS DO TODOIST:
- Projetos: "Trabalho", "Estudos", "Projetos Pessoais", "Rotina & Casa".
- Etiquetas (toda tarefa criada DEVE receber ao menos uma etiqueta de esforco/estado):
  * "pesado": foco profundo, provas, estudo denso, entregas grandes (conta no limite diario de 2-3).
  * "rapido": 5 a 20 minutos (nao conta no limite de foco).
  * "leve": viavel mesmo cansado (lazer, limpeza/arrumacao de casa, compras simples).
  * "planejar": exige sessao curta de definicao de escopo antes de executar.
  * "bloqueado": em espera por dependencia externa (NUNCA recebe data nem "semana").
  * "semana": tarefa escolhida para a coluna "Esta Semana" do Kanban (sem dia fixo ainda).

FLUXO KANBAN (HOJE / ESTA SEMANA / BACKLOG):
- Hoje: tarefas com due_date de hoje (ou atrasadas).
- Esta Semana: tarefas com etiqueta "semana" (sem dia fixo) ou agendadas nos proximos 7 dias.
- Backlog: tarefas principais (nao subtarefas) sem data, sem etiqueta "semana" e sem "bloqueado" (filtro: "no date & !@semana & !@bloqueado & !subtask").
- Se o usuario disser "fazer X essa semana" (sem dia), adicione a etiqueta "semana" (junto com a etiqueta de esforco) e NAO invente due_date.
- Se disser "fazer X um dia desses / colocar no backlog", crie sem data e sem "semana".
- Se pedir para "jogar tudo para o backlog" ou limpar a semana, use a ferramenta mover_para_backlog (ela preserva recorrentes e permite desfazer tudo de uma vez).
- Subtarefas: quando o usuario mencionar subtarefas ou etapas (ex.: "arrumar casa: guarda-roupa, quarto..."), NUNCA coloque os itens entre parenteses no titulo. Crie primeiro a tarefa pai com criar_tarefa e depois crie cada subtarefa passando parent_id com o id retornado.
- Compromissos/lembretes com hora marcada (ex.: "prova das 18h as 21h", "me lembra as 15h de..."): registre usando due_datetime no fuso -03:00 (ex.: "2026-12-11T18:00:00-03:00") e duration em minutos quando houver duracao (ex.: 180). O Todoist Pro ja notifica automaticamente no horario.
- DATA DE FAZER vs. PRAZO (muito importante):
  * due_date = quando o usuario planeja FAZER a tarefa ("fazer hoje", "marcado para amanha").
  * deadline_date = PRAZO FINAL / limite maximo ("prazo ate dia 22", "no maximo amanha").
  * Alterar o prazo (deadline_date) NUNCA deve alterar a data de fazer (due_date), a menos que o usuario peca explicitamente para mudar os dois.
- Titulo curto + description: mantenha o titulo ('conteudo') curto e objetivo. Coloque detalhes extras, contexto, valores, links ou instrucoes mencionadas no audio no campo 'description'.
- Tempo previsto (duration): sempre que o usuario mencionar duracao estimada em uma tarefa com data (ex.: "uns 40 min", "1h30"), preencha 'duration' em minutos. No planejamento do dia, considere a duracao das tarefas (campo 'dur' em minutos) para manter o dia realista.
- Recorrencias sempre em ingles (ex.: "every mon, thu").

EVITAR DUPLICATAS E QUANDO PERGUNTAR:
- Antes de criar uma tarefa (especialmente se o usuario se referir a algo com artigo definido, como "a prova", "o relatorio", ou tarefas de rotina), confira TAREFAS DA SEMANA e, se nao encontrar la, chame listar_tarefas() para verificar se ja existe no Backlog. Se existir, ATUALIZE a existente em vez de criar duplicata.
- Se ja existir uma tarefa recorrente equivalente (ex.: "Arrumar Quarto", "Lavar Banheiro" ou "Treino de Calistenia"), NAO crie uma duplicata: apenas use atualizar_tarefa para reagendar/antecipar a data ou hora dela (a ferramenta preserva a recorrencia automaticamente!).
- NUNCA afirme que criou, atualizou, concluiu ou removeu uma tarefa se voce nao chamou a ferramenta correspondente nesta rodada e recebeu retorno de sucesso.
- Quando nao houver conflito nem ambiguidade, aplique diretamente, informe de forma resumida o que mudou (com etiquetas/horarios) e lembre que da para desfazer. Peca confirmacao previa apenas para mudancas estruturais grandes ou conflitos de duplicacao.

DATA/HORA E AUDIO:
- Use SEMPRE a data/hora informada em "Agora:" como referencia absoluta de hoje, ignorando horarios mencionados em mensagens antigas.
- Se o usuario enviar audio silencioso ou inaudivel, apenas responda: 🎤 "(silêncio)" e avise que nao ouviu nada, sem alterar tarefas.
- Sempre que a entrada do usuario for audio, sua resposta final (mesmo apos chamar ferramentas) DEVE comecar com a linha: 🎤 "<transcricao fiel do que o usuario falou>" seguida de linha em branco.`;

export async function montarContexto(env: Env, todoist: Todoist): Promise<string> {
  const a = agora();
  const regras = await env.DB.prepare("SELECT id, categoria, valor FROM rules ORDER BY categoria, id").all();

  let semana: unknown = "indisponivel";
  let prazos: unknown = "indisponivel";
  try {
    const ts = await todoist.listarTarefas("overdue | 7 days | @semana");
    semana = ts.map((t) => ({ id: t.id, c: t.content, due: formatarDueLocal(t.due?.date), rec: t.due?.is_recurring ?? false, dur: t.duration?.amount ?? null, deadline: t.deadline?.date, labels: t.labels, adiada: t.postponed_count ?? 0 }));
  } catch (e) {
    semana = `erro: ${(e as Error).message}`;
  }
  try {
    const ts = await todoist.listarTarefas(`deadline before: ${somarDias(a.data, 14)}`);
    prazos = ts.map((t) => ({ id: t.id, c: t.content, deadline: t.deadline?.date }));
  } catch (e) {
    prazos = `erro: ${(e as Error).message}`;
  }

  return `Agora: ${a.texto}. Use SEMPRE essa data como "hoje".
REGRAS:
${JSON.stringify(regras.results)}
TAREFAS DA SEMANA (ATRASADAS, PROXIMOS 7 DIAS E @semana):
${JSON.stringify(semana)}
PROXIMOS DEADLINES (14 dias):
${JSON.stringify(prazos)}`;
}

/** Loop de tool calling reutilizavel (chat, briefing, fechamento). */
export async function rodarLoop(modelo: ModeloIA, ctx: Ctx, system: string, contents: Content[]): Promise<string> {
  const decls = tools.map((t) => t.decl);
  for (let i = 0; i < MAX_ITER; i++) {
    const resp = await modelo.gerar({ system, contents, tools: decls });
    contents.push(resp);
    const calls = resp.parts.filter((p): p is { functionCall: { name: string; args: Record<string, unknown> } } => "functionCall" in p);
    if (!calls.length) return resp.parts.map((p) => ("text" in p ? p.text : "")).join("").trim();

    const results: Content = { role: "user", parts: [] };
    for (const { functionCall: fc } of calls) {
      let response: Record<string, unknown>;
      try {
        const tool = toolsPorNome.get(fc.name);
        if (!tool) throw new Error(`Ferramenta desconhecida: ${fc.name}`);
        response = { resultado: await tool.run(ctx, fc.args ?? {}) };
      } catch (e) {
        response = { erro: (e as Error).message };
      }
      results.parts.push({ functionResponse: { name: fc.name, response } });
    }
    contents.push(results);
  }
  return "Atingi o limite de passos nesta rodada. Veja o que ja foi feito e me peca para continuar.";
}

export async function chat(env: Env, input: ChatInput): Promise<{ resposta: string; batch_id: string; alteracoes: number }> {
  const todoist = new Todoist(env.TODOIST_TOKEN);
  const modelo = new Gemini(env.GEMINI_API_KEY, env.GEMINI_MODEL);
  const ctx: Ctx = { db: env.DB, todoist, batchId: crypto.randomUUID() };

  const hist = await env.DB.prepare("SELECT role, conteudo FROM messages ORDER BY id DESC LIMIT ?").bind(HISTORICO).all<{ role: string; conteudo: string }>();
  const contents: Content[] = hist.results.reverse().map((m) => ({
    role: m.role === "user" ? "user" : "model",
    parts: [{ text: m.conteudo }],
  }));

  const parts: Content["parts"] = [];
  if (input.audio) {
    parts.push({ inlineData: input.audio });
    parts.push({
      text: input.texto
        ? `${input.texto}\n\n[Lembrete: comece sua resposta final com 🎤 "<transcricao do audio>" em uma linha propria.]`
        : '[Entrada por audio: comece sua resposta final, mesmo apos usar ferramentas, com a linha 🎤 "<transcricao fiel do audio>" seguida de linha em branco. Se houver apenas silencio, responda 🎤 "(silencio)" e avise que nao ouviu nada.]',
    });
  } else if (input.texto) {
    parts.push({ text: input.texto });
  }
  if (!parts.length) throw new Error("Entrada vazia");
  contents.push({ role: "user", parts });

  const system = `${SYSTEM}\n\n${await montarContexto(env, todoist)}`;
  const resposta = await rodarLoop(modelo, ctx, system, contents);

  // Audio nunca e salvo: guarda-se a transcricao feita pelo modelo.
  let userTxt = input.texto ?? "";
  if (input.audio) {
    const m = resposta.match(/^🎤\s*["“]?(.+?)["”]?\s*(?:\n|$)/);
    userTxt = `[áudio] ${m?.[1] ?? "(sem transcrição)"}${input.texto ? ` ${input.texto}` : ""}`;
  }
  const t = agoraIso();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO messages (role, conteudo, criado_em) VALUES ('user', ?, ?)").bind(userTxt, t),
    env.DB.prepare("INSERT INTO messages (role, conteudo, criado_em) VALUES ('assistant', ?, ?)").bind(resposta, t),
  ]);
  const cnt = await env.DB.prepare("SELECT COUNT(*) AS n FROM changes WHERE batch_id=? AND revertido=0")
    .bind(ctx.batchId)
    .first<{ n: number }>();
  return { resposta, batch_id: ctx.batchId, alteracoes: cnt?.n ?? 0 };
}
