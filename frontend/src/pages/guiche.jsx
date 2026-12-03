import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as service from '../services/atendimentoService';
import { anunciar, prepararAudio, textoChamada } from '../services/audioService';
import '../styles/guiche.css';

const ativos = ['CHAMADA', 'CHAMADA_NOVAMENTE', 'EM_ATENDIMENTO'];
const MAX_CHAMADAS = 2;

const ROTULOS_ESTADO = {
  EMITIDA: 'Emitida',
  AGUARDANDO: 'Aguardando',
  CHAMADA: 'Chamada (1ª chamada)',
  CHAMADA_NOVAMENTE: 'Chamada novamente (última chamada)',
  EM_ATENDIMENTO: 'Em atendimento',
  ATENDIDA: 'Atendida',
  NAO_COMPARECEU: 'Não compareceu',
};

function formatarHora(data) {
  if (!data) return '—';
  return new Date(data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export default function Guiche() {
  const [senhas, setSenhas] = useState([]);
  const [guiche, setGuiche] = useState('Guichê 01');
  const [rede, setRede] = useState({ tipo: 'loading', mensagem: 'Carregando fila...' });
  const [audio, setAudio] = useState('');
  const [falhaAudio, setFalhaAudio] = useState(null);
  const [falando, setFalando] = useState(false);
  const trava = useRef(false);
  const repetir = useRef(null);

  const atual = senhas.find((s) => s.guiche === guiche && ativos.includes(s.estado));

  async function tocar(senha) {
    setFalando(true);
    setFalhaAudio(null);
    setAudio(textoChamada(senha));
    try {
      await anunciar(senha);
    } catch (e) {
      setAudio(e.message);
      setFalhaAudio(senha);
    } finally {
      setFalando(false);
    }
  }

  async function executar(operacao, mensagem, som = false) {
    if (trava.current) return;
    trava.current = true;
    repetir.current = () => executar(operacao, mensagem, som);
    setRede({ tipo: 'loading', mensagem: 'Aguarde, comunicando com a API...' });
    let resultado;
    try {
      resultado = await operacao();
      // Uma mutação confirmada não é refeita se apenas o GET seguinte falhar.
      if (som && resultado) void tocar(resultado);
      repetir.current = () => executar(service.listarSenhas, 'Fila atualizada.');
      const lista = await service.listarSenhas();
      setSenhas(lista);
      setRede({ tipo: 'sucesso', mensagem });
    } catch (e) {
      setRede({ tipo: 'erro', mensagem: e.message });
    } finally {
      trava.current = false;
    }
  }

  useEffect(() => {
    executar(service.listarSenhas, 'Fila carregada com sucesso.');
  }, []);

  const bloqueado = rede.tipo === 'loading' || rede.tipo === 'erro' || falando;

  function mudar(acao, mensagem, som = false) {
    if (!atual) return;
    if (
      acao === 'ausente' &&
      !window.confirm(`Confirmar que a senha ${atual.numero} não compareceu após duas chamadas? Ela não poderá mais ser atendida.`)
    ) {
      return;
    }
    void prepararAudio().catch(() => {});
    const id = atual.id;
    executar(() => service.alterarEstado(id, acao, guiche), mensagem, som);
  }

  const tentativas = Number(atual?.tentativasChamada || 0);
  const podeChamarNovamente = atual?.estado === 'CHAMADA' && tentativas < MAX_CHAMADAS;
  const podeMarcarAusente = atual?.estado === 'CHAMADA_NOVAMENTE' && tentativas >= MAX_CHAMADAS;

  return (
    <div className="guiche-container">
      <h1>Terminal do Atendente</h1>

      <label>
        Guichê de atendimento{' '}
        <select value={guiche} disabled={bloqueado} onChange={(e) => setGuiche(e.target.value)}>
          {Array.from({ length: 10 }, (_, i) => `Guichê ${String(i + 1).padStart(2, '0')}`).map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </label>

      <div className={`rede-guiche ${rede.tipo}`} role={rede.tipo === 'erro' ? 'alert' : 'status'}>
        <strong>{rede.tipo === 'loading' ? 'Carregando' : rede.tipo === 'erro' ? 'Erro' : 'Sucesso'}: </strong>
        {rede.mensagem}
        {rede.tipo === 'erro' && <button onClick={() => repetir.current?.()}>Tentar novamente</button>}
      </div>

      <div className="botoes-atendimento">
        <button
          disabled={rede.tipo === 'loading' || falando}
          onClick={() => executar(service.listarSenhas, 'Fila atualizada.')}
        >
          Atualizar fila
        </button>
        <button
          disabled={falando}
          onClick={() => tocar({ tipo: 'SG', numero: 'SG001', guiche, tentativasChamada: 1 })}
        >
          Testar áudio
        </button>
        <Link to="/painel">Abrir painel</Link>
      </div>

      {audio && <p role="status">Áudio: {audio}</p>}
      {falhaAudio && (
        <button disabled={falando} onClick={() => tocar(falhaAudio)}>
          Reproduzir áudio novamente
        </button>
      )}

      <section className="senha-atual" aria-busy={rede.tipo === 'loading'}>
        <h2>Senha atual</h2>
        {atual ? (
          <>
            <div className="senha-destaque">{atual.numero}</div>
            <p>
              Tipo: {atual.tipo} · Estado: {ROTULOS_ESTADO[atual.estado] || atual.estado}
            </p>
            <p>
              {atual.guiche} · Chamadas: {tentativas} de {MAX_CHAMADAS}
            </p>
            <p>
              Última chamada às {formatarHora(atual.dataChamada)}
              {atual.estado === 'EM_ATENDIMENTO' && <> · Atendimento iniciado às {formatarHora(atual.dataInicioAtendimento)}</>}
            </p>
            {atual.estado === 'CHAMADA_NOVAMENTE' && (
              <strong>Última chamada — se o cliente não comparecer, registre o não comparecimento.</strong>
            )}
            <div className="botoes-atendimento">
              {['CHAMADA', 'CHAMADA_NOVAMENTE'].includes(atual.estado) && (
                <button disabled={bloqueado} onClick={() => mudar('iniciar', `Atendimento da senha ${atual.numero} iniciado.`)}>
                  Iniciar atendimento
                </button>
              )}
              {podeChamarNovamente && (
                <button disabled={bloqueado} onClick={() => mudar('repetir', 'Última chamada registrada.', true)}>
                  Chamar Novamente
                </button>
              )}
              {podeMarcarAusente && (
                <button
                  disabled={bloqueado}
                  onClick={() => mudar('ausente', `Senha ${atual.numero} registrada como não compareceu.`)}
                >
                  Marcar não compareceu
                </button>
              )}
              {atual.estado === 'EM_ATENDIMENTO' && (
                <button disabled={bloqueado} onClick={() => mudar('finalizar', `Atendimento da senha ${atual.numero} finalizado.`)}>
                  Finalizar atendimento
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <p>Nenhuma senha em atendimento neste guichê.</p>
            <button
              disabled={bloqueado}
              onClick={() => {
                void prepararAudio().catch(() => {});
                executar(() => service.chamarProxima(guiche), 'Senha chamada com sucesso.', true);
              }}
            >
              Chamar próxima senha
            </button>
          </>
        )}
      </section>

      <section className="fila">
        <h2>Fila de espera</h2>
        <p>Alternância SP → SE/SG. Entre não prioritárias, SE tem preferência sobre SG.</p>
        <div className="lista-fila">
          {senhas
            .filter((s) => s.estado === 'AGUARDANDO')
            .map((s) => (
              <div className="item-fila" key={s.id}>
                <strong>{s.numero}</strong>
                <span>Tipo: {s.tipo}</span>
                <span>{s.estado}</span>
              </div>
            ))}
        </div>
        {!senhas.some((s) => s.estado === 'AGUARDANDO') && <p>Nenhuma senha carregada na fila.</p>}
      </section>
    </div>
  );
}