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

