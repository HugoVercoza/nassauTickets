// Testes da Pessoa 5 — Relatórios e Auditoria
// Rodar: npm test   (ou: node --test relatorios.test.js)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { pathToFileURL } = require("node:url");

const rel = require("./utils/relatorios");
const { sortearDuracaoPrevista } = require("./utils/duracaoAtendimento");
const { gerarToken, verificarToken } = require("./utils/auth");
const { criarPersistencia } = require("./services/persistenciaSenhas");
const { criarRelatoriosController } = require("./controllers/relatoriosController");

// ---------------------------------------------------------------- dados
// Dia 2026-12-03 em Recife (UTC-3). 10:00Z = 07:00 local.
const T = (hhmmss) => `2026-12-03T${hhmmss}.000Z`;
const ATENDENTE = { id_usu: 7, nome: "Ana", login: "ana", origem: "mysql" };

const DADOS = [
  // SP atendida: espera 10 min (10:00 -> 10:10), atendimento 12 min (10:11 -> 10:23)
  {
    id: "261203-SP001", numero: "SP001", tipo: "SP", estado: "ATENDIDA", guiche: "Guichê 01", atendente: ATENDENTE,
    dataCriacao: T("10:00:00"), dataPrimeiraChamada: T("10:10:00"), dataChamada: T("10:10:00"),
    dataInicioAtendimento: T("10:11:00"), dataFinalizacao: T("10:23:00"), tentativasChamada: 1, duracaoPrevistaMin: 14,
  },
  // SE atendida na 2ª chamada: espera 4 min, atendimento 2 min
  {
    id: "261203-SE001", numero: "SE001", tipo: "SE", estado: "ATENDIDA", guiche: "Guichê 02", atendente: ATENDENTE,
    dataCriacao: T("10:01:00"), dataPrimeiraChamada: T("10:05:00"), dataSegundaChamada: T("10:07:00"),
    dataChamada: T("10:07:00"), dataInicioAtendimento: T("10:08:00"), dataFinalizacao: T("10:10:00"),
    tentativasChamada: 2, duracaoPrevistaMin: 1,
  },
  // SG abandonada após 2 chamadas: espera 6 min
  {
    id: "261203-SG001", numero: "SG001", tipo: "SG", estado: "NAO_COMPARECEU", guiche: "Guichê 01", atendente: ATENDENTE,
    dataCriacao: T("10:02:00"), dataPrimeiraChamada: T("10:08:00"), dataSegundaChamada: T("10:09:00"),
    dataFinalizacao: T("10:10:00"), tentativasChamada: 2, motivoNaoComparecimento: "DUAS_CHAMADAS_SEM_COMPARECIMENTO",
  },
  // SG descartada no fim do expediente (nunca chamada)
  {
    id: "261203-SG002", numero: "SG002", tipo: "SG", estado: "NAO_COMPARECEU", dataCriacao: T("19:30:00"),
    dataFinalizacao: T("20:00:00"), tentativasChamada: 0, motivoNaoComparecimento: "DESCARTADA_FIM_EXPEDIENTE",
  },
  // SP aguardando
  { id: "261203-SP002", numero: "SP002", tipo: "SP", estado: "AGUARDANDO", dataCriacao: T("11:00:00"), tentativasChamada: 0 },
  // Registro ANTIGO (formato anterior): só dataChamada e historicoEstados, sem dataPrimeiraChamada
  {
    id: "261203-SG003", numero: "SG003", tipo: "SG", estado: "ATENDIDA", guiche: "Guichê 03",
    dataCriacao: T("12:00:00"), dataChamada: T("12:09:00"), dataInicioAtendimento: T("12:10:00"),
    dataFinalizacao: T("12:15:00"), tentativasChamada: 2,
    historicoEstados: [
      { estado: "EMITIDA", horario: T("12:00:00") },
      { estado: "AGUARDANDO", horario: T("12:00:00") },
      { estado: "CHAMADA", horario: T("12:03:00"), usuario: { id_usu: null, nome: "Bia" } },
      { estado: "CHAMADA_NOVAMENTE", horario: T("12:09:00") },
      { estado: "EM_ATENDIMENTO", horario: T("12:10:00") },
      { estado: "ATENDIDA", horario: T("12:15:00") },
    ],
  },
  // Senha de 02:30Z do dia 04 = 23:30 do dia 03 em Recife -> pertence ao dia 03
  { id: "261203-SE002", numero: "SE002", tipo: "SE", estado: "AGUARDANDO", dataCriacao: "2026-12-04T02:30:00.000Z" },
  // Outro dia: não entra no relatório diário
  { id: "261202-SP001", numero: "SP001", tipo: "SP", estado: "ATENDIDA", dataCriacao: "2026-12-02T12:00:00.000Z" },
];

// --------------------------------------------------------------- testes
test("duração prevista segue as variações do documento", () => {
  assert.equal(sortearDuracaoPrevista("SP", () => 0), 10);
  assert.equal(sortearDuracaoPrevista("SP", () => 0.9999), 20);
  assert.equal(sortearDuracaoPrevista("SG", () => 0), 2);
  assert.equal(sortearDuracaoPrevista("SG", () => 0.9999), 8);
  assert.equal(sortearDuracaoPrevista("SE", () => 0.01), 5);
  assert.equal(sortearDuracaoPrevista("SE", () => 0.5), 1);

  const amostra = (tipo) => Array.from({ length: 20000 }, () => sortearDuracaoPrevista(tipo));
  const sp = amostra("SP");
  const sg = amostra("SG");
  const se = amostra("SE");
  assert.ok(sp.every((v) => v >= 10 && v <= 20));
  assert.ok(sg.every((v) => v >= 2 && v <= 8));
  assert.ok(se.every((v) => v === 1 || v === 5));
  const mediaDe = (l) => l.reduce((a, b) => a + b, 0) / l.length;
  assert.ok(Math.abs(mediaDe(sp) - 15) < 0.3, "média SP ≈ 15");
  assert.ok(Math.abs(mediaDe(sg) - 5) < 0.2, "média SG ≈ 5");
  const percentualLongo = se.filter((v) => v === 5).length / se.length;
  assert.ok(percentualLongo > 0.035 && percentualLongo < 0.065, "≈5% das SE com 5 min");
});

test("token assinado: válido, adulterado e expirado", () => {
  const token = gerarToken({ id_usu: 1, nome: "Gestor", login: "admin", tipo: "GESTOR" });
  assert.equal(verificarToken(token).tipo, "GESTOR");

  // Trocar o perfil invalida a assinatura
  const [corpo, assinatura] = token.split(".");
  const payload = JSON.parse(Buffer.from(corpo, "base64url").toString());
  const adulterado = Buffer.from(JSON.stringify({ ...payload, tipo: "GESTOR", id_usu: 99 })).toString("base64url");
  assert.equal(verificarToken(`${adulterado}.${assinatura}`), null);
  assert.equal(verificarToken("lixo"), null);
  assert.equal(verificarToken(null), null);

  const anterior = process.env.AUTH_VALIDADE_HORAS;
  process.env.AUTH_VALIDADE_HORAS = "-1"; // inválido -> usa 12h
  assert.ok(verificarToken(gerarToken({ tipo: "ATENDENTE" })));
  process.env.AUTH_VALIDADE_HORAS = anterior === undefined ? "" : anterior;
  if (anterior === undefined) delete process.env.AUTH_VALIDADE_HORAS;
});

test("intervalos usam o fuso de Recife", () => {
  const dia = rel.intervaloPeriodo({ periodo: "diario", data: "2026-12-03" });
  assert.equal(dia.inicio.toISOString(), "2026-12-03T03:00:00.000Z");
  assert.equal(dia.fim.toISOString(), "2026-12-04T03:00:00.000Z");

  const mes = rel.intervaloPeriodo({ periodo: "mensal", mes: "2026-02" });
  assert.equal(mes.fimDia, "2026-02-28");
  assert.equal(rel.intervaloPeriodo({ periodo: "mensal", mes: "2028-02" }).fimDia, "2028-02-29");

  assert.throws(() => rel.intervaloPeriodo({ periodo: "diario", data: "03/12/2026" }));
  assert.throws(() => rel.intervaloPeriodo({ periodo: "anual" }));
  assert.throws(() => rel.intervaloDatas("2026-12-05", "2026-12-01"));
  assert.equal(rel.diaLocal("2026-12-04T02:30:00.000Z"), "2026-12-03");
});

test("relatório diário: quantitativos por prioridade e tempos médios", () => {
  const r = rel.gerarRelatorio(DADOS, rel.intervaloPeriodo({ periodo: "diario", data: "2026-12-03" }));

  assert.equal(r.total.emitidas, 7);
  assert.equal(r.total.atendidas, 3);
  assert.equal(r.total.abandonadas, 1);
  assert.equal(r.total.descartadas, 1);
  assert.equal(r.total.naFila, 2);
  assert.equal(r.total.comSegundaChamada, 3);
  // Espera: SP001 10, SE001 4, SG001 6, SG003 3 (1ª chamada vinda do histórico) -> 5.75
  assert.equal(r.total.esperaMediaMin, 5.75);
  // Atendimento: 12, 2, 5 -> 6.33
  assert.equal(r.total.atendimentoMedioMin, 6.33);
  assert.equal(r.total.percentualAtendidas, 42.9);

  const sp = r.porPrioridade.find((p) => p.sigla === "SP");
  const se = r.porPrioridade.find((p) => p.sigla === "SE");
  const sg = r.porPrioridade.find((p) => p.sigla === "SG");
  assert.deepEqual(r.porPrioridade.map((p) => p.sigla), ["SP", "SE", "SG"]);
  assert.deepEqual([sp.emitidas, sp.atendidas, sp.naFila], [2, 1, 1]);
  assert.equal(sp.atendimentoMedioMin, 12);
  assert.equal(sp.duracaoPrevistaMediaMin, 14);
  assert.deepEqual([se.emitidas, se.atendidas], [2, 1]);
  assert.deepEqual([sg.emitidas, sg.atendidas, sg.abandonadas, sg.descartadas], [3, 1, 1, 1]);
  // Soma das prioridades = total
  assert.equal(r.porPrioridade.reduce((t, p) => t + p.emitidas, 0), r.total.emitidas);

  // Por atendente (Bia vem do histórico do registro antigo)
  const ana = r.porAtendente.find((a) => a.nome === "Ana");
  assert.deepEqual([ana.chamadas, ana.atendidas, ana.abandonadas], [3, 2, 1]);
  assert.ok(r.porAtendente.some((a) => a.nome === "Bia"));
  assert.deepEqual(r.porGuiche.map((g) => g.nome), ["Guichê 01", "Guichê 02", "Guichê 03"]);
  assert.ok(r.porHora.length > 0);
});

test("relatório mensal agrupa por dia", () => {
  const r = rel.gerarRelatorio(DADOS, rel.intervaloPeriodo({ periodo: "mensal", mes: "2026-12" }));
  assert.equal(r.total.emitidas, 8);
  assert.deepEqual(r.porDia.map((d) => [d.dia, d.emitidas]), [["2026-12-02", 1], ["2026-12-03", 7]]);
});

test("registro antigo: 1ª e 2ª chamadas são recuperadas do histórico", () => {
  const antigo = rel.normalizarSenha(DADOS.find((s) => s.id === "261203-SG003"));
  assert.equal(antigo.dataPrimeiraChamada, T("12:03:00"));
  assert.equal(antigo.dataSegundaChamada, T("12:09:00"));
  assert.equal(antigo.atendente.nome, "Bia");

  // Sem histórico: com 2 tentativas não dá para saber a 1ª chamada -> fica vazia (não inventa)
  const semHistorico = rel.normalizarSenha({ id: "x-SG1", estado: "CHAMADA_NOVAMENTE", tentativasChamada: 2, dataChamada: T("10:00:00") });
  assert.equal(semHistorico.dataPrimeiraChamada, null);
  assert.equal(semHistorico.dataSegundaChamada, T("10:00:00"));

  // Estado com acento vindo do banco
  assert.equal(rel.normalizarSenha({ id: "a", estado: "NÃO_COMPARECEU" }).estado, "NAO_COMPARECEU");
});

test("frontend e backend calculam exatamente o mesmo relatório", async () => {
  const front = await import(pathToFileURL(path.join(__dirname, "../frontend/src/utils/relatorios.js")).href);
  for (const filtro of [
    { periodo: "diario", data: "2026-12-03" },
    { periodo: "diario", data: "2026-12-02" },
    { periodo: "mensal", mes: "2026-12" },
  ]) {
    assert.deepEqual(front.intervaloPeriodo(filtro), rel.intervaloPeriodo(filtro));
    assert.deepEqual(
      front.gerarRelatorio(DADOS, front.intervaloPeriodo(filtro)),
      rel.gerarRelatorio(DADOS, rel.intervaloPeriodo(filtro))
    );
  }
  for (const s of DADOS) assert.deepEqual(front.normalizarSenha(s), rel.normalizarSenha(s));
});

test("persistência MySQL: grava senha e auditoria, reenvia após queda do banco", async () => {
  const consultas = [];
  let online = false;
  const db = {
    async query(sql, params) {
      if (!online) {
        const erro = new Error("connect ECONNREFUSED");
        erro.code = "ECONNREFUSED";
        throw erro;
      }
      consultas.push({ sql, params });
      if (sql.includes("information_schema")) {
        return [[{ nome: "id_sen" }, { nome: "codigo" }, { nome: "tentativas_chamada" }]];
      }
      if (sql.startsWith("SELECT id_gui")) return [[{ id_gui: 11, numero_guiche: 1 }]];
      if (sql.includes("FROM senhas s")) {
        return [[{
          codigo: "261203-SG001", tipo: "SG", estado: "NÃO_COMPARECEU", data_criacao: new Date(T("10:02:00")),
          data_primeira_chamada: new Date(T("10:08:00")), data_segunda_chamada: new Date(T("10:09:00")),
          data_inicio_atendimento: null, data_finalizacao: new Date(T("10:10:00")), id_usu: 7, nome_usuario: "Ana",
          id_gui: 11, numero_guiche: 1, tentativas_chamada: 2, motivo_encerramento: "DUAS_CHAMADAS_SEM_COMPARECIMENTO",
          duracao_prevista_min: null,
        }]];
      }
      if (sql.includes("FROM auditoria_eventos")) {
        return [[{ codigo_senha: "261203-SG001", estado_anterior: "AGUARDANDO", estado_novo: "CHAMADA", data_evento: new Date(T("10:08:00")), nome_usuario: "Ana", id_usu: 7, guiche: "Guichê 01" }]];
      }
      return [{ affectedRows: 1 }];
    },
  };
  const silencioso = { log() {}, warn() {} };
  const p = criarPersistencia(db, { log: silencioso });

  const senha = {
    ...DADOS[2],
    atendente: { ...ATENDENTE },
    historicoEstados: [
      { estado: "CHAMADA", estadoAnterior: "AGUARDANDO", horario: T("10:08:00"), guiche: "Guichê 01", usuario: ATENDENTE },
      { estado: "NAO_COMPARECEU", estadoAnterior: "CHAMADA_NOVAMENTE", horario: T("10:10:00"), motivo: "DUAS_CHAMADAS_SEM_COMPARECIMENTO" },
    ],
  };

  // Banco fora: nada quebra, senha fica pendente
  assert.equal(await p.sincronizar(senha), false);
  assert.equal(p.status().pendentes, 1);
  assert.equal(await p.listarSenhas({ inicio: new Date(), fim: new Date() }), null);

  // Banco volta: reprocessamento grava a pendente
  online = true;
  assert.equal(await p.garantirEstrutura(), true);
  await p.reprocessarPendentes();
  assert.equal(p.status().pendentes, 0);

  const alter = consultas.filter((c) => c.sql.startsWith("ALTER TABLE senhas ADD COLUMN"));
  assert.deepEqual(alter.map((c) => c.sql.split(" ")[5]), ["motivo_encerramento", "duracao_prevista_min"]);
  assert.ok(consultas.some((c) => c.sql.includes("CREATE TABLE IF NOT EXISTS auditoria_eventos")));

  const insert = consultas.find((c) => c.sql.startsWith("INSERT INTO senhas"));
  assert.ok(insert.sql.includes("ON DUPLICATE KEY UPDATE"));
  const colunas = insert.sql.match(/\(([^)]+)\)/)[1].split(", ");
  const valor = (c) => insert.params[colunas.indexOf(c)];
  assert.equal(valor("codigo"), "261203-SG001");
  assert.equal(valor("estado"), "NÃO_COMPARECEU");
  assert.equal(valor("id_usu"), 7);
  assert.equal(valor("id_gui"), 11);
  assert.equal(valor("tentativas_chamada"), 2);
  assert.equal(valor("motivo_encerramento"), "DUAS_CHAMADAS_SEM_COMPARECIMENTO");
  assert.equal(valor("data_primeira_chamada").toISOString(), T("10:08:00"));
  assert.equal(valor("data_segunda_chamada").toISOString(), T("10:09:00"));

  const eventos = consultas.find((c) => c.sql.startsWith("INSERT IGNORE INTO auditoria_eventos"));
  assert.equal(eventos.params[0].length, 2);
  assert.equal(eventos.params[0][0][5], "Ana");

  // Usuário de contingência não existe no MySQL -> id_usu não é gravado
  consultas.length = 0;
  await p.sincronizar({ ...senha, atendente: { id_usu: 3, nome: "Atendente Padrão", origem: "contingencia" } });
  const insert2 = consultas.find((c) => c.sql.startsWith("INSERT INTO senhas"));
  const colunas2 = insert2.sql.match(/\(([^)]+)\)/)[1].split(", ");
  assert.equal(insert2.params[colunas2.indexOf("id_usu")], null);

  // Leitura do banco convertida para o formato do sistema
  const lidas = await p.listarSenhas({ inicio: new Date(T("00:00:00")), fim: new Date(T("23:00:00")), comEventos: true });
  assert.equal(lidas[0].estado, "NAO_COMPARECEU");
  assert.equal(lidas[0].guiche, "Guichê 01");
  assert.equal(lidas[0].atendente.nome, "Ana");
  assert.equal(lidas[0].historicoEstados[0].usuario.nome, "Ana");
  assert.equal(rel.resultadoSenha(rel.normalizarSenha(lidas[0])), "ABANDONADA");
});

test("relatório junta senhas do MySQL (outros computadores) com as deste servidor", async () => {
  const doBanco = [
    // Emitida em outro computador: só existe no banco
    { id: "261203-SE009", numero: "SE009", tipo: "SE", estado: "ATENDIDA", dataCriacao: new Date(T("10:00:00")),
      dataPrimeiraChamada: new Date(T("10:02:00")), dataInicioAtendimento: new Date(T("10:03:00")),
      dataFinalizacao: new Date(T("10:04:00")), historicoEstados: [], origem: "mysql" },
    // Também existe aqui, mas o banco ainda está desatualizado (CHAMADA)
    { id: "261203-SP001", numero: "SP001", tipo: "SP", estado: "CHAMADA", dataCriacao: new Date(T("10:00:00")),
      dataPrimeiraChamada: new Date(T("10:10:00")), historicoEstados: [], origem: "mysql" },
  ];
  let periodoConsultado;
  const controller = criarRelatoriosController({
    obterSenhasRuntime: () => DADOS,
    persistencia: { listarSenhas: async (p) => ((periodoConsultado = p), doBanco), status: () => ({}) },
  });
  const resposta = () => {
    const res = { statusCode: 200, corpo: null };
    res.status = (c) => ((res.statusCode = c), res);
    res.json = (c) => ((res.corpo = c), res);
    return res;
  };

  const res = resposta();
  await controller.relatorioPeriodo({ query: { periodo: "diario", data: "2026-12-03" } }, res);
  assert.equal(res.corpo.origem, "mysql");
  assert.equal(periodoConsultado.inicio.toISOString(), "2026-12-03T03:00:00.000Z");
  assert.equal(res.corpo.total.emitidas, 8); // 7 locais + 1 só do banco
  assert.equal(res.corpo.total.atendidas, 4); // SP001 local (ATENDIDA) vence o banco (CHAMADA)

  const det = resposta();
  await controller.senhasDetalhadas({ query: { inicio: "2026-12-03", tipo: "SE" } }, det);
  assert.deepEqual(det.corpo.senhas.map((s) => s.id).sort(), ["261203-SE001", "261203-SE002", "261203-SE009"]);

  const invalido = resposta();
  await controller.senhasDetalhadas({ query: { inicio: "2025-01-01", fim: "2026-12-03" } }, invalido);
  assert.equal(invalido.statusCode, 400);
});

// ------------------------------------------------- integração (servidor real)
async function iniciarServidor(arquivoDados) {
  const porta = 40000 + Math.floor(Math.random() * 20000);
  const processo = spawn(process.execPath, [path.join(__dirname, "index.js")], {
    env: {
      ...process.env,
      PORT: String(porta),
      DADOS_RUNTIME_PATH: arquivoDados,
      IGNORAR_EXPEDIENTE: "true",
      DB_HOST: "127.0.0.1",
      DB_PORT: "1", // MySQL indisponível -> contingência
      ADMIN_PASSWORD: "123456",
      ATENDENTE_PASSWORD: "123456",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((resolve, reject) => {
    processo.stdout.on("data", (d) => String(d).includes("Servidor rodando") && resolve());
    processo.once("exit", (codigo) => reject(new Error("Servidor encerrou com código " + codigo)));
  });
  const base = `http://127.0.0.1:${porta}/api`;
  const chamar = async (rota, method = "GET", body, token) => {
    const res = await fetch(base + rota, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, data: await res.json() };
  };
  return { processo, chamar };
}

test("integração: auditoria registra atendente, guichê e as duas chamadas; relatórios protegidos", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nassau-relatorios-"));
  const arquivo = path.join(dir, "dados.json");
  const { processo, chamar } = await iniciarServidor(arquivo);

  try {
    const gestor = (await chamar("/login", "POST", { login: "admin", senha: "123456" })).data;
    const atendente = (await chamar("/login", "POST", { login: "atendente", senha: "123456" })).data;
    assert.equal(gestor.tipo, "GESTOR");
    assert.ok(atendente.token.includes("."), "token assinado");

    // Proteção: 401 sem login, 401 com token falso, 403 para atendente
    assert.equal((await chamar("/relatorios")).status, 401);
    assert.equal((await chamar("/relatorios", "GET", null, "falso.token")).status, 401);
    assert.equal((await chamar("/relatorios", "GET", null, atendente.token)).status, 403);
    assert.equal((await chamar("/relatorios/senhas", "GET", null, atendente.token)).status, 403);
    assert.equal((await chamar("/relatorios?periodo=anual", "GET", null, gestor.token)).status, 400);

    const G1 = "Guichê 01";
    const G2 = "Guichê 02";
    const sp = (await chamar("/senhas", "POST", { tipo: "SP" })).data;
    const sg = (await chamar("/senhas", "POST", { tipo: "SG" })).data;

    // SP: chamada -> chamada novamente -> não compareceu
    const chamadaSp = (await chamar("/atendimento/proxima", "POST", { guiche: G1 }, atendente.token)).data;
    assert.equal(chamadaSp.id, sp.id);
    assert.equal(chamadaSp.atendente.nome, "Atendente Padrão");
    const primeira = chamadaSp.dataPrimeiraChamada;
    assert.ok(primeira);
    await new Promise((r) => setTimeout(r, 15));
    const segunda = (await chamar(`/senhas/${sp.id}`, "PATCH", { acao: "repetir", guiche: G1 }, atendente.token)).data;
    assert.equal(segunda.dataPrimeiraChamada, primeira, "a 1ª chamada não pode ser sobrescrita");
    assert.ok(segunda.dataSegundaChamada > primeira);
    assert.equal(segunda.dataChamada, segunda.dataSegundaChamada);
    await chamar(`/senhas/${sp.id}`, "PATCH", { acao: "ausente", guiche: G1 }, atendente.token);

    // SG: atendida pelo gestor em outro guichê
    const chamadaSg = (await chamar("/atendimento/proxima", "POST", { guiche: G2 }, gestor.token)).data;
    assert.equal(chamadaSg.id, sg.id);
    const iniciada = (await chamar(`/senhas/${sg.id}`, "PATCH", { acao: "iniciar", guiche: G2 }, gestor.token)).data;
    assert.ok(iniciada.duracaoPrevistaMin >= 2 && iniciada.duracaoPrevistaMin <= 8);
    await chamar(`/senhas/${sg.id}`, "PATCH", { acao: "finalizar", guiche: G2 }, gestor.token);

    // SE emitida no fim do dia fica na fila e é descartada no encerramento do expediente
    await chamar("/senhas", "POST", { tipo: "SE" });
    // Encerramento do expediente descarta a SE que ficou na fila
    const encerrar = (await chamar("/senhas/encerrar-expediente", "PATCH", {}, gestor.token)).data;
    assert.equal(encerrar.descartadas, 1);

    // Relatório detalhado + auditoria
    const detalhe = (await chamar("/relatorios/senhas", "GET", null, gestor.token)).data;
    assert.equal(detalhe.origem, "contingencia");
    assert.equal(detalhe.total, 3);
    const auditSp = detalhe.senhas.find((s) => s.id === sp.id);
    assert.equal(auditSp.resultado, "ABANDONADA");
    assert.equal(auditSp.guiche, G1);
    assert.equal(auditSp.atendente.nome, "Atendente Padrão");
    assert.deepEqual(
      auditSp.historicoEstados.map((h) => [h.estadoAnterior, h.estado, h.usuario?.nome || null]),
      [
        [null, "EMITIDA", null],
        ["EMITIDA", "AGUARDANDO", null],
        ["AGUARDANDO", "CHAMADA", "Atendente Padrão"],
        ["CHAMADA", "CHAMADA_NOVAMENTE", "Atendente Padrão"],
        ["CHAMADA_NOVAMENTE", "NAO_COMPARECEU", "Atendente Padrão"],
      ]
    );
    const auditSe = detalhe.senhas.find((s) => s.tipo === "SE");
    assert.equal(auditSe.resultado, "DESCARTADA");
    assert.equal(auditSe.historicoEstados.at(-1).motivo, "DESCARTADA_FIM_EXPEDIENTE");
    assert.equal(auditSe.historicoEstados.at(-1).usuario.nome, "Gestor Padrão");

    // Filtros do relatório detalhado
    const soAbandonadas = (await chamar("/relatorios/senhas?resultado=ABANDONADA", "GET", null, gestor.token)).data;
    assert.deepEqual(soAbandonadas.senhas.map((s) => s.id), [sp.id]);

    // Relatório diário
    const diario = (await chamar("/relatorios?periodo=diario", "GET", null, gestor.token)).data;
    assert.equal(diario.total.emitidas, 3);
    assert.equal(diario.total.atendidas, 1);
    assert.equal(diario.total.abandonadas, 1);
    assert.equal(diario.total.descartadas, 1);
    assert.deepEqual(
      diario.porAtendente.map((a) => [a.nome, a.chamadas, a.atendidas, a.abandonadas]),
      [["Gestor Padrão", 1, 1, 0], ["Atendente Padrão", 1, 0, 1]]
    );
    assert.deepEqual(diario.porGuiche.map((g) => g.nome), [G1, G2]);

    const mensal = (await chamar("/relatorios?periodo=mensal", "GET", null, gestor.token)).data;
    assert.equal(mensal.porDia.length, 1);
    assert.equal(mensal.total.emitidas, 3);

    // Tudo gravado na contingência em disco
    const gravado = JSON.parse(fs.readFileSync(arquivo, "utf8")).senhas;
    assert.equal(gravado.find((s) => s.id === sp.id).dataPrimeiraChamada, primeira);
  } finally {
    processo.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
