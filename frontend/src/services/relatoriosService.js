// Consultas da parte de Relatórios e Auditoria (somente perfil GESTOR).
import { request } from './httpClient';

function montarQuery(parametros) {
  const query = new URLSearchParams();
  Object.entries(parametros).forEach(([chave, valor]) => {
    if (valor !== undefined && valor !== null && valor !== '') query.set(chave, valor);
  });
  const texto = query.toString();
  return texto ? `?${texto}` : '';
}

// Relatório detalhado + auditoria: senhas emitidas entre "inicio" e "fim" (AAAA-MM-DD)
export function buscarSenhasDetalhadas({ inicio, fim, tipo, estado, resultado, busca } = {}) {
  return request(`/relatorios/senhas${montarQuery({ inicio, fim, tipo, estado, resultado, busca })}`);
}

// Relatório diário (data = AAAA-MM-DD) ou mensal (mes = AAAA-MM)
export function buscarRelatorio({ periodo, data, mes }) {
  return request(`/relatorios${montarQuery({ periodo, data, mes })}`);
}
