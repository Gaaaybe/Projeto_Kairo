INSERT INTO rules (id, categoria, valor, atualizado_em) VALUES
('horario_trabalho', 'horario', '{"dias":[1,2,3,4,5],"inicio":"07:00","fim":"11:00","regra":"Nunca agendar tarefas pessoais, estudos, treinos ou casa neste bloco"}', datetime('now')),
('limite_foco', 'limite', '{"max_tarefas_pesadas_dia":3,"ideal_dia":2,"etiqueta":"pesado"}', datetime('now')),
('habito_calistenia', 'habito', '{"frequencia_semanal":4,"duracao_min":20,"status":"planejado","dias_padrao":["mon","tue","thu","fri"]}', datetime('now')),
('habito_corrida', 'habito', '{"frequencia_semanal":4,"status":"pendente_planejamento","regra":"Agendar sessao de planejamento antes de criar recorrencia fixa"}', datetime('now')),
('rotina_casa', 'habito', '{"sabado":["Arrumar Quarto (guarda-roupa e limpeza)","Lavar Banheiro"],"semanal":["Lavar Roupas"]}', datetime('now')),
('bloqueio_aetherium', 'bloqueio', '{"projeto_bloqueado":"Aetherium","depende_de":"Atualizacao do Sistema Espirito e Caos (E&C)","acao":"Manter etiqueta bloqueado e sem due_date ate conclusao confirmada"}', datetime('now')),
('fechamento_sexta', 'geral', '{"regra":"No fechamento de sexta, mover sobras de estudos e projetos direto para segunda-feira, preservando o sabado para tarefas de casa"}', datetime('now'));

