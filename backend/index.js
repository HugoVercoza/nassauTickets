const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, ".env") });

let bcrypt = null;
try { bcrypt = require("bcryptjs"); } catch { bcrypt = null; }

let db = null;
try { db = require("./config/database"); } catch { db = null; }

let adminRoutes = null;
try { adminRoutes = require("./routes/adminRoutes"); } catch { adminRoutes = null; }

// Relatórios, auditoria e persistência no MySQL (Pessoa 5)
const { gerarToken, identificarUsuario, resumoUsuario } = require("./utils/auth");
const { sortearDuracaoPrevista } = require("./utils/duracaoAtendimento");
const { criarPersistencia } = require("./services/persistenciaSenhas");
const { criarRelatoriosRoutes } = require("./routes/relatoriosRoutes");
const persistencia = db ? criarPersistencia(db) : null;

let dentroDoExpedienteServidor = () => true;
let expedienteEncerradoServidor = () => false;
try {
  ({ dentroDoExpedienteServidor, expedienteEncerradoServidor } = require("./utils/expediente"));
} catch {
  // Ativado automaticamente quando utils/expediente.js estiver presente
}

const app = express();
app.use(cors());
app.use(express.json());
// Identifica o usuário logado (token no cabeçalho Authorization) sem bloquear a rota.
// Assim cada chamada/atendimento fica registrado com o atendente responsável.
app.use(identificarUsuario);

// Persistência em arquivo JSON para contingência e demonstração
// DADOS_RUNTIME_PATH permite usar outro arquivo (ex.: nos testes automatizados)
const arquivoDados = process.env.DADOS_RUNTIME_PATH || path.join(__dirname, "dados-runtime.json");
let gravados = { senhas: [], eventos: [], proximoEvento: 0 };

try {
  gravados = JSON.parse(fs.readFileSync(arquivoDados, "utf8"));
} catch {
  /* primeira execução */
}

const senhas = Array.isArray(gravados.senhas) ? gravados.senhas : [];
const eventos = Array.isArray(gravados.eventos) ? gravados.eventos : [];

// Senhas alteradas desde a última gravação: são enviadas ao MySQL no persistir()
const senhasAlteradas = new Set();

function persistir() {
  fs.writeFileSync(arquivoDados, JSON.stringify({ senhas, eventos, proximoEvento }, null, 2));
  if (persistencia) {
    for (const senha of senhasAlteradas) void persistencia.sincronizar(senha);
  }
  senhasAlteradas.clear();
}

const clientes = new Set();
let proximoEvento = Number(gravados.proximoEvento || 0);

function transmitir(tipo, senha) {
  const evento = { id: ++proximoEvento, tipo, senha, horario: new Date().toISOString() };
  eventos.push(evento);
  if (eventos.length > 300) eventos.shift();
  persistir();
  const pacote = `id: ${evento.id}\nevent: chamada\ndata: ${JSON.stringify(evento)}\n\n`;
  for (const resposta of clientes) resposta.write(pacote);
}

function hojeCodigo() {
  const agora = new Date();
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Recife",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(agora)
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, p.value])
  );
  return partes.year.slice(-2) + partes.month + partes.day;
}

// ---------------------------------------------------------------------------
// Ciclo de vida das senhas (RN04, RN06, RN10)
// EMITIDA → AGUARDANDO → CHAMADA → CHAMADA_NOVAMENTE → EM_ATENDIMENTO → ATENDIDA
// NAO_COMPARECEU: somente após duas chamadas sem comparecimento, ou descarte da fila
// ao fim do expediente. ATENDIDA e NAO_COMPARECEU são estados finais.
// ---------------------------------------------------------------------------
const MAX_CHAMADAS = 2;

const TRANSICOES = {
  EMITIDA: ["AGUARDANDO"],
  AGUARDANDO: ["CHAMADA", "NAO_COMPARECEU"],
  CHAMADA: ["CHAMADA_NOVAMENTE", "EM_ATENDIMENTO"],
  CHAMADA_NOVAMENTE: ["EM_ATENDIMENTO", "NAO_COMPARECEU"],
  EM_ATENDIMENTO: ["ATENDIDA"],
  ATENDIDA: [],
  NAO_COMPARECEU: [],
};

const MENSAGENS_TRANSICAO = {
  CHAMADA_NOVAMENTE: "A senha só pode ser chamada novamente uma vez, logo após a primeira chamada.",
  NAO_COMPARECEU: "O não comparecimento só pode ser registrado após a segunda chamada.",
  EM_ATENDIMENTO: "O atendimento só pode ser iniciado para uma senha chamada.",
  ATENDIDA: "Só é possível finalizar uma senha que está em atendimento.",
};

// Cada mudança de estado vira um evento de auditoria: estado anterior e novo,
// horário, guichê e usuário que executou a ação (RF20 / RNF06 / UC10).
function registrarEstado(senha, estado, horario = new Date().toISOString(), extra = {}) {
  const { ator, ...detalhes } = extra;
  if (!Array.isArray(senha.historicoEstados)) senha.historicoEstados = [];
  const estadoAnterior = senha.historicoEstados.length > 0 ? senha.estado : null;
  senha.estado = estado;
  senha.historicoEstados.push({
    estado,
    horario,
    estadoAnterior,
    guiche: senha.guiche || null,
    usuario: resumoUsuario(ator),
    ...detalhes,
  });
  senhasAlteradas.add(senha);
}

// Aplica uma transição validando a máquina de estados.
// Retorna null em caso de sucesso ou { status, mensagem } em caso de erro.
function transicionar(senha, destino, extra = {}) {
  if (["ATENDIDA", "NAO_COMPARECEU"].includes(senha.estado)) {
    return {
      status: 409,
      mensagem:
        senha.estado === "NAO_COMPARECEU"
          ? "Esta senha foi registrada como não comparecida e não pode mais ser atendida."
          : "Esta senha já foi atendida.",
    };
  }

  if (!(TRANSICOES[senha.estado] || []).includes(destino)) {
    return {
      status: 409,
      mensagem: MENSAGENS_TRANSICAO[destino] || "Transição de estado não permitida. Atualize o terminal.",
    };
  }

  if (destino === "CHAMADA_NOVAMENTE" && Number(senha.tentativasChamada || 0) >= MAX_CHAMADAS) {
    return { status: 409, mensagem: MENSAGENS_TRANSICAO.CHAMADA_NOVAMENTE };
  }

  if (
    destino === "NAO_COMPARECEU" &&
    senha.estado === "CHAMADA_NOVAMENTE" &&
    Number(senha.tentativasChamada || 0) < MAX_CHAMADAS
  ) {
    return { status: 409, mensagem: MENSAGENS_TRANSICAO.NAO_COMPARECEU };
  }

  const agora = new Date().toISOString();

  if (destino === "CHAMADA_NOVAMENTE") {
    senha.tentativasChamada = Number(senha.tentativasChamada || 1) + 1;
    // dataChamada = chamada mais recente (painel/áudio); a 1ª chamada NÃO é sobrescrita
    senha.dataChamada = agora;
    senha.dataSegundaChamada = agora;
  }
  if (destino === "EM_ATENDIMENTO") {
    senha.dataInicioAtendimento = agora;
    // Duração prevista sorteada conforme as variações do documento (SP 15±5, SG 5±3, SE 1 ou 5)
    if (senha.duracaoPrevistaMin === undefined || senha.duracaoPrevistaMin === null) {
      senha.duracaoPrevistaMin = sortearDuracaoPrevista(senha.tipo);
    }
    if (!senha.atendente && extra.ator) senha.atendente = resumoUsuario(extra.ator);
  }
  if (destino === "ATENDIDA") {
    senha.dataFinalizacao = agora;
  }
  if (destino === "NAO_COMPARECEU") {
    senha.dataFinalizacao = agora;
    senha.motivoNaoComparecimento = extra.motivo || "DUAS_CHAMADAS_SEM_COMPARECIMENTO";
  }

  registrarEstado(senha, destino, agora, {
    ator: extra.ator,
    ...(extra.motivo ? { motivo: extra.motivo } : {}),
  });
  return null;
}

// RN06: senhas que ficaram na fila de um dia anterior, ou após o encerramento
// do expediente, são descartadas e nunca mais podem ser chamadas.
function descartarSenhasVencidas() {
  const hoje = hojeCodigo();
  const encerrado = expedienteEncerradoServidor();
  let descartadas = 0;

  for (const senha of senhas) {
    if (!["EMITIDA", "AGUARDANDO"].includes(senha.estado)) continue;
    const deOutroDia = !String(senha.id).startsWith(`${hoje}-`);
    if (deOutroDia || encerrado) {
      transicionar(senha, "NAO_COMPARECEU", { motivo: "DESCARTADA_FIM_EXPEDIENTE" });
      descartadas++;
    }
  }

  if (descartadas > 0) persistir();
  return descartadas;
}

const PESO_PRIORIDADE = { SP: 1, SE: 2, SG: 3 };
const ESTADOS_ATIVOS = ["CHAMADA", "CHAMADA_NOVAMENTE", "EM_ATENDIMENTO"];

function selecionarProximaSenha() {
  return (
    senhas
      .filter((s) => s.estado === "AGUARDANDO")
      .sort((a, b) => {
        const diffPeso = (PESO_PRIORIDADE[a.tipo] || 9) - (PESO_PRIORIDADE[b.tipo] || 9);
        return diffPeso !== 0 ? diffPeso : a.dataCriacao.localeCompare(b.dataCriacao);
      })[0] || null
  );
}

app.get("/", (_req, res) => res.json({ mensagem: "Backend NassauTickets funcionando!" }));

// Login unificado: aceita /login e /api/login, com { login } ou { email }
app.post(["/login", "/api/login"], async (req, res) => {
  const identificador = String(req.body?.login || req.body?.email || "").trim();
  const senha = String(req.body?.senha || "");

  if (!identificador || !senha) {
    return res.status(400).json({
      erro: "Login/email e senha são obrigatórios.",
      mensagem: "Login/email e senha são obrigatórios.",
      message: "Login/email e senha são obrigatórios.",
    });
  }

  // 1. Tenta autenticar no MySQL primeiro
  if (db) {
    try {
      const [rows] = await db.query(
        "SELECT id_usu, nome, login, senha_hash, tipo FROM usuarios WHERE login = ? LIMIT 1",
        [identificador]
      );

      if (rows.length > 0) {
        const usuario = rows[0];
        const hashConfere = bcrypt
          ? await bcrypt.compare(senha, usuario.senha_hash).catch(() => false)
          : false;
        const senhaValida = hashConfere || senha === usuario.senha_hash;

        if (!senhaValida) {
          return res.status(401).json({
            erro: "Login ou senha inválidos.",
            mensagem: "Email ou senha inválidos.",
            message: "Email ou senha inválidos.",
          });
        }

        const dadosUsuario = {
          id_usu: usuario.id_usu,
          nome: usuario.nome,
          login: usuario.login,
          email: usuario.login,
          tipo: usuario.tipo,
          perfil: String(usuario.tipo || "ATENDENTE").toLowerCase(),
        };
        // Token assinado: o backend consegue identificar o usuário e o perfil em cada requisição
        const token = gerarToken({ ...dadosUsuario, origem: "mysql" });

        return res.json({
          ...dadosUsuario,
          token,
          usuario: dadosUsuario,
        });
      }
    } catch {
      // Se o MySQL estiver offline na máquina de teste, segue para contingência abaixo
    }
  }

  // 2. Contingência local para demonstração sem MySQL
  const contasContingencia = {
    "atendente@nassau.test": {
      id_usu: 2,
      nome: "Atendente AV2",
      login: "atendente@nassau.test",
      email: "atendente@nassau.test",
      tipo: "ATENDENTE",
      perfil: "atendente",
      senha: process.env.DEMO_PASSWORD || "NassauAV2!",
    },
    admin: {
      id_usu: 1,
      nome: "Gestor Padrão",
      login: "admin",
      email: "admin@nassau.test",
      tipo: "GESTOR",
      perfil: "gestor",
      senha: process.env.ADMIN_PASSWORD || "123456",
    },
    atendente: {
      id_usu: 3,
      nome: "Atendente Padrão",
      login: "atendente",
      email: "atendente@nassau.test",
      tipo: "ATENDENTE",
      perfil: "atendente",
      senha: process.env.ATENDENTE_PASSWORD || "123456",
    },
  };

  const conta = contasContingencia[identificador];
  if (conta && senha === conta.senha) {
    const { senha: _ignorar, ...dadosUsuario } = conta;
    const token = gerarToken({ ...dadosUsuario, origem: "contingencia" });
    return res.json({
      ...dadosUsuario,
      token,
      usuario: dadosUsuario,
    });
  }

  return res.status(401).json({
    erro: "Email ou senha inválidos.",
    mensagem: "Email ou senha inválidos.",
    message: "Email ou senha inválidos.",
  });
});

// Retorna array direto (compatível com atendimentoService.js e api.js)
app.get("/api/senhas", (_req, res) => res.json(senhas));

app.get("/api/chamadas", (req, res) => {
  const desde = Number(req.query.desde || 0);
  res.set("Cache-Control", "no-store");
  res.json({ eventos: eventos.filter((e) => e.id > desde).slice(-300) });
});

app.get("/api/chamadas/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  res.write(": conectado\n\n");
  const desde = Number(req.query.desde || req.get("Last-Event-ID") || 0);
  for (const evento of eventos.filter((e) => e.id > desde)) {
    res.write(`id: ${evento.id}\nevent: chamada\ndata: ${JSON.stringify(evento)}\n\n`);
  }
  clientes.add(res);
  const keepalive = setInterval(() => res.write(": ping\n\n"), 20000);
  req.on("close", () => {
    clearInterval(keepalive);
    clientes.delete(res);
  });
});

app.post("/api/senhas", (req, res) => {
  if (!dentroDoExpedienteServidor()) {
    return res.status(403).json({
      erro: "Fora do horário de expediente (07h às 17h).",
      mensagem: "Fora do horário de expediente (07h às 17h).",
    });
  }

  const { tipo } = req.body || {};
  if (!["SP", "SG", "SE"].includes(tipo)) {
    return res.status(400).json({ erro: "Tipo inválido", mensagem: "Tipo de senha inválido." });
  }

  const dia = hojeCodigo();
  const prefixoDia = `${dia}-${tipo}`;
  const sequencia = senhas.filter((s) => String(s.id).startsWith(prefixoDia)).length + 1;
  if (sequencia > 999) {
    return res.status(409).json({
      erro: "Limite diário atingido",
      mensagem: "Limite diário deste tipo de senha atingido.",
    });
  }

  const numero = `${tipo}${String(sequencia).padStart(3, "0")}`;
  const id = `${dia}-${numero}`;
  const dataCriacao = new Date().toISOString();
  const senha = {
    id,
    numero,
    tipo,
    estado: "EMITIDA",
    guiche: null,
    dataCriacao,
    dataChamada: null,
    dataInicioAtendimento: null,
    dataFinalizacao: null,
    tentativasChamada: 0,
    historicoEstados: [],
  };

  // RN10: a senha nasce EMITIDA e entra na fila (AGUARDANDO) logo após ser registrada
  registrarEstado(senha, "EMITIDA", dataCriacao);
  transicionar(senha, "AGUARDANDO");

  senhas.push(senha);
  persistir();
  return res.status(201).json({ ...senha, senha });
});

// Chamar próxima senha (compatível com /api/guiche/proxima e /api/atendimento/proxima)
app.post(["/api/guiche/proxima", "/api/atendimento/proxima"], (req, res) => {
  const guiche = String(req.body?.guiche || "Guichê 01").slice(0, 40);
  const atual = senhas.find((s) => s.guiche === guiche && ESTADOS_ATIVOS.includes(s.estado));

  if (atual) {
    if (req.path === "/api/atendimento/proxima") {
      return res.json({ ...atual, senha: atual });
    }
    return res.status(409).json({
      erro: "Finalize a senha atual antes de chamar outra.",
      mensagem: "Finalize a senha atual antes de chamar outra.",
    });
  }

  // Senhas vencidas (outro dia / após o expediente) não podem ser chamadas
  descartarSenhasVencidas();

  const proxima = selecionarProximaSenha();
  if (!proxima) {
    const status = req.path === "/api/atendimento/proxima" ? 409 : 404;
    return res.status(status).json({
      erro: "Não há senhas aguardando atendimento.",
      mensagem: "Não há senhas aguardando atendimento.",
    });
  }

  const dataChamada = new Date().toISOString();
  Object.assign(proxima, {
    guiche,
    dataChamada,
    dataPrimeiraChamada: dataChamada,
    tentativasChamada: 1,
    // Atendente responsável pelo atendimento (identificado pelo token)
    atendente: resumoUsuario(req.usuario),
  });
  registrarEstado(proxima, "CHAMADA", dataChamada, { guiche, ator: req.usuario });

  transmitir("CHAMADA", { ...proxima });
  return res.json({ ...proxima, senha: proxima });
});

function responderErro(res, erro) {
  return res.status(erro.status).json({ erro: erro.mensagem, mensagem: erro.mensagem });
}

// Segunda (e última) chamada da senha
app.post("/api/guiche/:id/novamente", (req, res) => {
  const senha = senhas.find((s) => s.id === req.params.id);
  if (!senha) return res.status(404).json({ erro: "Senha não encontrada", mensagem: "Senha não encontrada." });

  const erro = transicionar(senha, "CHAMADA_NOVAMENTE", { ator: req.usuario });
  if (erro) return responderErro(res, erro);

  transmitir("CHAMADA_NOVAMENTE", { ...senha });
  return res.json({ ...senha, senha });
});

// Atualizar estado via /api/senhas/:id (usado pelo atendimentoService.js da main)
app.patch("/api/senhas/:id", (req, res, next) => {
  // Deixa a rota administrativa PATCH /api/senhas/encerrar-expediente seguir para o adminRoutes
  if (req.params.id === "encerrar-expediente") return next();

  const senha = senhas.find((s) => s.id === req.params.id);
  if (!senha) return res.status(404).json({ erro: "Senha não encontrada.", mensagem: "Senha não encontrada." });

  const { acao, guiche } = req.body || {};
  if (senha.guiche && senha.guiche !== guiche) {
    return res.status(409).json({
      erro: "Esta senha pertence a outro guichê.",
      mensagem: "Esta senha pertence a outro guichê.",
    });
  }

  const mapaAcao = {
    repetir: "CHAMADA_NOVAMENTE",
    iniciar: "EM_ATENDIMENTO",
    finalizar: "ATENDIDA",
    ausente: "NAO_COMPARECEU",
  };
  const destino = mapaAcao[acao];
  if (!destino) return res.status(400).json({ erro: "Ação inválida.", mensagem: "Ação inválida." });

  // Repetição da mesma requisição (ex.: retry após falha de rede) não altera nada
  if (senha.estado === destino) return res.json({ ...senha, senha });

  const erro = transicionar(senha, destino, { ator: req.usuario });
  if (erro) return responderErro(res, erro);

  if (destino === "CHAMADA_NOVAMENTE") {
    transmitir("CHAMADA_NOVAMENTE", { ...senha });
  } else {
    persistir();
  }

  return res.json({ ...senha, senha });
});

// Atualizar estado via /api/guiche/:id/estado (compatibilidade com api.js)
app.patch("/api/guiche/:id/estado", (req, res) => {
  const senha = senhas.find((s) => s.id === req.params.id);
  if (!senha) return res.status(404).json({ erro: "Senha não encontrada", mensagem: "Senha não encontrada." });

  const estado = req.body?.estado;
  if (!["EM_ATENDIMENTO", "ATENDIDA", "NAO_COMPARECEU"].includes(estado)) {
    return res.status(400).json({ erro: "Estado inválido", mensagem: "Estado inválido." });
  }
  if (senha.estado === estado) return res.json({ ...senha, senha });

  const erro = transicionar(senha, estado, { ator: req.usuario });
  if (erro) return responderErro(res, erro);

  persistir();
  return res.json({ ...senha, senha });
});

// Relatórios diário/mensal, relatório detalhado e auditoria (somente GESTOR)
app.use(
  "/api/relatorios",
  criarRelatoriosRoutes({ obterSenhasRuntime: () => senhas, persistencia })
);

if (adminRoutes) {
  app.use(
    "/api",
    (req, _res, next) => {
      req.runtimeSenhas = { senhas, persistir, transicionar };
      next();
    },
    adminRoutes
  );
}

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT}`);

  // Garante as tabelas/colunas de auditoria e envia ao MySQL as senhas do JSON
  // que ainda não estavam no banco (ex.: emitidas enquanto o banco estava fora).
  if (persistencia) {
    persistencia
      .garantirEstrutura()
      .then((ok) => {
        if (!ok) return;
        console.log("[mysql] Banco conectado: relatórios e auditoria gravados no MySQL.");
        return persistencia.sincronizarTodas(senhas);
      })
      .catch(() => {});
    persistencia.iniciarReprocessamentoAutomatico();
  }
});