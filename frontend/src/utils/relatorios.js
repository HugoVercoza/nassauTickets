// =============================================================
// Funções da parte de Relatórios, Auditoria e Dashboard (Pessoa 5)
//
// Os relatórios oficiais vêm do backend (MySQL). Estas funções:
//  1. formatam os dados para as telas;
//  2. recalculam os relatórios a partir do cache local quando o backend
//     está fora do ar (contingência).
// As regras de cálculo são IGUAIS às de backend/utils/relatorios.js
// (o teste backend/relatorios.test.js compara os dois arquivos).
//
//  - Data da senha ........ dia da EMISSÃO no fuso America/Recife
//  - Tempo de espera ...... emissão -> 1ª chamada
//  - Tempo de atendimento . início do atendimento -> finalização (só ATENDIDAS)
//  - Abandonada ........... NAO_COMPARECEU após duas chamadas sem comparecimento
//  - Descartada ........... NAO_COMPARECEU porque ficou na fila no fim do expediente
// =============================================================

export const FUSO = 'America/Recife';
const OFFSET_FUSO = '-03:00';
export const PRIORIDADES = [
  { sigla: 'SP', nome: 'Prioritária' },
  { sigla: 'SE', nome: 'Retirada de exames' },
  { sigla: 'SG', nome: 'Geral' },
];
const ESTADOS_EM_ANDAMENTO = ['CHAMADA', 'CHAMADA_NOVAMENTE', 'EM_ATENDIMENTO'];
export const MOTIVO_DESCARTE = 'DESCARTADA_FIM_EXPEDIENTE';
export const MOTIVO_ABANDONO = 'DUAS_CHAMADAS_SEM_COMPARECIMENTO';

// ---------------------------------------------------------------- datas
const formatoDia = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSO,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const formatoHora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO,
  hour: '2-digit',
  hourCycle: 'h23',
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
export function diaLocal(valor) {
  const data = dataValida(valor);
  if (!data) return '';
  const p = Object.fromEntries(formatoDia.formatToParts(data).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// Mantido para compatibilidade com o código antigo
export const dataLocal = diaLocal;

export function horaLocal(valor) {
  const data = dataValida(valor);
  return data ? Number(formatoHora.format(data)) : null;
}

export function hojeLocal() {
  return diaLocal(new Date());
}

const REGEX_DIA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const REGEX_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

function ultimoDiaDoMes(mes) {
  const [ano, m] = mes.split('-').map(Number);
  return `${mes}-${String(new Date(Date.UTC(ano, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

function somarDias(dia, quantidade) {
  const data = new Date(`${dia}T12:00:00Z`);
  data.setUTCDate(data.getUTCDate() + quantidade);
  return data.toISOString().slice(0, 10);
}

export function intervaloDatas(inicioDia, fimDia) {
  if (!REGEX_DIA.test(inicioDia || '') || !REGEX_DIA.test(fimDia || '')) {
    throw new Error('Datas inválidas. Use o formato AAAA-MM-DD.');
  }
  if (fimDia < inicioDia) throw new Error('A data final não pode ser anterior à data inicial.');
  return {
    inicioDia,
    fimDia,
    inicio: new Date(`${inicioDia}T00:00:00${OFFSET_FUSO}`),
    fim: new Date(`${somarDias(fimDia, 1)}T00:00:00${OFFSET_FUSO}`),
  };
}

export function intervaloPeriodo({ periodo = 'diario', data, mes } = {}) {
  if (periodo === 'mensal') {
    const referencia = mes || hojeLocal().slice(0, 7);
    if (!REGEX_MES.test(referencia)) throw new Error('Mês inválido. Use o formato AAAA-MM.');
    return { periodo, referencia, ...intervaloDatas(`${referencia}-01`, ultimoDiaDoMes(referencia)) };
  }
  if (periodo !== 'diario') throw new Error("Período inválido. Use 'diario' ou 'mensal'.");
  const referencia = data || hojeLocal();
  return { periodo, referencia, ...intervaloDatas(referencia, referencia) };
}

// ------------------------------------------------------- normalização
export function normalizarEstado(estado) {
  const texto = String(estado || '').toUpperCase();
  return texto === 'NÃO_COMPARECEU' ? 'NAO_COMPARECEU' : texto;
}

function horarioDoEstado(historico, estado) {
  const item = historico.find((h) => normalizarEstado(h.estado) === estado);
  return item ? paraISO(item.horario) : null;
}

export function normalizarSenha(s) {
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
    horarioDoEstado(historico, 'CHAMADA') ||
    (tentativas === 1 ? paraISO(s.dataChamada) : null);
  const dataSegundaChamada =
    paraISO(s.dataSegundaChamada) ||
    horarioDoEstado(historico, 'CHAMADA_NOVAMENTE') ||
    (tentativas >= 2 ? paraISO(s.dataChamada) : null);
  const dataInicioAtendimento =
    paraISO(s.dataInicioAtendimento) || horarioDoEstado(historico, 'EM_ATENDIMENTO');
  const dataFinalizacao =
    paraISO(s.dataFinalizacao) ||
    horarioDoEstado(historico, 'ATENDIDA') ||
    horarioDoEstado(historico, 'NAO_COMPARECEU');

  const chamadaComUsuario = historico.find((h) => h.estado === 'CHAMADA' && h.usuario);
  const atendente = s.atendente || (chamadaComUsuario ? chamadaComUsuario.usuario : null);
  const id = String(s.id || s.codigo || '');

  return {
    id,
    numero: s.numero || id.split('-')[1] || id,
    tipo: s.tipo || null,
    estado,
    guiche: s.guiche || null,
    atendente: atendente
      ? { id_usu: atendente.id_usu ?? null, nome: atendente.nome || atendente.login || 'Usuário' }
      : null,
    dataCriacao: paraISO(s.dataCriacao),
    dataPrimeiraChamada,
    dataSegundaChamada,
    dataInicioAtendimento,
    dataFinalizacao,
    tentativasChamada: tentativas || (dataSegundaChamada ? 2 : dataPrimeiraChamada ? 1 : 0),
    motivoNaoComparecimento: s.motivoNaoComparecimento || null,
    duracaoPrevistaMin:
      s.duracaoPrevistaMin === null || s.duracaoPrevistaMin === undefined || s.duracaoPrevistaMin === ''
        ? null
        : Number(s.duracaoPrevistaMin),
    historicoEstados: historico,
  };
}

// ------------------------------------------------------------ cálculos
export function minutosEntre(inicio, fim) {
  const a = dataValida(inicio);
  const b = dataValida(fim);
  if (!a || !b || b < a) return null;
  return (b - a) / 60000;
}

export function media(valores) {
  const validos = valores.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (validos.length === 0) return null;
  return Math.round((validos.reduce((t, v) => t + v, 0) / validos.length) * 100) / 100;
}

export function resultadoSenha(s) {
  if (s.estado === 'ATENDIDA') return 'ATENDIDA';
  if (s.estado === 'NAO_COMPARECEU') {
    if (s.motivoNaoComparecimento === MOTIVO_DESCARTE) return 'DESCARTADA';
    if (s.motivoNaoComparecimento === MOTIVO_ABANDONO) return 'ABANDONADA';
    return s.dataPrimeiraChamada ? 'ABANDONADA' : 'DESCARTADA';
  }
  if (ESTADOS_EM_ANDAMENTO.includes(s.estado)) return 'EM_ANDAMENTO';
  return 'NA_FILA';
}

export function tempoEspera(s) {
  return minutosEntre(s.dataCriacao, s.dataPrimeiraChamada);
}

export function tempoAtendimento(s) {
  if (s.estado !== 'ATENDIDA') return null;
  const inicio = s.dataInicioAtendimento || s.dataSegundaChamada || s.dataPrimeiraChamada;
  return minutosEntre(inicio, s.dataFinalizacao);
}

export function resumir(lista) {
  const contar = (resultado) => lista.filter((s) => resultadoSenha(s) === resultado).length;
  const emitidas = lista.length;
  const atendidas = contar('ATENDIDA');
  const atendidasLista = lista.filter((s) => s.estado === 'ATENDIDA');
  return {
    emitidas,
    atendidas,
    abandonadas: contar('ABANDONADA'),
    descartadas: contar('DESCARTADA'),
    emAndamento: contar('EM_ANDAMENTO'),
    naFila: contar('NA_FILA'),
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

export function filtrarPorDias(senhas, inicioDia, fimDia) {
  return senhas.filter((s) => {
    const dia = diaLocal(s.dataCriacao);
    return dia && dia >= inicioDia && dia <= fimDia;
  });
}

export function gerarRelatorio(senhasBrutas, intervalo) {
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
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true })),
  };

  if (intervalo.periodo === 'mensal') {
    relatorio.porDia = [...agruparPor(senhas, (s) => diaLocal(s.dataCriacao))]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([dia, lista]) => ({ dia, ...resumir(lista) }));
  } else {
    relatorio.porHora = [...agruparPor(senhas, (s) => String(horaLocal(s.dataCriacao)).padStart(2, '0'))]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([hora, lista]) => ({
        hora: `${hora}h`,
        emitidas: lista.length,
        ...Object.fromEntries(PRIORIDADES.map((p) => [p.sigla, lista.filter((s) => s.tipo === p.sigla).length])),
      }));
  }

  return relatorio;
}

// ============================================================ só frontend

// Cache local (preenchido pelo Guichê a cada leitura da fila). Usado só na contingência.
export function carregarAtendimentos() {
  try {
    const dados = JSON.parse(localStorage.getItem('senhas') || '[]');
    return Array.isArray(dados) ? dados : [];
  } catch {
    return [];
  }
}

// Senhas do cache local já normalizadas e com o "resultado" calculado
export function senhasLocaisDoPeriodo(inicioDia, fimDia) {
  return filtrarPorDias(carregarAtendimentos().map(normalizarSenha), inicioDia, fimDia).map((s) => ({
    ...s,
    resultado: resultadoSenha(s),
  }));
}

// "2026-09-17T10:30:00Z" -> "17/09/2026" (horário de Recife)
export function formatarData(iso) {
  const data = dataValida(iso);
  return data ? data.toLocaleDateString('pt-BR', { timeZone: FUSO }) : '-';
}

// "2026-09-17T10:30:00Z" -> "07:30" (ou "07:30:15" com segundos)
export function formatarHora(iso, comSegundos = false) {
  const data = dataValida(iso);
  if (!data) return '-';
  return data.toLocaleTimeString('pt-BR', {
    timeZone: FUSO,
    hour: '2-digit',
    minute: '2-digit',
    ...(comSegundos ? { second: '2-digit' } : {}),
  });
}

export function formatarDataHora(iso) {
  const data = dataValida(iso);
  return data ? `${formatarData(iso)} ${formatarHora(iso, true)}` : '-';
}

// "AAAA-MM-DD" -> "DD/MM/AAAA" e "AAAA-MM" -> "MM/AAAA"
export function formatarReferencia(texto) {
  return texto ? texto.split('-').reverse().join('/') : '';
}

// 0.5 -> "30 s" | 4.5 -> "4,5 min" | 72 -> "1 h 12 min" | null -> "-"
export function formatarMinutos(valor) {
  if (valor === null || valor === undefined || Number.isNaN(valor)) return '-';
  if (valor < 1) return `${Math.round(valor * 60)} s`;
  if (valor >= 60) {
    const horas = Math.floor(valor / 60);
    const minutos = Math.round(valor - horas * 60);
    return `${horas} h ${minutos} min`;
  }
  return `${(Math.round(valor * 10) / 10).toLocaleString('pt-BR')} min`;
}

export const ROTULOS_ESTADO = {
  EMITIDA: 'Emitida',
  AGUARDANDO: 'Aguardando',
  CHAMADA: 'Chamada',
  CHAMADA_NOVAMENTE: 'Chamada novamente',
  EM_ATENDIMENTO: 'Em atendimento',
  ATENDIDA: 'Atendida',
  NAO_COMPARECEU: 'Não compareceu',
};

export const ROTULOS_RESULTADO = {
  ATENDIDA: 'Atendida',
  ABANDONADA: 'Abandonada (2 chamadas)',
  DESCARTADA: 'Descartada (fim do expediente)',
  EM_ANDAMENTO: 'Em andamento',
  NA_FILA: 'Na fila',
};

export function textoEstado(estado) {
  return ROTULOS_ESTADO[estado] || (estado ? estado.replaceAll('_', ' ') : '-');
}

// Exporta linhas para CSV (abre no Excel com acentos corretos)
export function baixarCSV(nomeArquivo, cabecalho, linhas) {
  const escapar = (valor) => {
    const texto = valor === null || valor === undefined ? '' : String(valor);
    return /[";\n]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto;
  };
  const conteudo = [cabecalho, ...linhas].map((linha) => linha.map(escapar).join(';')).join('\r\n');
  const blob = new Blob([`﻿${conteudo}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Linhas da auditoria no formato do CSV
export function linhasAuditoriaCSV(senhas) {
  const cabecalho = [
    'Senha', 'Tipo', 'Data', 'Emissão', '1ª chamada', '2ª chamada', 'Início do atendimento',
    'Finalização', 'Espera (min)', 'Atendimento (min)', 'Duração prevista (min)', 'Guichê',
    'Atendente', 'Estado', 'Resultado',
  ];
  const numero = (v) => (v === null || v === undefined ? '' : String(Math.round(v * 10) / 10).replace('.', ','));
  const linhas = senhas.map((s) => [
    s.id,
    s.tipo,
    formatarData(s.dataCriacao),
    formatarHora(s.dataCriacao, true),
    formatarHora(s.dataPrimeiraChamada, true),
    formatarHora(s.dataSegundaChamada, true),
    formatarHora(s.dataInicioAtendimento, true),
    formatarHora(s.dataFinalizacao, true),
    numero(tempoEspera(s)),
    numero(tempoAtendimento(s)),
    numero(s.duracaoPrevistaMin),
    s.guiche || '',
    s.atendente?.nome || '',
    textoEstado(s.estado),
    ROTULOS_RESULTADO[s.resultado || resultadoSenha(s)] || '',
  ]);
  return { cabecalho, linhas };
}
