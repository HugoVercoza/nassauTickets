// Auditoria (UC10 / RNF06): para cada senha mostra atendente, guichê e o horário
// de cada etapa. "Ver eventos" abre a trilha completa de mudanças de estado.
import { Fragment, useState } from 'react';
import {
  formatarData,
  formatarHora,
  formatarDataHora,
  formatarMinutos,
  tempoEspera,
  tempoAtendimento,
  textoEstado,
  resultadoSenha,
  ROTULOS_RESULTADO,
} from '../utils/relatorios';
import '../styles/relatorios.css';

const ROTULOS_MOTIVO = {
  DUAS_CHAMADAS_SEM_COMPARECIMENTO: 'Duas chamadas sem comparecimento',
  DESCARTADA_FIM_EXPEDIENTE: 'Descartada no fim do expediente',
};

function hora(iso) {
  return formatarHora(iso, true);
}

export default function TabelaAuditoria({ atendimentos }) {
  const [aberta, setAberta] = useState(null);

  if (atendimentos.length === 0) {
    return <p className="historico-vazio">Nenhum atendimento encontrado.</p>;
  }

  return (
    <div className="historico-tabela-scroll">
      <table className="historico-tabela tabela-auditoria">
        <thead>
          <tr>
            <th scope="col">Senha</th>
            <th scope="col">Tipo</th>
            <th scope="col">Data</th>
            <th scope="col">Emissão</th>
            <th scope="col">1ª chamada</th>
            <th scope="col">2ª chamada</th>
            <th scope="col">Início</th>
            <th scope="col">Finalização</th>
            <th scope="col">Espera</th>
            <th scope="col">Atendimento</th>
            <th scope="col">Guichê</th>
            <th scope="col">Atendente</th>
            <th scope="col">Resultado</th>
            <th scope="col">Eventos</th>
          </tr>
        </thead>
        <tbody>
          {atendimentos.map((senha) => {
            const resultado = senha.resultado || resultadoSenha(senha);
            const eventos = senha.historicoEstados || [];
            const expandida = aberta === senha.id;
            return (
              <Fragment key={senha.id}>
                <tr>
                  <td><strong>{senha.numero}</strong></td>
                  <td>{senha.tipo}</td>
                  <td>{formatarData(senha.dataCriacao)}</td>
                  <td>{hora(senha.dataCriacao)}</td>
                  <td>{hora(senha.dataPrimeiraChamada)}</td>
                  <td>{hora(senha.dataSegundaChamada)}</td>
                  <td>{hora(senha.dataInicioAtendimento)}</td>
                  <td>{hora(senha.dataFinalizacao)}</td>
                  <td>{formatarMinutos(tempoEspera(senha))}</td>
                  <td>{formatarMinutos(tempoAtendimento(senha))}</td>
                  <td>{senha.guiche || '-'}</td>
                  <td>{senha.atendente?.nome || '-'}</td>
                  <td>
                    <span className={`etiqueta etiqueta-${resultado}`}>
                      {ROTULOS_RESULTADO[resultado] || textoEstado(senha.estado)}
                    </span>
                  </td>
                  <td>
                    {eventos.length > 0 ? (
                      <button
                        type="button"
                        className="btn-eventos"
                        aria-expanded={expandida}
                        onClick={() => setAberta(expandida ? null : senha.id)}
                      >
                        {expandida ? 'Ocultar' : `Ver (${eventos.length})`}
                      </button>
                    ) : (
                      '-'
                    )}
                  </td>
                </tr>
                {expandida && (
                  <tr className="linha-eventos">
                    <td colSpan={14}>
                      <ol className="lista-eventos">
                        {eventos.map((evento, indice) => (
                          <li key={`${evento.estado}-${evento.horario}-${indice}`}>
                            <span className="evento-horario">{formatarDataHora(evento.horario)}</span>
                            <span>
                              {evento.estadoAnterior ? `${textoEstado(evento.estadoAnterior)} → ` : ''}
                              <strong>{textoEstado(evento.estado)}</strong>
                            </span>
                            {evento.guiche && <span>{evento.guiche}</span>}
                            <span>{evento.usuario?.nome ? `por ${evento.usuario.nome}` : 'pelo sistema'}</span>
                            {evento.motivo && <span className="evento-motivo">{ROTULOS_MOTIVO[evento.motivo] || evento.motivo}</span>}
                          </li>
                        ))}
                      </ol>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>

      <p className="auditoria-legenda">
        "-" = etapa que não aconteceu (ex.: senha atendida na 1ª chamada não tem 2ª chamada).
        Espera = emissão até a 1ª chamada · Atendimento = início até a finalização.
      </p>
    </div>
  );
}
