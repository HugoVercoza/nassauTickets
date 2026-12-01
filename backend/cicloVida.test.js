// Testes do ciclo de vida das senhas (Pessoa 2) executados contra o servidor real (index.js).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

async function iniciarServidor(arquivoDados) {
  const porta = 40000 + Math.floor(Math.random() * 20000);
  const processo = spawn(process.execPath, [path.join(__dirname, "index.js")], {
    env: {
      ...process.env,
      PORT: String(porta),
      DADOS_RUNTIME_PATH: arquivoDados,
      IGNORAR_EXPEDIENTE: "true",
      DB_HOST: "127.0.0.1",
      DB_PORT: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise((resolve, reject) => {
    processo.stdout.on("data", (d) => String(d).includes("Servidor rodando") && resolve());
    processo.once("exit", (codigo) => reject(new Error("Servidor encerrou com código " + codigo)));
  });
  const base = `http://127.0.0.1:${porta}/api`;
  const chamar = async (rota, method = "GET", body) => {
    const res = await fetch(base + rota, {
      method,
      headers: { "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, data: await res.json() };
  };
  return { processo, chamar };
}

function hojeCodigo() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Recife", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value])
  );
  return p.year.slice(-2) + p.month + p.day;
}

test("ciclo de vida das senhas: estados, duas chamadas, não comparecimento e descarte", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nassau-ciclo-"));
  const arquivo = path.join(dir, "dados.json");

  // Senha esquecida na fila de um dia anterior: deve ser descartada e nunca chamada
  fs.writeFileSync(
    arquivo,
    JSON.stringify({
      senhas: [
        {
          id: "000101-SP001", numero: "SP001", tipo: "SP", estado: "AGUARDANDO", guiche: null,
          dataCriacao: "2000-01-01T10:00:00.000Z", dataChamada: null, dataFinalizacao: null, tentativasChamada: 0,
        },
      ],
      eventos: [],
      proximoEvento: 0,
    })
  );

  const { processo, chamar } = await iniciarServidor(arquivo);
  const G1 = "Guichê 01";
  const G2 = "Guichê 02";

  try {
    // EMITIDA → AGUARDANDO
    const emitida = (await chamar("/senhas", "POST", { tipo: "SG" })).data;
    assert.equal(emitida.estado, "AGUARDANDO");
    assert.deepEqual(emitida.historicoEstados.map((h) => h.estado), ["EMITIDA", "AGUARDANDO"]);
    assert.ok(emitida.id.startsWith(hojeCodigo()));

    // AGUARDANDO → CHAMADA (senha antiga foi descartada, por isso vem a SG de hoje)
    const a = (await chamar("/atendimento/proxima", "POST", { guiche: G1 })).data;
    assert.equal(a.id, emitida.id);
    assert.equal(a.estado, "CHAMADA");
    assert.equal(a.tentativasChamada, 1);

    const antiga = (await chamar("/senhas")).data.find((s) => s.id === "000101-SP001");
    assert.equal(antiga.estado, "NAO_COMPARECEU");
    assert.equal(antiga.motivoNaoComparecimento, "DESCARTADA_FIM_EXPEDIENTE");

    const acaoA = (acao, guiche = G1) => chamar("/senhas/" + a.id, "PATCH", { acao, guiche });

    // Não comparecimento NÃO pode ser registrado na primeira chamada
    assert.equal((await acaoA("ausente")).status, 409);
    // Não pode finalizar sem iniciar
    assert.equal((await acaoA("finalizar")).status, 409);
    // Outro guichê não pode mexer na senha
    assert.equal((await acaoA("repetir", G2)).status, 409);

    // CHAMADA → CHAMADA_NOVAMENTE (2ª chamada)
    const segunda = await acaoA("repetir");
    assert.equal(segunda.data.estado, "CHAMADA_NOVAMENTE");
    assert.equal(segunda.data.tentativasChamada, 2);
    // Repetir de novo não gera 3ª chamada
    assert.equal((await acaoA("repetir")).data.tentativasChamada, 2);
    assert.equal((await chamar(`/guiche/${encodeURIComponent(a.id)}/novamente`, "POST")).status, 409);

    // CHAMADA_NOVAMENTE → NAO_COMPARECEU
    const ausente = await acaoA("ausente");
    assert.equal(ausente.data.estado, "NAO_COMPARECEU");
    assert.equal(ausente.data.motivoNaoComparecimento, "DUAS_CHAMADAS_SEM_COMPARECIMENTO");
    assert.ok(ausente.data.dataFinalizacao);

    // Senha abandonada nunca mais pode ser atendida
    assert.equal((await acaoA("iniciar")).status, 409);
    assert.equal(
      (await chamar(`/guiche/${encodeURIComponent(a.id)}/estado`, "PATCH", { estado: "EM_ATENDIMENTO" })).status,
      409
    );
    assert.equal((await chamar("/atendimento/proxima", "POST", { guiche: G1 })).status, 409);

    // Fluxo completo: CHAMADA → EM_ATENDIMENTO → ATENDIDA
    await chamar("/senhas", "POST", { tipo: "SE" });
    const b = (await chamar("/atendimento/proxima", "POST", { guiche: G2 })).data;
    const acaoB = (acao) => chamar("/senhas/" + b.id, "PATCH", { acao, guiche: G2 });

    // Rota de compatibilidade também não deixa pular o início do atendimento
    assert.equal(
      (await chamar(`/guiche/${encodeURIComponent(b.id)}/estado`, "PATCH", { estado: "ATENDIDA" })).status,
      409
    );

    const iniciada = (await acaoB("iniciar")).data;
    assert.equal(iniciada.estado, "EM_ATENDIMENTO");
    assert.ok(iniciada.dataInicioAtendimento);
    assert.equal((await acaoB("ausente")).status, 409);

    const finalizada = (await acaoB("finalizar")).data;
    assert.equal(finalizada.estado, "ATENDIDA");
    assert.ok(finalizada.dataFinalizacao);
    assert.ok(new Date(finalizada.dataFinalizacao) >= new Date(finalizada.dataInicioAtendimento));
    assert.deepEqual(
      finalizada.historicoEstados.map((h) => h.estado),
      ["EMITIDA", "AGUARDANDO", "CHAMADA", "EM_ATENDIMENTO", "ATENDIDA"]
    );
    assert.equal((await acaoB("repetir")).status, 409);

    // Rota administrativa não é mais capturada por /api/senhas/:id
    const encerrar = await chamar("/senhas/encerrar-expediente", "PATCH", {});
    assert.notEqual(encerrar.data.mensagem, "Senha não encontrada.");

    // Estados persistidos em disco
    const gravado = JSON.parse(fs.readFileSync(arquivo, "utf8")).senhas;
    assert.equal(gravado.find((s) => s.id === a.id).estado, "NAO_COMPARECEU");
    assert.equal(gravado.find((s) => s.id === b.id).estado, "ATENDIDA");
  } finally {
    processo.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
