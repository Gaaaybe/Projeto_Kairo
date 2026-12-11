# Especificação Técnica: Kairo (Assistente Pessoal de Rotina)

## 1. Visão Geral e Premissas

Construir apenas o **cérebro** de um assistente pessoal de organização e rotina ("Kairo"), utilizando o **Todoist Pro** como banco de dados de tarefas, calendário, recorrências e interface principal. O objetivo é eliminar o esforço mental de planejar, mantendo o escopo mínimo e sem manutenção de servidores.

* **Usuário único:** foco em simplicidade (autenticação por token fixo `APP_TOKEN` no header/localStorage).
* **Fuso horário:** `America/Fortaleza` (UTC-3 fixo, sem horário de verão). O Worker e o SQLite operam em UTC: **nunca** usar `new Date().toISOString()` ou `datetime('now')` para decidir "hoje". Calcular data/hora local via `Intl.DateTimeFormat` com `timeZone: 'America/Fortaleza'` e injetar no system prompt (ex.: "Hoje é quinta-feira, 2026-12-10, 21:36"). Entre 21h e 23h59 locais já é o dia seguinte em UTC.
* **Dispositivos:** Desktop Linux (Pop!_OS + Chrome, com suporte a instalação de PWA) e Android (Samsung, com atalho de PWA e mapeamento via Modos e Rotinas).
* **Fora de escopo na Fase 1:** Gemini Live API (WebSocket), Capacitor/APK nativo, integrações com Notion/Obsidian, telas complexas de CRUD de tarefas na PWA (o Todoist já faz isso).

---

## 2. Stack e Infraestrutura

Tudo hospedado na **Cloudflare** (plano gratuito, HTTPS nativo, mesmo domínio para API e PWA sem CORS):

* **Backend + Crons:** Cloudflare Workers (TypeScript). Usar `fetch` nativo para Todoist e Gemini (evitar SDKs pesados que dependam de módulos nativos do Node).
* **Banco de Dados:** Cloudflare D1 (SQLite) para regras editáveis, histórico de alterações (desfazer) e janela curta de mensagens.
* **Frontend (PWA):** Cloudflare Static Assets / Pages servido no mesmo Worker (`public/`). Interface minimalista de chat + botão de gravação de áudio (*walkie-talkie*).
* **IA:** Gemini Flash via API REST (`fetch`), encapsulado atrás de uma interface própria para permitir troca futura de provedor. Recebe áudio `.webm` (Opus) via `inlineData` (base64) diretamente na chamada multimodal + *tool calling*.
* **Notificações:** `ntfy.sh` via `POST` simples. Usar um nome de tópico aleatório longo (UUID) e nunca enviar dados sensíveis no corpo da notificação (apenas aviso curto + link para a PWA).

### Segredos (`wrangler secret`)

* `TODOIST_TOKEN`
* `GEMINI_API_KEY`
* `NTFY_TOPIC`
* `APP_TOKEN`

---

## 3. Estrutura de Diretórios

```text
Kairo/
├── wrangler.toml              # crons, binding D1, static assets
├── migrations/
│   ├── 0001_init.sql          # schema das tabelas
│   └── 0002_seed_rules.sql    # carga inicial de regras
├── src/
│   ├── index.ts               # fetch (rotas API) + scheduled (crons)
│   ├── ai/
│   │   ├── model.ts           # interface: gerar(contexto, ferramentas, audio?)
│   │   └── gemini.ts          # implementacao REST via fetch
│   ├── todoist.ts             # cliente REST da API v1 do Todoist
│   ├── tools/                 # definicao de schemas + handlers das tools
│   ├── flows/
│   │   ├── chat.ts            # loop de tool calling (limite 8 iteracoes)
│   │   ├── proativo.ts        # base compartilhada dos fluxos proativos
│   │   ├── briefing.ts        # fluxo das 11h
│   │   ├── semanal.ts         # planejamento semanal (segunda 14h)
│   │   └── fechamento.ts      # fluxo das 21h
│   └── notify.ts              # envio de POST para o ntfy
└── public/                    # PWA: index.html, app.js, manifest.json, sw.js

```

---

## 4. Integração Todoist (API v1 Validada)

A REST v2 foi descontinuada; usar exclusivamente o prefixo `https://api.todoist.com/api/v1/`.

* **Paginação:** `GET /api/v1/tasks` retorna `{ results: Task[], next_cursor: string | null }`. O cliente deve iterar enquanto `next_cursor` não for nulo.
* **Filtros:** usar `GET /api/v1/tasks/filter?query=...` para consultas filtradas (ex.: `today | overdue`).
* **Datas e Prazos (validado em conta Pro):**
* `due_date`: data planejada de execução em ISO (`YYYY-MM-DD`).
* `due_datetime`: compromisso/lembrete com hora marcada em RFC3339 (`YYYY-MM-DDTHH:MM:00-03:00`).
* `deadline_date`: prazo final real em ISO (`YYYY-MM-DD`), retornado no objeto como `deadline.date`. Alterar `deadline_date` nunca altera `due_date`.
* `due_string`: usar **apenas** para criar recorrências, sempre em inglês com `due_lang: "en"` (ex.: `"every mon, tue, thu, fri"`). Ao reagendar uma tarefa recorrente, o cliente reenvia `due_string` + `due_lang` junto com a nova data/hora para preservar a recorrência automaticamente.


* **Campos úteis confirmados:** `description` (notas), `duration` (em minutos, para blocos no calendário), `labels`, `parent_id` (subtarefas) e `postponed_count` (somente leitura: indica quantas vezes a tarefa foi adiada).

### Convenções no Todoist

* **Projetos (áreas):** `Trabalho`, `Estudos`, `Projetos Pessoais`, `Rotina & Casa`.
* **Etiquetas:**
* `pesado`: exige foco profundo (conta no limite diário de 2 a 3 tarefas).
* `rapido`: 5 a 20 minutos (não conta no limite de tarefas pesadas).
* `leve`: viável mesmo cansado (lazer, organização simples).
* `planejar`: demanda sessão curta de definição de escopo antes de executar.
* `bloqueado`: em espera por dependência externa (nunca recebe `due_date` nem `semana`).
* `semana`: tarefa escolhida para a coluna "Esta Semana" do Kanban (sem dia fixo ainda).

**Quadro Kanban no Todoist Pro (Filtro em modo Quadro):**
```text
today | overdue, @semana | (7 days & !today), no date & !@semana & !subtask
```



---

## 5. Schema do D1 e Seed de Regras

### `migrations/0001_init.sql`

```sql
CREATE TABLE rules (
  id TEXT PRIMARY KEY,          -- ex: 'limite_foco'
  categoria TEXT NOT NULL,      -- limite | horario | habito | bloqueio | geral
  valor TEXT NOT NULL,          -- JSON estruturado
  atualizado_em TEXT NOT NULL
);

CREATE TABLE changes (          -- historico e suporte a desfazer por lote
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id TEXT NOT NULL,       -- UUID da execucao (chat ou cron)
  entidade TEXT NOT NULL,       -- 'rule' | 'task'
  entidade_id TEXT NOT NULL,
  op TEXT NOT NULL,             -- add | update | remove | reschedule | complete
  antes TEXT,                   -- JSON do estado anterior
  depois TEXT,                  -- JSON do novo estado
  revertido INTEGER DEFAULT 0,
  criado_em TEXT NOT NULL
);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL,           -- 'user' | 'assistant'
  conteudo TEXT NOT NULL,
  criado_em TEXT NOT NULL
);

```

### `migrations/0002_seed_rules.sql`

```sql
INSERT INTO rules (id, categoria, valor, atualizado_em) VALUES
('horario_trabalho', 'horario', '{"dias":[1,2,3,4,5],"inicio":"07:00","fim":"11:00","regra":"Nunca agendar tarefas pessoais, estudos, treinos ou casa neste bloco"}', datetime('now')),
('limite_foco', 'limite', '{"max_tarefas_pesadas_dia":3,"ideal_dia":2,"etiqueta":"pesado"}', datetime('now')),
('habito_calistenia', 'habito', '{"frequencia_semanal":4,"duracao_min":20,"status":"planejado","dias_padrao":["mon","tue","thu","fri"]}', datetime('now')),
('habito_corrida', 'habito', '{"frequencia_semanal":4,"status":"pendente_planejamento","regra":"Agendar sessao de planejamento antes de criar recorrencia fixa"}', datetime('now')),
('rotina_casa', 'habito', '{"sabado":["Arrumar Quarto (guarda-roupa e limpeza)","Lavar Banheiro"],"semanal":["Lavar Roupas"]}', datetime('now')),
('bloqueio_aetherium', 'bloqueio', '{"projeto_bloqueado":"Aetherium","depende_de":"Atualizacao do Sistema Espirito e Caos (E&C)","acao":"Manter etiqueta bloqueado e sem due_date ate conclusao confirmada"}', datetime('now')),
('fechamento_sexta', 'geral', '{"regra":"No fechamento de sexta, mover sobras de estudos e projetos direto para segunda-feira, preservando o sabado para tarefas de casa"}', datetime('now'));

```

---

## 6. Ferramentas do LLM (Tools)

O modelo não reescreve arquivos inteiros; ele opera apenas por ferramentas granulares. Todo handler de escrita deve gravar o estado `antes` e `depois` na tabela `changes` com o `batch_id` da rodada atual.

* **Todoist:**
* `listar_tarefas(filtro?)`
* `listar_projetos()` (o handler de `criar_tarefa` aceita o **nome** do projeto e resolve o `project_id` internamente, com cache, para poupar iterações do loop)
* `criar_tarefa(conteudo, projeto, description?, due_date?, due_datetime?, deadline_date?, duration?, labels?, parent_id?, recorrencia?)`
* `atualizar_tarefa(id, campos)` (suporta mover subtarefa via `parent_id` usando `/tasks/{id}/move` e preserva recorrências ao reagendar)
* `concluir_tarefa(id)`
* `mover_para_backlog(ids?)`: remove data e `@semana` em lote (preserva tarefas recorrentes e `deadlines`)


* **Memória Viva (`rules`):**
* `listar_regras()`
* `add_rule(id, categoria, valor)`
* `update_rule(id, valor)`
* `remove_rule(id)`


* **Reversão:**
* `listar_lotes(n=5)`: lista os últimos lotes (`batch_id`, origem chat/briefing/fechamento, horário, resumo).
  * `desfazer_lote(batch_id?)`: reverte todos os registros não revertidos do lote informado (padrão: o último) em ordem inversa. Permite desfazer o briefing mesmo após conversas posteriores. **Trava de segurança:** não reverter `complete` de tarefas recorrentes via API para não corromper a próxima data de repetição; avisar o usuário para ajustar no app se necessário.



Política de alterações: aplicar diretamente, informar de forma resumida o que mudou e permitir desfazer. Pedir confirmação prévia apenas para mudanças estruturais grandes (ex.: remover uma área inteira ou alterar o limite de foco).

---

## 7. Fluxos e Agendamentos (Crons)

### `wrangler.toml` (Crons em UTC)

Como 21h em `America/Fortaleza` (UTC-3) já corresponde a 00h do dia seguinte em UTC, o cron noturno de segunda a sexta roda de terça a sábado em UTC:

```toml
[triggers]
crons = [
  "0 14 * * 1-5",  # Briefing 11h (seg-sex)
  "0 17 * * 1",    # Planejamento Semanal 14h (segunda)
  "0 0 * * 2-6"    # Fechamento 21h (seg-sex)
]

```

### Rotas de teste manual

`POST /api/trigger/briefing`, `POST /api/trigger/semanal` e `POST /api/trigger/fechamento` (protegidas por `APP_TOKEN`) executam os fluxos sob demanda para testar via `curl`. O handler `scheduled()` faz `switch (controller.cron)` e chama as mesmas funções.

### Comportamento dos Fluxos

1. **`POST /api/chat` (texto ou áudio):**
* Valida `APP_TOKEN`.
* Carrega todas as `rules`, últimas 10 a 15 mensagens de `messages` (ou apenas do dia atual), tarefas de hoje/atrasadas e próximos `deadlines` no Todoist.
* Executa o loop de *tool calling* (limite de 5 iterações), grava em `messages` e retorna a resposta.
* Se a entrada for áudio, o modelo deve começar a resposta com uma transcrição curta do que entendeu; o áudio nunca é salvo. Em `messages` grava-se essa transcrição como mensagem do usuário (nunca apenas "[áudio]").


2. **Briefing das 11h (`briefing.ts`):**
* Consulta regras, tarefas abertas e prazos próximos.
* Monta um plano realista respeitando o bloco 07h-11h, o limite de 2 a 3 tarefas `pesado` e ignorando itens `bloqueado`.
* Aplica ajustes necessários no Todoist (registrando em `changes` sob um único `batch_id`), salva o resumo em `messages` e dispara `ntfy` com link para a PWA.


3. **Fechamento das 21h (`fechamento.ts`):**
* Lista o que ficou pendente no dia, destacando itens com `postponed_count >= 3` para sugerir quebra em subtarefas ou reclassificação como `planejar`.
* Salva o resumo em `messages` e dispara `ntfy`. O reagendamento efetivo acontece na resposta do usuário pelo chat.



---

## 8. PWA (Fase 1)

* Tela única de chat com envio de texto e botão de gravar áudio (`MediaRecorder` gerando `.webm` Opus com `audioBitsPerSecond: 24000`, limite de 2 minutos por áudio). Isso mantém o arquivo pequeno e reduz o CPU time do Worker (plano free: ~10 ms) ao converter para base64.
* Parâmetro de URL `/?gravar=1` (atalho no Samsung): abre a PWA com um botão grande "Toque para falar". Navegadores móveis podem bloquear `getUserMedia()` sem gesto do usuário, então a gravação começa em 1 toque; testar cedo se o Chrome permite auto-início e, se permitir, usar como melhoria.
* Síntese de voz opcional via Web Speech API do navegador (`speechSynthesis`) apenas se o usuário ativar resposta falada.
* Opcional mínimo: card no topo mostrando apenas o Top 3 de hoje (leitura da API do Todoist + checkbox de conclusão).

---

## 9. Ordem Recomendada de Implementação (MVP)

1. **Núcleo:** configurar projeto Cloudflare Worker + D1 + migrations (`0001` e `0002`) + cliente `todoist.ts` (API v1 com paginação) + interface `ai/model.ts` (`gemini.ts`) + ferramentas + `POST /api/chat` via texto (validar via `curl`).
2. **Proatividade:** implementar `briefing.ts`, `fechamento.ts`, `notify.ts` (`ntfy`) e configurar os crons no `wrangler.toml`.
3. **Interface Mobile/Desktop:** construir `public/` (PWA com chat, `MediaRecorder` enviando áudio ao `/api/chat`, `manifest.json` e `sw.js`).
4. **Acabamento:** instalar PWA no Chrome (Pop!_OS) e no Samsung, configurar atalho no botão lateral/Modos e Rotinas e migrar a chave da Gemini API para o tier pago (para remover dados de treino).

---

## 10. Backlog Inicial (Referência para Carga no Todoist)

* **Rotina & Casa:** Calistenia (20 min, 4x/sem, `rapido`); Planejar rotina de Corrida 4x/sem (`pesado`, `planejar`); Arrumar Quarto aos sábados (`leve`); Lavar Banheiro aos sábados (`leve`); Lavar Roupas semanalmente (`rapido`).
* **Estudos:** Planejar Análise de Dados e Banco de Dados (`pesado`, `planejar`); Planejar revisão da faculdade (`pesado`, `planejar`); Planejar estudos de C# e Code Calisthenics (`pesado`, `planejar`); Estudar Arquitetura e SOLID com ReactJS (`pesado`); Colocar certificados e horas extras no SUAP (`rapido`, buscar em pastas e e-mail acadêmico).
* **Projetos Pessoais:**
* *Interfaces Narrativas:* Marcar reunião sobre o Blog (`rapido`); Finalizar tarefas anteriores sobre o Blog (`pesado`); Funcionalidades prometidas no TCC (`pesado`).
* *RPG / Dev:* Atualização do Sistema Espírito e Caos (`pesado`, `planejar`); Organizar tarefas restantes do Aetherium (`bloqueado`, sem data); Planejar Sessão GdR (`pesado`, `planejar`).
* *Lazer:* Assistir pendências: Gachiakuta, Fallout temp 2, Frieren (`leve`).