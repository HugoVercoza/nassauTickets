// =============================================================
// Cálculos de Relatórios e Auditoria (Pessoa 5)
//
// Funções puras: recebem uma lista de senhas e devolvem números.
// As mesmas regras existem no frontend (frontend/src/utils/relatorios.js)
// para o modo de contingência; o teste relatorios.test.js garante que os
// dois lados calculam exatamente o mesmo resultado.
//
// Definições usadas em todos os relatórios:
//  - Data da senha ........ dia da EMISSÃO no fuso America/Recife
//  - Tempo de espera ...... emissão -> 1ª chamada
//  - Tempo de atendimento . início do atendimento -> finalização (só ATENDIDAS)
//  - Abandonada ........... NAO_COMPARECEU após duas chamadas sem comparecimento
//  - Descartada ........... NAO_COMPARECEU porque ficou na fila no fim do expediente
// =============================================================

const FUSO = "America/Recife";
const OFFSET_FUSO = "-03:00"; // Recife não tem horário de verão
const PRIORIDADES = [
  { sigla: "SP", nome: "Prioritária" },
  { sigla: "SE", nome: "Retirada de exames" },
  { sigla: "SG", nome: "Geral" },
];
const ESTADOS_EM_ANDAMENTO = ["CHAMADA", "CHAMADA_NOVAMENTE", "EM_ATENDIMENTO"];
const ESTADOS_NA_FILA = ["EMITIDA", "AGUARDANDO"];
const MOTIVO_DESCARTE = "DESCARTADA_FIM_EXPEDIENTE";
const MOTIVO_ABANDONO = "DUAS_CHAMADAS_SEM_COMPARECIMENTO";

// ---------------------------------------------------------------- datas
const formatoDia = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSO,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const formatoHora = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO,
  hour: "2-digit",
  hourCycle: "h23",
});

function dataValida(valor) {
  if (!valor) return null;
  const data = valor instanceof Date ? valor : new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
}

function paraISO(valor) {
  const data = dataValida(valor);
  return data ? data.toISOString() : null;
}

// "2026-12-03T13:00:00Z" -> "2026-12-03" (dia em Recife)
function diaLocal(valor) {
  const data = dataValida(valor);
  if (!data) return "";
  const p = Object.fromEntries(formatoDia.formatToParts(data).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

function horaLocal(valor) {
  const data = dataValida(valor);
  return data ? Number(formatoHora.format(data)) : null;
}

function hojeLocal() {
  return diaLocal(new Date());
}

const REGEX_DIA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const REGEX_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

function ultimoDiaDoMes(mes) {
  const [ano, m] = mes.split("-").map(Number);
  return `${mes}-${String(new Date(Date.UTC(ano, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

function somarDias(dia, quantidade) {
  const data = new Date(`${dia}T12:00:00Z`);
  data.setUTCDate(data.getUTCDate() + quantidade);
  return data.toISOString().slice(0, 10);
}

// Intervalo [inicio, fim) em UTC para consultar o banco, a partir de dias locais
function intervaloDatas(inicioDia, fimDia) {
  if (!REGEX_DIA.test(inicioDia || "") || !REGEX_DIA.test(fimDia || "")) {
    throw new Error("Datas inválidas. Use o formato AAAA-MM-DD.");
  }
  if (fimDia < inicioDia) throw new Error("A data final não pode ser anterior à data inicial.");
  return {
    inicioDia,
    fimDia,
    inicio: new Date(`${inicioDia}T00:00:00${OFFSET_FUSO}`),
    fim: new Date(`${somarDias(fimDia, 1)}T00:00:00${OFFSET_FUSO}`),
  };
}

// periodo = "diario" (data AAAA-MM-DD) ou "mensal" (mes AAAA-MM)
function intervaloPeriodo({ periodo = "diario", data, mes } = {}) {
  if (periodo === "mensal") {
    const referencia = mes || hojeLocal().slice(0, 7);
    if (!REGEX_MES.test(referencia)) throw new Error("Mês inválido. Use o formato AAAA-MM.");
    return { periodo, referencia, ...intervaloDatas(`${referencia}-01`, ultimoDiaDoMes(referencia)) };
  }
  if (periodo !== "diario") throw new Error("Período inválido. Use 'diario' ou 'mensal'.");
  const referencia = data || hojeLocal();
  return { periodo, referencia, ...intervaloDatas(referencia, referencia) };
}

// ------------------------------------------------------- normalização
function normalizarEstado(estado) {
  const texto = String(estado || "").toUpperCase();
  return texto === "NÃO_COMPARECEU" ? "NAO_COMPARECEU" : texto;
}

function horarioDoEstado(historico, estado) {
  const item = historico.find((h) => normalizarEstado(h.estado) === estado);
  return item ? paraISO(item.horario) : null;
}

// Aceita senhas do runtime JSON, do MySQL (já convertidas) e registros antigos
// que só tinham "dataChamada". Sempre devolve os mesmos campos.
function normalizarSenha(s) {
  const historico = (Array.isArray(s.historicoEstados) ? s.historicoEstados : []).map((h) => ({
    ...h,
    estado: normalizarEstado(h.estado),
    estadoAnterior: h.estadoAnterior ? normalizarEstado(h.estadoAnterior) : null,
    horario: paraISO(h.horario),
  }));
  const tentativas = Number(s.tentativasChamada || 0);
  const estado = normalizarEstado(s.estado);

  const dataPrimeiraChamada =
    paraISO(s.dataPrimeiraChamada) ||
    horarioDoEstado(historico, "CHAMADA") ||
    (tentativas === 1 ? paraISO(s.dataChamada) : null);
  const dataSegundaChamada =
    paraISO(s.dataSegundaChamada) ||
    horarioDoEstado(historico, "CHAMADA_NOVAMENTE") ||
    (tentativas >= 2 ? paraISO(s.dataChamada) : null);
  const dataInicioAtendimento =
    paraISO(s.dataInicioAtendimento) || horarioDoEstado(historico, "EM_ATENDIMENTO");
  const dataFinalizacao =
    paraISO(s.dataFinalizacao) ||
    horarioDoEstado(historico, "ATENDIDA") ||
    horarioDoEstado(historico, "NAO_COMPARECEU");

  const chamadaComUsuario = historico.find((h) => h.estado === "CHAMADA" && h.usuario);
  const atendente = s.atendente || (chamadaComUsuario ? chamadaComUsuario.usuario : null);
  const id = String(s.id || s.codigo || "");

  return {
    id,
    numero: s.numero || id.split("-")[1] || id,
    tipo: s.tipo || null,
    estado,
    guiche: s.guiche || null,
    atendente: atendente
      ? { id_usu: atendente.id_usu ?? null, nome: atendente.nome || atendente.login || "Usuário" }
      : null,
    dataCriacao: paraISO(s.dataCriacao),
    dataPrimeiraChamada,
    dataSegundaChamada,
    dataInicioAtendimento,
    dataFinalizacao,
    tentativasChamada: tentativas || (dataSegundaChamada ? 2 : dataPrimeiraChamada ? 1 : 0),
    motivoNaoComparecimento: s.motivoNaoComparecimento || null,
    duracaoPrevistaMin:
      s.duracaoPrevistaMin === null || s.duracaoPrevistaMin === undefined || s.duracaoPrevistaMin === ""
        ? null
        : Number(s.duracaoPrevistaMin),
    historicoEstados: historico,
  };
}

// ------------------------------------------------------------ cálculos
function minutosEntre(inicio, fim) {
  const a = dataValida(inicio);
  const b = dataValida(fim);
  if (!a || !b || b < a) return null;
  return (b - a) / 60000;
}

// Média em minutos com duas casas decimais, ignorando valores ausentes
function media(valores) {
  const validos = valores.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (validos.length === 0) return null;
  return Math.round((validos.reduce((t, v) => t + v, 0) / validos.length) * 100) / 100;
}

// ATENDIDA | ABANDONADA | DESCARTADA | EM_ANDAMENTO | NA_FILA
function resultadoSenha(s) {
  if (s.estado === "ATENDIDA") return "ATENDIDA";
  if (s.estado === "NAO_COMPARECEU") {
    if (s.motivoNaoComparecimento === MOTIVO_DESCARTE) return "DESCARTADA";
    if (s.motivoNaoComparecimento === MOTIVO_ABANDONO) return "ABANDONADA";
    return s.dataPrimeiraChamada ? "ABANDONADA" : "DESCARTADA";
  }
  if (ESTADOS_EM_ANDAMENTO.includes(s.estado)) return "EM_ANDAMENTO";
  return "NA_FILA";
}

function tempoEspera(s) {
  return minutosEntre(s.dataCriacao, s.dataPrimeiraChamada);
}

function tempoAtendimento(s) {
  if (s.estado !== "ATENDIDA") return null;
  const inicio = s.dataInicioAtendimento || s.dataSegundaChamada || s.dataPrimeiraChamada;
  return minutosEntre(inicio, s.dataFinalizacao);
}

function resumir(lista) {
  const contar = (resultado) => lista.filter((s) => resultadoSenha(s) === resultado).length;
  const emitidas = lista.length;
  const atendidas = contar("ATENDIDA");
  const atendidasLista = lista.filter((s) => s.estado === "ATENDIDA");
  return {
    emitidas,
    atendidas,
    abandonadas: contar("ABANDONADA"),
    descartadas: contar("DESCARTADA"),
    emAndamento: contar("EM_ANDAMENTO"),
    naFila: contar("NA_FILA"),
    comSegundaChamada: lista.filter((s) => s.dataSegundaChamada).length,
    esperaMediaMin: media(lista.map(tempoEspera)),
    atendimentoMedioMin: media(atendidasLista.map(tempoAtendimento)),
    duracaoPrevistaMediaMin: media(atendidasLista.map((s) => s.duracaoPrevistaMin)),
    percentualAtendidas: emitidas ? Math.round((atendidas / emitidas) * 1000) / 10 : 0,
  };
}

function agruparPor(lista, chave) {
  const grupos = new Map();
  for (const s of lista) {
    const valor = chave(s);
    if (!valor) continue;
    if (!grupos.has(valor)) grupos.set(valor, []);
    grupos.get(valor).push(s);
  }
  return grupos;
}

function resumoOperador(nome, lista) {
  const base = resumir(lista);
  return {
    nome,
    chamadas: lista.filter((s) => s.dataPrimeiraChamada).length,
    atendidas: base.atendidas,
    abandonadas: base.abandonadas,
    emAndamento: base.emAndamento,
    atendimentoMedioMin: base.atendimentoMedioMin,
  };
}

function ordenarOperadores(a, b) {
  return b.atendidas - a.atendidas || b.chamadas - a.chamadas || a.nome.localeCompare(b.nome);
}

function filtrarPorDias(senhas, inicioDia, fimDia) {
  return senhas.filter((s) => {
    const dia = diaLocal(s.dataCriacao);
    return dia && dia >= inicioDia && dia <= fimDia;
  });
}

// Relatório completo do período (diário ou mensal)
function gerarRelatorio(senhasBrutas, intervalo) {
  const senhas = filtrarPorDias(senhasBrutas.map(normalizarSenha), intervalo.inicioDia, intervalo.fimDia);

  const relatorio = {
    periodo: intervalo.periodo,
    referencia: intervalo.referencia,
    inicioDia: intervalo.inicioDia,
    fimDia: intervalo.fimDia,
    total: resumir(senhas),
    porPrioridade: PRIORIDADES.map((p) => ({
      ...p,
      ...resumir(senhas.filter((s) => s.tipo === p.sigla)),
    })),
    porAtendente: [...agruparPor(senhas, (s) => s.atendente && s.atendente.nome)]
      .map(([nome, lista]) => resumoOperador(nome, lista))
      .sort(ordenarOperadores),
    porGuiche: [...agruparPor(senhas, (s) => s.guiche)]
      .map(([nome, lista]) => resumoOperador(nome, lista))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true })),
  };

  if (intervalo.periodo === "mensal") {
    relatorio.porDia = [...agruparPor(senhas, (s) => diaLocal(s.dataCriacao))]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([dia, lista]) => ({ dia, ...resumir(lista) }));
  } else {
    relatorio.porHora = [...agruparPor(senhas, (s) => String(horaLocal(s.dataCriacao)).padStart(2, "0"))]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([hora, lista]) => ({
        hora: `${hora}h`,
        emitidas: lista.length,
        ...Object.fromEntries(PRIORIDADES.map((p) => [p.sigla, lista.filter((s) => s.tipo === p.sigla).length])),
      }));
  }

  return relatorio;
}

module.exports = {
  FUSO,
  PRIORIDADES,
  ESTADOS_EM_ANDAMENTO,
  ESTADOS_NA_FILA,
  MOTIVO_DESCARTE,
  MOTIVO_ABANDONO,
  diaLocal,
  horaLocal,
  hojeLocal,
  intervaloDatas,
  intervaloPeriodo,
  normalizarEstado,
  normalizarSenha,
  minutosEntre,
  media,
  resultadoSenha,
  tempoEspera,
  tempoAtendimento,
  resumir,
  filtrarPorDias,
  gerarRelatorio,
};
