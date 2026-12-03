import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { media, tempoEspera, tempoAtendimento } from '../utils/relatorios';
import '../styles/Graficos.css';

const NOMES = { SP: 'Prioritária', SE: 'Exames', SG: 'Geral' };

// Espera = emissão -> 1ª chamada | Atendimento = início -> finalização (só atendidas)
function linhaDoTipo(senhas, tipo) {
  const doTipo = senhas.filter((s) => s.tipo === tipo);
  return {
    nome: NOMES[tipo] || tipo,
    Espera: media(doTipo.map(tempoEspera)) ?? 0,
    Atendimento: media(doTipo.map(tempoAtendimento)) ?? 0,
  };
}

export default function GraficoBarra({ senhas, filtroTipo }) {
  const tipos = filtroTipo === 'TODOS' ? ['SP', 'SE', 'SG'] : [filtroTipo];
  const dadosGrafico = tipos.map((tipo) => linhaDoTipo(senhas, tipo));

  return (
    <div className="grafico-box">
      <h3 className="grafico-titulo">Tempo Médio por Fila (min)</h3>
      <div className="grafico-container-interno">
        <ResponsiveContainer>
          <BarChart data={dadosGrafico} margin={{ top: 10, right: 10, left: -20, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="nome" />
            <YAxis />
            <Tooltip cursor={{ fill: 'transparent' }} formatter={(valor) => `${valor} min`} />
            <Legend wrapperStyle={{ paddingTop: '10px' }} />

            <Bar dataKey="Espera" fill="#8e44ad" radius={[4, 4, 0, 0]} maxBarSize={40} />
            <Bar dataKey="Atendimento" fill="#16a085" radius={[4, 4, 0, 0]} maxBarSize={40} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
