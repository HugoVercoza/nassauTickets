// Dashboard com os mesmos dados (e as mesmas regras de cálculo) do Histórico.
// Recebe as senhas já carregadas do backend pela página de Histórico.
import { useEffect, useState } from "react";
import GraficoRosca from "./GraficoRosca.jsx";
import GraficoBarra from "./GraficoBarra.jsx";
import { resumir, formatarMinutos, formatarReferencia } from "../utils/relatorios";
import "../styles/ModalDashboard.css";

export default function ModalDashboard({ onClose, senhas = [], periodo }) {
  const [filtroTipo, setFiltroTipo] = useState("TODOS");

  // Fecha com a tecla Esc (acessibilidade)
  useEffect(() => {
    const aoTeclar = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [onClose]);

  const senhasFiltradas =
    filtroTipo === "TODOS" ? senhas : senhas.filter((senha) => senha.tipo === filtroTipo);

  const r = resumir(senhasFiltradas);

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="titulo-dashboard">
      <div className="modal-content">
        <button className="btn-fechar" onClick={onClose} aria-label="Fechar dashboard">
          X Fechar
        </button>

        <div className="dashboard-header">
          <div>
            <h2 id="titulo-dashboard">📊 Dashboard</h2>
            {periodo && (
              <p className="dashboard-periodo">
                Período: {formatarReferencia(periodo.inicio)}
                {periodo.fim && periodo.fim !== periodo.inicio ? ` a ${formatarReferencia(periodo.fim)}` : ""}
              </p>
            )}
          </div>
          <div className="filtro-container">
            <label htmlFor="filtro">Filtrar por:</label>
            <select id="filtro" value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)}>
              <option value="TODOS">Todos os Tipos</option>
              <option value="SP">Prioritária (SP)</option>
              <option value="SE">Exames (SE)</option>
              <option value="SG">Geral (SG)</option>
            </select>
          </div>
        </div>

        <div className="cards-container">
          <div className="card card-total">
            <h3>Total</h3>
            <p>{r.emitidas}</p>
          </div>
          <div className="card card-aguardando">
            <h3>Na fila</h3>
            <p>{r.naFila}</p>
          </div>
          <div className="card card-atendimento">
            <h3>Em Atendimento</h3>
            <p>{r.emAndamento}</p>
          </div>
          <div className="card card-finalizado">
            <h3>Atendidas</h3>
            <p>{r.atendidas}</p>
          </div>
          <div className="card card-desistencia">
            <h3>Abandonadas</h3>
            <p>{r.abandonadas}</p>
          </div>
          <div className="card card-desistencia">
            <h3>Descartadas</h3>
            <p>{r.descartadas}</p>
          </div>
          <div className="card card-tempo-espera">
            <h3>Espera Média</h3>
            <p>{formatarMinutos(r.esperaMediaMin)}</p>
          </div>
          <div className="card card-tempo-atendimento">
            <h3>Atend. Médio</h3>
            <p>{formatarMinutos(r.atendimentoMedioMin)}</p>
          </div>

          <hr className="dashboard-divider" />

          <div className="graficos-wrapper">
            <GraficoRosca
              aguardando={r.naFila}
              emAtendimento={r.emAndamento}
              atendidas={r.atendidas}
              naoCompareceu={r.abandonadas}
              descartadas={r.descartadas}
            />
            <GraficoBarra senhas={senhasFiltradas} filtroTipo={filtroTipo} />
          </div>
        </div>
      </div>
    </div>
  );
}
