// =============================================================
// Relatórios e Auditoria (Pessoa 5)
//
// Fonte dos dados:
//  1. MySQL (tabela senhas + auditoria_eventos): mostra as senhas de qualquer
//     computador/servidor que gravou no banco.
//  2. Por cima, as senhas em memória deste servidor (mais atualizadas).
//  3. Se o MySQL estiver fora do ar, usa só a contingência em JSON e avisa
//     o frontend com origem = "contingencia".
// =============================================================
const {
  diaLocal,
  hojeLocal,
  intervaloDatas,
  intervaloPeriodo,
  normalizarSenha,
  resultadoSenha,
  gerarRelatorio,
} = require("../utils/relatorios");

const MAX_DIAS_CONSULTA = 366;

function criarRelatoriosController({ obterSenhasRuntime, persistencia }) {
  async function carregarSenhas(intervalo, { comEventos = false } = {}) {
    const dentroDoIntervalo = (s) => {
      const dia = diaLocal(s.dataCriacao);
      return dia && dia >= intervalo.inicioDia && dia <= intervalo.fimDia;
    };
    const locais = (obterSenhasRuntime() || []).filter(dentroDoIntervalo);

    const doBanco = persistencia
      ? await persistencia.listarSenhas({ inicio: intervalo.inicio, fim: intervalo.fim, comEventos })
      : null;

    if (!doBanco) {
      return { origem: "contingencia", senhas: locais.map(normalizarSenha) };
    }

    const porCodigo = new Map(doBanco.map((s) => [s.id, s]));
    for (const local of locais) {
      const banco = porCodigo.get(local.id);
      porCodigo.set(local.id, banco ? { ...banco, ...local } : local);
    }
    return {
      origem: "mysql",
      senhas: [...porCodigo.values()].map(normalizarSenha).filter(dentroDoIntervalo),
    };
  }

  function erroDeValidacao(res, erro) {
    return res.status(400).json({ erro: erro.message, mensagem: erro.message });
  }

  // GET /api/relatorios?periodo=diario&data=AAAA-MM-DD
  // GET /api/relatorios?periodo=mensal&mes=AAAA-MM
  async function relatorioPeriodo(req, res) {
    let intervalo;
    try {
      intervalo = intervaloPeriodo({
        periodo: req.query.periodo || "diario",
        data: req.query.data,
        mes: req.query.mes,
      });
    } catch (erro) {
      return erroDeValidacao(res, erro);
    }

    try {
      const { origem, senhas } = await carregarSenhas(intervalo);
      return res.json({ origem, geradoEm: new Date().toISOString(), ...gerarRelatorio(senhas, intervalo) });
    } catch (erro) {
      return res.status(500).json({ erro: "Erro ao gerar relatório: " + erro.message });
    }
  }

  // GET /api/relatorios/senhas?inicio=AAAA-MM-DD&fim=AAAA-MM-DD&tipo=SP&estado=ATENDIDA&resultado=ABANDONADA&busca=SP001
  // Relatório detalhado + auditoria (cada senha com seus eventos)
  async function senhasDetalhadas(req, res) {
    let intervalo;
    try {
      const inicioDia = req.query.inicio || hojeLocal();
      intervalo = intervaloDatas(inicioDia, req.query.fim || inicioDia);
      const dias = (intervalo.fim - intervalo.inicio) / 86400000;
      if (dias > MAX_DIAS_CONSULTA) {
        throw new Error(`Consulte no máximo ${MAX_DIAS_CONSULTA} dias por vez.`);
      }
    } catch (erro) {
      return erroDeValidacao(res, erro);
    }

    try {
      const { origem, senhas } = await carregarSenhas(intervalo, { comEventos: true });
      const { tipo, estado, resultado } = req.query;
      const busca = String(req.query.busca || "").trim().toLowerCase();

      const filtradas = senhas
        .filter((s) => !tipo || s.tipo === tipo)
        .filter((s) => !estado || s.estado === estado)
        .filter((s) => !resultado || resultadoSenha(s) === resultado)
        .filter((s) => {
          if (!busca) return true;
          const texto = `${s.id} ${s.numero} ${s.guiche || ""} ${s.atendente?.nome || ""}`.toLowerCase();
          return texto.includes(busca);
        })
        .map((s) => ({ ...s, resultado: resultadoSenha(s) }))
        .sort((a, b) => String(b.dataCriacao).localeCompare(String(a.dataCriacao)));

      return res.json({
        origem,
        inicioDia: intervalo.inicioDia,
        fimDia: intervalo.fimDia,
        total: filtradas.length,
        senhas: filtradas,
      });
    } catch (erro) {
      return res.status(500).json({ erro: "Erro ao consultar senhas: " + erro.message });
    }
  }

  // GET /api/relatorios/status — situação do banco (útil na apresentação)
  function status(_req, res) {
    return res.json(persistencia ? persistencia.status() : { configurado: false, conectado: false });
  }

  return { relatorioPeriodo, senhasDetalhadas, status };
}

module.exports = { criarRelatoriosController };
