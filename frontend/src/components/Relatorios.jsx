// Relatórios diário e mensal (RF16, RF17, RF19 / RN09).
// Os números vêm do backend (MySQL). Se o backend estiver fora do ar,
// são recalculados a partir do cache local deste navegador (contingência).
import { useCallback, useEffect, useState } from 'react';
import { buscarRelatorio } from '../services/relatoriosService';
import {
  carregarAtendimentos,
  gerarRelatorio,
  intervaloPeriodo,
  hojeLocal,
  formatarMinutos,
  formatarReferencia,
  formatarDataHora,
  baixarCSV,
} from '../utils/relatorios';
import '../styles/relatorios.css';

function Cartao({ titulo, valor, destaque }) {
  return (
    <div className={`relatorio-cartao ${destaque || ''}`}>
      <span>{titulo}</span>
      <strong>{valor}</strong>
    </div>
  );
}

function TabelaOperadores({ titulo, linhas, rotulo }) {
  return (
    <section className="relatorio-secao">
      <h3>{titulo}</h3>
      {linhas.length === 0 ? (
        <p className="historico-vazio">Nenhum atendimento registrado neste período.</p>
      ) : (
        <div className="historico-tabela-scroll">
          <table className="historico-tabela">
            <thead>
              <tr>
                <th scope="col">{rotulo}</th>
                <th scope="col">Chamadas</th>
                <th scope="col">Atendidas</th>
                <th scope="col">Abandonadas</th>
                <th scope="col">Em andamento</th>
                <th scope="col">Atendimento médio</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.nome}>
                  <td>{l.nome}</td>
                  <td>{l.chamadas}</td>
                  <td>{l.atendidas}</td>
                  <td>{l.abandonadas}</td>
                  <td>{l.emAndamento}</td>
                  <td>{formatarMinutos(l.atendimentoMedioMin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function Relatorios({ versao = 0, onErroAcesso }) {
  const [periodo, setPeriodo] = useState('diario');
  const [dia, setDia] = useState(hojeLocal);
  const [mes, setMes] = useState(() => hojeLocal().slice(0, 7));
  const [relatorio, setRelatorio] = useState(null);
  const [origem, setOrigem] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro('');
    const filtro = periodo === 'diario' ? { periodo, data: dia } : { periodo, mes };
    try {
      const dados = await buscarRelatorio(filtro);
      setRelatorio(dados);
      setOrigem(dados.origem);
    } catch (e) {
      if (e.status === 401 || e.status === 403) {
        setRelatorio(null);
        setErro(e.message);
        onErroAcesso?.(e);
      } else if (e.status === 400) {
        setRelatorio(null);
        setErro(e.message);
      } else {
        // Contingência: backend indisponível -> calcula com o cache local
        try {
          setRelatorio(gerarRelatorio(carregarAtendimentos(), intervaloPeriodo(filtro)));
          setOrigem('local');
        } catch (erroLocal) {
          setRelatorio(null);
          setErro(erroLocal.message);
        }
      }
    } finally {
      setCarregando(false);
    }
  }, [periodo, dia, mes, onErroAcesso]);

  useEffect(() => {
    carregar();
  }, [carregar, versao]);

  function exportarCSV() {
    if (!relatorio) return;
    const cab = ['Prioridade', 'Emitidas', 'Atendidas', 'Abandonadas', 'Descartadas', 'Em andamento', 'Na fila',
      'Espera média (min)', 'Atendimento médio (min)', 'Duração prevista média (min)', '% atendidas'];
    const num = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
    const linha = (nome, r) => [nome, r.emitidas, r.atendidas, r.abandonadas, r.descartadas, r.emAndamento, r.naFila,
      num(r.esperaMediaMin), num(r.atendimentoMedioMin), num(r.duracaoPrevistaMediaMin), num(r.percentualAtendidas)];
    const linhas = [
      ...relatorio.porPrioridade.map((p) => linha(`${p.nome} (${p.sigla})`, p)),
      linha('Total', relatorio.total),
    ];
    if (relatorio.porDia?.length) {
      linhas.push([], ['Por dia'], cab.map((c, i) => (i === 0 ? 'Dia' : c)));
      relatorio.porDia.forEach((d) => linhas.push(linha(formatarReferencia(d.dia), d)));
    }
    baixarCSV(`relatorio-${relatorio.periodo}-${relatorio.referencia}.csv`, cab, linhas);
  }

  const total = relatorio?.total;

  return (
    <div className="relatorios">
      <div className="relatorios-filtros no-print">
        <button type="button" className={periodo === 'diario' ? 'aba ativa' : 'aba'} onClick={() => setPeriodo('diario')}>
          Diário
        </button>
        <button type="button" className={periodo === 'mensal' ? 'aba ativa' : 'aba'} onClick={() => setPeriodo('mensal')}>
          Mensal
        </button>

        {periodo === 'diario' ? (
          <input type="date" aria-label="Dia do relatório" value={dia} onChange={(e) => e.target.value && setDia(e.target.value)} />
        ) : (
          <input type="month" aria-label="Mês do relatório" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
        )}

        <button type="button" className="btn-limpar-filtros" onClick={exportarCSV} disabled={!relatorio}>
          ⬇️ Exportar CSV
        </button>
        <button type="button" className="btn-limpar-filtros btn-imprimir" onClick={() => window.print()} disabled={!relatorio}>
          🖨️ Imprimir
        </button>
      </div>

      <h2 className="relatorios-titulo">
        Relatório {periodo === 'diario' ? 'diário' : 'mensal'} —{' '}
        {formatarReferencia(periodo === 'diario' ? dia : mes)}
      </h2>

      {origem === 'local' && (
        <p className="aviso-contingencia" role="status">
          Servidor indisponível: relatório calculado com os dados salvos neste navegador. Os números podem estar incompletos.
        </p>
      )}
      {origem === 'contingencia' && (
        <p className="aviso-contingencia" role="status">
          Banco de dados indisponível: relatório gerado com a contingência do servidor (arquivo JSON).
        </p>
      )}
      {erro && <p className="aviso-erro" role="alert">{erro}</p>}
      {carregando && <p className="historico-vazio" role="status">Carregando relatório...</p>}

      {!carregando && relatorio && total.emitidas === 0 && (
        <p className="historico-vazio">Nenhuma senha emitida neste período.</p>
      )}

      {!carregando && relatorio && total.emitidas > 0 && (
        <>
          <div className="relatorio-cartoes">
            <Cartao titulo="Emitidas" valor={total.emitidas} />
            <Cartao titulo="Atendidas" valor={`${total.atendidas} (${total.percentualAtendidas.toLocaleString('pt-BR')}%)`} destaque="ok" />
            <Cartao titulo="Abandonadas" valor={total.abandonadas} destaque="alerta" />
            <Cartao titulo="Descartadas" valor={total.descartadas} destaque="neutro" />
            <Cartao titulo="Espera média" valor={formatarMinutos(total.esperaMediaMin)} />
            <Cartao titulo="Atendimento médio" valor={formatarMinutos(total.atendimentoMedioMin)} />
          </div>

          <section className="relatorio-secao">
            <h3>Quantitativos e tempos por prioridade</h3>
            <div className="historico-tabela-scroll">
              <table className="historico-tabela">
                <thead>
                  <tr>
                    <th scope="col">Prioridade</th>
                    <th scope="col">Emitidas</th>
                    <th scope="col">Atendidas</th>
                    <th scope="col">Abandonadas</th>
                    <th scope="col">Descartadas</th>
                    <th scope="col">Em andamento</th>
                    <th scope="col">Na fila</th>
                    <th scope="col">Espera média</th>
                    <th scope="col">Atendimento médio</th>
                    <th scope="col">TM previsto</th>
                  </tr>
                </thead>
                <tbody>
                  {[...relatorio.porPrioridade, { sigla: 'TOTAL', nome: 'Total', ...total }].map((l) => (
                    <tr key={l.sigla} className={l.sigla === 'TOTAL' ? 'linha-total' : ''}>
                      <td>{l.sigla === 'TOTAL' ? 'Total' : `${l.nome} (${l.sigla})`}</td>
                      <td>{l.emitidas}</td>
                      <td>{l.atendidas}</td>
                      <td>{l.abandonadas}</td>
                      <td>{l.descartadas}</td>
                      <td>{l.emAndamento}</td>
                      <td>{l.naFila}</td>
                      <td>{formatarMinutos(l.esperaMediaMin)}</td>
                      <td>{formatarMinutos(l.atendimentoMedioMin)}</td>
                      <td>{formatarMinutos(l.duracaoPrevistaMediaMin)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="auditoria-legenda">
              Abandonada = não compareceu após duas chamadas · Descartada = ficou na fila no fim do expediente ·
              TM previsto = média das durações sorteadas (SP 15±5 min, SG 5±3 min, SE 1 min em 95% / 5 min em 5%).
            </p>
          </section>

          {relatorio.porDia && (
            <section className="relatorio-secao">
              <h3>Evolução diária</h3>
              <div className="historico-tabela-scroll">
                <table className="historico-tabela">
                  <thead>
                    <tr>
                      <th scope="col">Dia</th>
                      <th scope="col">Emitidas</th>
                      <th scope="col">Atendidas</th>
                      <th scope="col">Abandonadas</th>
                      <th scope="col">Descartadas</th>
                      <th scope="col">Espera média</th>
                      <th scope="col">Atendimento médio</th>
                    </tr>
                  </thead>
                  <tbody>
                    {relatorio.porDia.map((d) => (
                      <tr key={d.dia}>
                        <td>{formatarReferencia(d.dia)}</td>
                        <td>{d.emitidas}</td>
                        <td>{d.atendidas}</td>
                        <td>{d.abandonadas}</td>
                        <td>{d.descartadas}</td>
                        <td>{formatarMinutos(d.esperaMediaMin)}</td>
                        <td>{formatarMinutos(d.atendimentoMedioMin)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {relatorio.porHora && relatorio.porHora.length > 0 && (
            <section className="relatorio-secao">
              <h3>Emissões por hora</h3>
              <div className="historico-tabela-scroll">
                <table className="historico-tabela">
                  <thead>
                    <tr>
                      <th scope="col">Hora</th>
                      <th scope="col">SP</th>
                      <th scope="col">SE</th>
                      <th scope="col">SG</th>
                      <th scope="col">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {relatorio.porHora.map((h) => (
                      <tr key={h.hora}>
                        <td>{h.hora}</td>
                        <td>{h.SP}</td>
                        <td>{h.SE}</td>
                        <td>{h.SG}</td>
                        <td><strong>{h.emitidas}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <TabelaOperadores titulo="Por atendente" rotulo="Atendente" linhas={relatorio.porAtendente} />
          <TabelaOperadores titulo="Por guichê" rotulo="Guichê" linhas={relatorio.porGuiche} />

          {relatorio.geradoEm && (
            <p className="auditoria-legenda">Gerado em {formatarDataHora(relatorio.geradoEm)}.</p>
          )}
        </>
      )}
    </div>
  );
}
