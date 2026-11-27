/**
 * Seleciona a próxima senha conforme a RN01:
 * SP -> SE/SG -> SP -> SE/SG.
 * Dentro do grupo comum, SE tem preferência sobre SG.
 * Se o grupo esperado estiver vazio, atende o outro grupo disponível.
 */
function selecionarProximaSenha(senhas) {
  const aguardando = senhas
    .filter((senha) => senha.estado === 'AGUARDANDO')
    .slice()
    .sort((a, b) => {
      const dataA = new Date(a.dataCriacao || 0).getTime();
      const dataB = new Date(b.dataCriacao || 0).getTime();
      return dataA - dataB;
    });

  if (aguardando.length === 0) return null;

  const ultimaChamada = senhas
    .filter((senha) => Number.isFinite(Number(senha.ordemChamada)) && Number(senha.ordemChamada) > 0)
    .sort((a, b) => Number(b.ordemChamada) - Number(a.ordemChamada))[0];

  // No primeiro atendimento, começa pelas prioritárias.
  const grupoPreferido = !ultimaChamada || ultimaChamada.tipo !== 'SP' ? 'SP' : 'COMUM';

  const prioridade = (tipo) => aguardando.find((senha) => senha.tipo === tipo) || null;
  const proximaSP = prioridade('SP');
  const proximaComum = prioridade('SE') || prioridade('SG');

  if (grupoPreferido === 'SP') return proximaSP || proximaComum;
  return proximaComum || proximaSP;
}

module.exports = { selecionarProximaSenha };
