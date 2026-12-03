// Histórico, Auditoria e Relatórios (Pessoa 5) — somente perfil GESTOR.
// Os dados vêm do backend (MySQL), então qualquer computador vê as mesmas senhas.
// Se o backend cair, a tela continua mostrando o cache local (contingência).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ModalDashboard from '../components/ModalDashboard';
import TabelaAuditoria from '../components/TabelaAuditoria';
import Relatorios from '../components/Relatorios';
import { buscarSenhasDetalhadas } from '../services/relatoriosService';
import {
  hojeLocal,
  formatarData,
  formatarHora,
  textoEstado,
  senhasLocaisDoPeriodo,
  baixarCSV,
  linhasAuditoriaCSV,
  ROTULOS_RESULTADO,
} from '../utils/relatorios';
import '../styles/historico.css';
import '../styles/relatorios.css';

const ATUALIZACAO_AUTOMATICA_MS = 30000;

export default function Historico() {
  const navegar = useNavigate();
  const [modalAberto, setModalAberto] = useState(false);
  const [aba, setAba] = useState('historico'); // 'historico' | 'auditoria' | 'relatorios'

  const [senhas, setSenhas] = useState([]);
  const [origem, setOrigem] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [semAcesso, setSemAcesso] = useState(null); // 401 ou 403
  const [ultimaAtualizacao, setUltimaAtualizacao] = useState(null);
  const [versaoRelatorio, setVersaoRelatorio] = useState(0);

  const [busca, setBusca] = useState('');
  const [tipo, setTipo] = useState('');
  const [estado, setEstado] = useState('');
  const [resultado, setResultado] = useState('');
  const [dataInicial, setDataInicial] = useState(hojeLocal);
  const [dataFinal, setDataFinal] = useState(hojeLocal);

  const tratarErroAcesso = useCallback((e) => {
    setSemAcesso(e.status);
    setErro(e.message);
  }, []);

  const carregar = useCallback(
    async ({ silencioso = false } = {}) => {
      if (dataFinal < dataInicial) {
        setErro('A data final não pode ser anterior à data inicial.');
        return;
      }
      if (!silencioso) setCarregando(true);
      try {
        const resposta = await buscarSenhasDetalhadas({ inicio: dataInicial, fim: dataFinal });
        setSenhas(resposta.senhas || []);
        setOrigem(resposta.origem);
        setErro('');
        setSemAcesso(null);
      } catch (e) {
        if (e.status === 401 || e.status === 403) {
          tratarErroAcesso(e);
          setSenhas([]);
        } else if (e.status === 400) {
          setErro(e.message);
        } else {
          // Contingência (RF24): backend fora do ar -> mostra o cache deste navegador
          setSenhas(senhasLocaisDoPeriodo(dataInicial, dataFinal));
          setOrigem('local');
          setErro('');
        }
      } finally {
        setUltimaAtualizacao(new Date());
        setCarregando(false);
      }
    },
    [dataInicial, dataFinal, tratarErroAcesso]
  );

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Atualização automática enquanto a aba do navegador estiver visível
  useEffect(() => {
    if (semAcesso) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') carregar({ silencioso: true });
    }, ATUALIZACAO_AUTOMATICA_MS);
    return () => clearInterval(timer);
  }, [carregar, semAcesso]);

  const senhasFiltradas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return senhas.filter((s) => {
      const texto = `${s.id} ${s.numero} ${s.guiche || ''} ${s.atendente?.nome || ''}`.toLowerCase();
      return (
        (!termo || texto.includes(termo)) &&
        (!tipo || s.tipo === tipo) &&
        (!estado || s.estado === estado) &&
        (!resultado || s.resultado === resultado)
      );
    });
  }, [senhas, busca, tipo, estado, resultado]);

  function limparFiltros() {
    setBusca('');
    setTipo('');
    setEstado('');
    setResultado('');
    setDataInicial(hojeLocal());
    setDataFinal(hojeLocal());
  }

  function atualizarDados() {
    carregar();
    setVersaoRelatorio((v) => v + 1);
  }

  function exportarAuditoria() {
    const { cabecalho, linhas } = linhasAuditoriaCSV(senhasFiltradas);
    baixarCSV(`auditoria-${dataInicial}_a_${dataFinal}.csv`, cabecalho, linhas);
  }

  function irParaLogin() {
    localStorage.removeItem('sessao');
    localStorage.removeItem('token');
    navegar('/login', { replace: true });
    window.location.reload();
  }

  if (semAcesso) {
    return (
      <div className="historico-container">
        <h1 className="historico-titulo">Histórico de Atendimentos</h1>
        <div className="aviso-erro" role="alert">
          <p><strong>{semAcesso === 401 ? '401 — Login necessário' : '403 — Acesso negado'}</strong></p>
          <p>{erro}</p>
          {semAcesso === 401 ? (
            <button type="button" className="btn-abrir-dashboard" onClick={irParaLogin}>
              Fazer login novamente
            </button>
          ) : (
            <button type="button" className="btn-abrir-dashboard" onClick={() => navegar('/guiche')}>
              Voltar para o Guichê
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="historico-container">
      <div className="historico-cabecalho">
        <div>
          <h1 className="historico-titulo">Histórico de Atendimentos</h1>
          <p className="historico-descricao">
            Consulte as senhas, a auditoria e os relatórios do sistema.
            {ultimaAtualizacao && (
              <span className="historico-atualizacao"> Atualizado às {formatarHora(ultimaAtualizacao, true)}.</span>
            )}
          </p>
        </div>

        <div className="historico-acoes no-print">
          <button className="btn-limpar-filtros" type="button" onClick={atualizarDados} disabled={carregando}>
            🔄 Atualizar dados
          </button>
          <button className="btn-abrir-dashboard" type="button" onClick={() => setModalAberto(true)}>
            Visualizar Dashboard
          </button>
        </div>
      </div>

      {origem === 'local' && (
        <p className="aviso-contingencia" role="status">
          Servidor indisponível: exibindo os dados salvos neste navegador (podem estar desatualizados).
        </p>
      )}
      {origem === 'contingencia' && (
        <p className="aviso-contingencia" role="status">
          Banco de dados indisponível: exibindo a contingência do servidor (arquivo JSON). As senhas serão
          gravadas no MySQL assim que ele voltar.
        </p>
      )}
      {erro && <p className="aviso-erro" role="alert">{erro}</p>}

      <div className="abas no-print" role="tablist">
        {[
          ['historico', '📋 Histórico'],
          ['auditoria', '🔍 Auditoria'],
          ['relatorios', '📈 Relatórios'],
        ].map(([chave, rotulo]) => (
          <button
            key={chave}
            type="button"
            role="tab"
            aria-selected={aba === chave}
            className={aba === chave ? 'aba ativa' : 'aba'}
            onClick={() => setAba(chave)}
          >
            {rotulo}
          </button>
        ))}
      </div>

      {/* Os filtros servem para Histórico e Auditoria. Relatórios tem o próprio filtro (dia ou mês). */}
      {aba !== 'relatorios' && (
        <div className="historico-filtros no-print">
          <input
            type="text"
            aria-label="Buscar por senha, guichê ou atendente"
            placeholder="Buscar por senha, guichê ou atendente"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />

          <select aria-label="Tipo de senha" value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">Todos os tipos</option>
            <option value="SP">Prioritária (SP)</option>
            <option value="SE">Exame (SE)</option>
            <option value="SG">Geral (SG)</option>
          </select>

          <select aria-label="Estado da senha" value={estado} onChange={(e) => setEstado(e.target.value)}>
            <option value="">Todos os estados</option>
            {['AGUARDANDO', 'CHAMADA', 'CHAMADA_NOVAMENTE', 'EM_ATENDIMENTO', 'ATENDIDA', 'NAO_COMPARECEU'].map((e) => (
              <option key={e} value={e}>{textoEstado(e)}</option>
            ))}
          </select>

          <select aria-label="Resultado" value={resultado} onChange={(e) => setResultado(e.target.value)}>
            <option value="">Todos os resultados</option>
            {Object.entries(ROTULOS_RESULTADO).map(([valor, rotulo]) => (
              <option key={valor} value={valor}>{rotulo}</option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Data inicial"
            title="Data inicial"
            value={dataInicial}
            max={dataFinal}
            onChange={(e) => e.target.value && setDataInicial(e.target.value)}
          />

          <input
            type="date"
            aria-label="Data final"
            title="Data final"
            value={dataFinal}
            min={dataInicial}
            onChange={(e) => e.target.value && setDataFinal(e.target.value)}
          />

          <button className="btn-limpar-filtros" type="button" onClick={limparFiltros}>
            Limpar filtros
          </button>
        </div>
      )}

      <div className="historico-tabela-container">
        {aba !== 'relatorios' && (
          <div className="historico-contagem">
            <span>
              {carregando ? 'Carregando...' : `${senhasFiltradas.length} senha(s) encontrada(s)`}
            </span>
            {aba === 'auditoria' && (
              <button
                type="button"
                className="btn-limpar-filtros no-print"
                onClick={exportarAuditoria}
                disabled={senhasFiltradas.length === 0}
              >
                ⬇️ Exportar CSV
              </button>
            )}
          </div>
        )}

        {aba === 'historico' &&
          (senhasFiltradas.length === 0 ? (
            <p className="historico-vazio">{carregando ? 'Carregando...' : 'Nenhum atendimento encontrado.'}</p>
          ) : (
            <div className="historico-tabela-scroll">
              <table className="historico-tabela">
                <thead>
                  <tr>
                    <th scope="col">Senha</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Guichê</th>
                    <th scope="col">Atendente</th>
                    <th scope="col">Data</th>
                    <th scope="col">Emissão</th>
                    <th scope="col">1ª chamada</th>
                    <th scope="col">Finalização</th>
                  </tr>
                </thead>
                <tbody>
                  {senhasFiltradas.map((item) => (
                    <tr key={item.id}>
                      <td><strong>{item.numero || '-'}</strong></td>
                      <td>{item.tipo || '-'}</td>
                      <td>
                        <span className={`etiqueta etiqueta-${item.estado}`}>{textoEstado(item.estado)}</span>
                      </td>
                      <td>{item.guiche || '-'}</td>
                      <td>{item.atendente?.nome || '-'}</td>
                      <td>{formatarData(item.dataCriacao)}</td>
                      <td>{formatarHora(item.dataCriacao)}</td>
                      <td>{formatarHora(item.dataPrimeiraChamada)}</td>
                      <td>{formatarHora(item.dataFinalizacao)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

        {aba === 'auditoria' && <TabelaAuditoria atendimentos={senhasFiltradas} />}

        {aba === 'relatorios' && <Relatorios versao={versaoRelatorio} onErroAcesso={tratarErroAcesso} />}
      </div>

      {modalAberto && (
        <ModalDashboard
          onClose={() => setModalAberto(false)}
          senhas={senhasFiltradas}
          periodo={{ inicio: dataInicial, fim: dataFinal }}
        />
      )}
    </div>
  );
}
