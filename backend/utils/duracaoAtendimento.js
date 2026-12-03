// =============================================================
// Variações aleatórias da duração do atendimento (tempo médio - TM)
//
//  SP: TM de 15 min, variando aleatoriamente 5 min para mais ou para menos
//      com a mesma probabilidade  -> entre 10 e 20 min
//  SG: TM de 5 min, variando aleatoriamente 3 min para mais ou para menos
//      -> entre 2 e 8 min
//  SE: 1 min em 95% dos atendimentos e 5 min nos outros 5%
//
// A duração prevista é sorteada quando o atendimento começa e fica gravada
// na senha (duracaoPrevistaMin / duracao_prevista_min). Os relatórios
// comparam esse tempo previsto com o tempo real medido no guichê.
// =============================================================

const REGRAS_DURACAO = {
  SP: { media: 15, variacao: 5 },
  SG: { media: 5, variacao: 3 },
  SE: { curta: 1, longa: 5, probabilidadeLonga: 0.05 },
};

// "aleatorio" pode ser trocado nos testes por uma função previsível
function sortearDuracaoPrevista(tipo, aleatorio = Math.random) {
  if (tipo === "SE") {
    const regra = REGRAS_DURACAO.SE;
    return aleatorio() < regra.probabilidadeLonga ? regra.longa : regra.curta;
  }

  const regra = REGRAS_DURACAO[tipo];
  if (!regra) return null;

  // Inteiro uniforme entre -variacao e +variacao (inclusive)
  const deslocamento = Math.floor(aleatorio() * (2 * regra.variacao + 1)) - regra.variacao;
  return regra.media + Math.max(-regra.variacao, Math.min(regra.variacao, deslocamento));
}

module.exports = { REGRAS_DURACAO, sortearDuracaoPrevista };
