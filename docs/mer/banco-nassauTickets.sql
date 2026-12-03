CREATE DATABASE IF NOT EXISTS nassauTickets
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;
USE nassauTickets;

CREATE TABLE usuarios (
	id_usu int not null auto_increment primary key,
    nome varchar(100) not null,
    login varchar(30) unique not null,
    senha_hash varchar(255) not null,
    tipo enum('ATENDENTE', 'GESTOR') DEFAULT 'ATENDENTE'
);

CREATE TABLE guiches (
	id_gui int not null auto_increment primary key,
    numero_guiche int not null,
    estado_gui enum('ABERTO', 'FECHADO') DEFAULT 'FECHADO'
);

-- Datas gravadas em UTC pelo backend (config/database.js usa timezone "Z").
CREATE TABLE senhas (
	id_sen int not null auto_increment primary key,
    codigo varchar(12) not null unique,
    tipo enum('SP', 'SG', 'SE'),
    estado enum('EMITIDA', 'AGUARDANDO', 'CHAMADA', 'CHAMADA_NOVAMENTE', 'EM_ATENDIMENTO', 'ATENDIDA', 'NÃO_COMPARECEU') DEFAULT 'EMITIDA',
    data_criacao datetime not null DEFAULT current_timestamp,
    data_primeira_chamada datetime default null,
    data_segunda_chamada datetime default null,
    data_inicio_atendimento datetime default null,
    data_finalizacao datetime default null,
    id_usu int,
    id_gui int,
    -- Relatórios e auditoria
    tentativas_chamada tinyint not null default 0,
    motivo_encerramento varchar(40) default null, -- DUAS_CHAMADAS_SEM_COMPARECIMENTO | DESCARTADA_FIM_EXPEDIENTE
    duracao_prevista_min smallint default null,    -- duração sorteada (SP 15±5, SG 5±3, SE 1 ou 5)
    index idx_senhas_data_criacao (data_criacao),
    index idx_senhas_estado (estado)
);


alter table senhas
add constraint fk_senhas_usuarios
foreign key (id_usu)
references usuarios(id_usu);

alter table senhas
add constraint fk_senhas_guiches
foreign key (id_gui)
references guiches(id_gui);

-- Trilha de auditoria: uma linha para cada mudança de estado de uma senha
-- (quem fez, em qual guichê, quando, de qual estado para qual estado).
-- Sem chave estrangeira de propósito: o registro de auditoria deve ser preservado
-- mesmo que o usuário ou o guichê seja removido depois.
CREATE TABLE auditoria_eventos (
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
