// =============================================================
// Persistência das senhas e da auditoria no MySQL (Pessoa 5)
//
// - Toda alteração de senha feita no backend é gravada na tabela "senhas"
//   (INSERT ... ON DUPLICATE KEY UPDATE pelo "codigo", que é único).
// - Cada mudança de estado vira uma linha em "auditoria_eventos"
//   (INSERT IGNORE: gravar de novo o mesmo evento não duplica nada).
// - Se o MySQL estiver fora do ar, as senhas ficam pendentes e são reenviadas
//   automaticamente quando o banco voltar. O backend continua funcionando com
//   o arquivo JSON de contingência.
// - As gravações de uma mesma senha acontecem em fila, na ordem em que
//   ocorreram, e sempre gravam o estado mais recente da senha.
// =============================================================
const { normalizarSenha, normalizarEstado } = require("../utils/relatorios");

// Colunas acrescentadas à tabela "senhas" original (veja docs/mer)
const COLUNAS_EXTRAS = [
  ["tentativas_chamada", "TINYINT NOT NULL DEFAULT 0"],
  ["motivo_encerramento", "VARCHAR(40) DEFAULT NULL"],
  ["duracao_prevista_min", "SMALLINT DEFAULT NULL"],
];

const SQL_TABELA_AUDITORIA = `
CREATE TABLE IF NOT EXISTS auditoria_eventos (
  id_evt INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  codigo_senha VARCHAR(12) NOT NULL,
  estado_anterior VARCHAR(20) DEFAULT NULL,
  estado_novo VARCHAR(20) NOT NULL,
  motivo VARCHAR(40) DEFAULT NULL,
  id_usu INT DEFAULT NULL,
  nome_usuario VARCHAR(100) DEFAULT NULL,
  guiche VARCHAR(40) DEFAULT NULL,
  data_evento DATETIME(3) NOT NULL,
  UNIQUE KEY uk_evento (codigo_senha, estado_novo, data_evento),
  KEY idx_evento_data (data_evento)
)`;

const ESPERA_APOS_FALHA_MS = 15000;
const INTERVALO_REPROCESSAMENTO_MS = 20000;
const CACHE_GUICHES_MS = 60000;

function paraData(valor) {
  if (!valor) return null;
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
}

function estadoParaBanco(estado) {
  // O ENUM do banco original usa acento: 'NÃO_COMPARECEU'
  return estado === "NAO_COMPARECEU" ? "NÃO_COMPARECEU" : estado;
}

function nomeGuiche(numero) {
  return numero === null || numero === undefined ? null : `Guichê ${String(numero).padStart(2, "0")}`;
}

function criarPersistencia(db, { log = console } = {}) {
  let estruturaOk = false;
  let colunasExtras = false;
  let tabelaAuditoria = false;
  let indisponivelAte = 0;
  let ultimoErro = null;
  const filas = new Map();
  const pendentes = new Map();
  let cacheGuiches = { validoAte: 0, porNumero: new Map() };

  function disponivel() {
    return Boolean(db) && Date.now() >= indisponivelAte;
  }

  function marcarFalha(erro) {
    const primeiraFalha = indisponivelAte === 0;
    indisponivelAte = Date.now() + ESPERA_APOS_FALHA_MS;
    ultimoErro = erro?.code || erro?.message || String(erro);
    if (primeiraFalha) {
      const dica = ["ER_BAD_DB_ERROR", "ER_NO_SUCH_TABLE"].includes(erro?.code)
        ? " Execute docs/mer/banco-nassauTickets.sql no MySQL."
        : "";
      log.warn(`[mysql] Banco indisponível (${ultimoErro}). Usando contingência em JSON.${dica}`);
    }
  }

  function marcarSucesso() {
    if (indisponivelAte !== 0) log.log("[mysql] Conexão com o banco restabelecida.");
    indisponivelAte = 0;
    ultimoErro = null;
  }

  async function garantirEstrutura() {
    if (!db) return false;
    try {
      const [colunas] = await db.query(
        "SELECT COLUMN_NAME AS nome FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'senhas'"
      );
      if (colunas.length === 0) {
        const erro = new Error("Tabela 'senhas' não encontrada");
        erro.code = "ER_NO_SUCH_TABLE";
        throw erro;
      }

      const existentes = new Set(colunas.map((c) => c.nome));
      for (const [nome, definicao] of COLUNAS_EXTRAS) {
        if (existentes.has(nome)) continue;
        try {
          await db.query(`ALTER TABLE senhas ADD COLUMN ${nome} ${definicao}`);
          existentes.add(nome);
        } catch (erro) {
          log.warn(`[mysql] Não foi possível criar a coluna senhas.${nome}: ${erro.message}`);
        }
      }
      colunasExtras = COLUNAS_EXTRAS.every(([nome]) => existentes.has(nome));

      try {
        await db.query(SQL_TABELA_AUDITORIA);
        tabelaAuditoria = true;
      } catch (erro) {
        log.warn(`[mysql] Não foi possível criar a tabela auditoria_eventos: ${erro.message}`);
      }

      estruturaOk = true;
      marcarSucesso();
      return true;
    } catch (erro) {
      marcarFalha(erro);
      return false;
    }
  }

  async function idDoGuiche(guiche) {
    const numero = Number(String(guiche || "").match(/\d+/)?.[0]);
    if (!numero) return null;
    if (Date.now() > cacheGuiches.validoAte) {
      const [linhas] = await db.query("SELECT id_gui, numero_guiche FROM guiches");
      cacheGuiches = {
        validoAte: Date.now() + CACHE_GUICHES_MS,
        porNumero: new Map(linhas.map((g) => [Number(g.numero_guiche), g.id_gui])),
      };
    }
    return cacheGuiches.porNumero.get(numero) ?? null;
  }

  async function gravarSenha(senha) {
    const n = normalizarSenha(senha);
    // Só grava id_usu de usuários que existem no MySQL (contas de contingência não existem lá)
    const idUsuario =
      senha.atendente && senha.atendente.origem === "mysql" && senha.atendente.id_usu
        ? Number(senha.atendente.id_usu)
        : null;

    const campos = {
      codigo: n.id,
      tipo: n.tipo,
      estado: estadoParaBanco(n.estado),
      data_criacao: paraData(n.dataCriacao) || new Date(),
      data_primeira_chamada: paraData(n.dataPrimeiraChamada),
      data_segunda_chamada: paraData(n.dataSegundaChamada),
      data_inicio_atendimento: paraData(n.dataInicioAtendimento),
      data_finalizacao: paraData(n.dataFinalizacao),
      id_usu: idUsuario,
      id_gui: await idDoGuiche(n.guiche),
    };
    if (colunasExtras) {
      campos.tentativas_chamada = n.tentativasChamada;
      campos.motivo_encerramento = n.motivoNaoComparecimento;
      campos.duracao_prevista_min = n.duracaoPrevistaMin;
    }

    const executar = async (valores) => {
      const nomes = Object.keys(valores);
      const sql =
        `INSERT INTO senhas (${nomes.join(", ")}) VALUES (${nomes.map(() => "?").join(", ")}) ` +
        `ON DUPLICATE KEY UPDATE ${nomes
          .filter((c) => c !== "codigo")
          .map((c) => `${c} = VALUES(${c})`)
          .join(", ")}`;
      await db.query(sql, nomes.map((c) => valores[c]));
    };

    try {
      await executar(campos);
    } catch (erro) {
      // Usuário/guichê removido do banco: grava a senha mesmo assim, sem o vínculo
      if (erro.code !== "ER_NO_REFERENCED_ROW_2") throw erro;
      await executar({ ...campos, id_usu: null, id_gui: null });
    }

    if (tabelaAuditoria && n.historicoEstados.length > 0) {
      const linhas = n.historicoEstados
        .filter((h) => h.horario)
        .map((h) => [
          n.id,
          h.estadoAnterior || null,
          h.estado,
          h.motivo || null,
          h.usuario?.id_usu ?? null,
          h.usuario?.nome ?? null,
          h.guiche || null,
          paraData(h.horario),
        ]);
      if (linhas.length > 0) {
        await db.query(
          "INSERT IGNORE INTO auditoria_eventos (codigo_senha, estado_anterior, estado_novo, motivo, id_usu, nome_usuario, guiche, data_evento) VALUES ?",
          [linhas]
        );
      }
    }
  }

  async function executarSincronizacao(senha) {
    if (!disponivel()) {
      pendentes.set(senha.id, senha);
      return false;
    }
    try {
      if (!estruturaOk && !(await garantirEstrutura())) {
        pendentes.set(senha.id, senha);
        return false;
      }
      await gravarSenha(senha);
      pendentes.delete(senha.id);
      marcarSucesso();
      return true;
    } catch (erro) {
      pendentes.set(senha.id, senha);
      marcarFalha(erro);
      return false;
    }
  }

  // Enfileira a gravação: as alterações de uma mesma senha nunca se atropelam
  function sincronizar(senha) {
    if (!db || !senha?.id) return Promise.resolve(false);
    const anterior = filas.get(senha.id) || Promise.resolve();
    const atual = anterior.then(() => executarSincronizacao(senha));
    filas.set(senha.id, atual);
    atual.finally(() => {
      if (filas.get(senha.id) === atual) filas.delete(senha.id);
    });
    return atual;
  }

  function sincronizarTodas(senhas) {
    return Promise.all((senhas || []).map((s) => sincronizar(s)));
  }

  function reprocessarPendentes() {
    if (pendentes.size === 0 || !disponivel()) return Promise.resolve([]);
    return sincronizarTodas([...pendentes.values()]);
  }

  function linhaParaSenha(linha, eventos = []) {
    return {
      id: linha.codigo,
      numero: String(linha.codigo).split("-")[1] || linha.codigo,
      tipo: linha.tipo,
      estado: normalizarEstado(linha.estado),
      guiche: nomeGuiche(linha.numero_guiche),
      atendente: linha.id_usu
        ? { id_usu: linha.id_usu, nome: linha.nome_usuario || linha.login_usuario || `Usuário ${linha.id_usu}` }
        : null,
      dataCriacao: linha.data_criacao,
      dataPrimeiraChamada: linha.data_primeira_chamada,
      dataSegundaChamada: linha.data_segunda_chamada,
      dataInicioAtendimento: linha.data_inicio_atendimento,
      dataFinalizacao: linha.data_finalizacao,
      tentativasChamada: linha.tentativas_chamada ?? undefined,
      motivoNaoComparecimento: linha.motivo_encerramento || null,
      duracaoPrevistaMin: linha.duracao_prevista_min ?? null,
      historicoEstados: eventos.map((e) => ({
        estado: e.estado_novo,
        estadoAnterior: e.estado_anterior,
        horario: e.data_evento,
        motivo: e.motivo,
        guiche: e.guiche,
        usuario: e.nome_usuario ? { id_usu: e.id_usu, nome: e.nome_usuario } : null,
      })),
      origem: "mysql",
    };
  }

  // Lê as senhas emitidas no intervalo [inicio, fim). Devolve null se o banco estiver fora.
  async function listarSenhas({ inicio, fim, comEventos = false }) {
    if (!db || !disponivel()) return null;
    try {
      if (!estruturaOk && !(await garantirEstrutura())) return null;
      const [linhas] = await db.query(
        `SELECT s.*, u.nome AS nome_usuario, u.login AS login_usuario, g.numero_guiche
           FROM senhas s
           LEFT JOIN usuarios u ON u.id_usu = s.id_usu
           LEFT JOIN guiches g ON g.id_gui = s.id_gui
          WHERE s.data_criacao >= ? AND s.data_criacao < ?
          ORDER BY s.data_criacao DESC`,
        [inicio, fim]
      );

      const eventosPorSenha = new Map();
      if (comEventos && tabelaAuditoria && linhas.length > 0) {
        const codigos = linhas.map((l) => l.codigo);
        for (let i = 0; i < codigos.length; i += 500) {
          const [eventos] = await db.query(
            "SELECT * FROM auditoria_eventos WHERE codigo_senha IN (?) ORDER BY data_evento, id_evt",
            [codigos.slice(i, i + 500)]
          );
          for (const evento of eventos) {
            if (!eventosPorSenha.has(evento.codigo_senha)) eventosPorSenha.set(evento.codigo_senha, []);
            eventosPorSenha.get(evento.codigo_senha).push(evento);
          }
        }
      }

      marcarSucesso();
      return linhas.map((l) => linhaParaSenha(l, eventosPorSenha.get(l.codigo)));
    } catch (erro) {
      marcarFalha(erro);
      return null;
    }
  }

  function iniciarReprocessamentoAutomatico() {
    const timer = setInterval(() => void reprocessarPendentes(), INTERVALO_REPROCESSAMENTO_MS);
    timer.unref?.();
    return timer;
  }

  function aguardarGravacoes() {
    return Promise.all([...filas.values()]);
  }

  function status() {
    return {
      configurado: Boolean(db),
      conectado: Boolean(db) && indisponivelAte === 0 && estruturaOk,
      estruturaOk,
      colunasExtras,
      tabelaAuditoria,
      pendentes: pendentes.size,
      ultimoErro,
    };
  }

  return {
    garantirEstrutura,
    sincronizar,
    sincronizarTodas,
    reprocessarPendentes,
    listarSenhas,
    iniciarReprocessamentoAutomatico,
    aguardarGravacoes,
    status,
  };
}

module.exports = { criarPersistencia, COLUNAS_EXTRAS, SQL_TABELA_AUDITORIA, estadoParaBanco };
