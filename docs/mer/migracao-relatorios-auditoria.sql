-- =============================================================
-- Migração para bancos criados com a versão ANTERIOR do script
-- (banco-nassauTickets.sql sem as colunas de relatório e sem auditoria).
--
-- Observação: o backend já aplica estas alterações sozinho ao iniciar
-- (services/persistenciaSenhas.js -> garantirEstrutura). Este arquivo serve
-- para aplicar manualmente no MySQL Workbench, se preferir.
-- Execute uma única vez. Se alguma coluna já existir, o MySQL avisa
-- "Duplicate column name" e basta seguir para o próximo comando.
-- =============================================================
USE nassauTickets;

ALTER TABLE senhas ADD COLUMN tentativas_chamada tinyint not null default 0;
ALTER TABLE senhas ADD COLUMN motivo_encerramento varchar(40) default null;
ALTER TABLE senhas ADD COLUMN duracao_prevista_min smallint default null;
ALTER TABLE senhas ADD INDEX idx_senhas_data_criacao (data_criacao);
ALTER TABLE senhas ADD INDEX idx_senhas_estado (estado);

CREATE TABLE IF NOT EXISTS auditoria_eventos (
	id_evt int not null auto_increment primary key,
    codigo_senha varchar(12) not null,
    estado_anterior varchar(20) default null,
    estado_novo varchar(20) not null,
    motivo varchar(40) default null,
    id_usu int default null,
    nome_usuario varchar(100) default null,
    guiche varchar(40) default null,
    data_evento datetime(3) not null,
    unique key uk_evento (codigo_senha, estado_novo, data_evento),
    key idx_evento_data (data_evento)
);

-- Senhas antigas que foram descartadas no fim do expediente (nunca chamadas)
UPDATE senhas
   SET motivo_encerramento = 'DESCARTADA_FIM_EXPEDIENTE'
 WHERE estado = 'NÃO_COMPARECEU' AND data_primeira_chamada IS NULL AND motivo_encerramento IS NULL;

-- Senhas antigas abandonadas após as chamadas
UPDATE senhas
   SET motivo_encerramento = 'DUAS_CHAMADAS_SEM_COMPARECIMENTO'
 WHERE estado = 'NÃO_COMPARECEU' AND data_primeira_chamada IS NOT NULL AND motivo_encerramento IS NULL;
