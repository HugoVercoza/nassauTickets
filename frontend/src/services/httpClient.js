const origemPadrao = `${window.location.protocol}//${window.location.hostname}:3000`;
const urlConfigurada = (import.meta.env.VITE_API_URL || origemPadrao).replace(/\/$/, '');
const baseURL = urlConfigurada.endsWith('/api') ? urlConfigurada : `${urlConfigurada}/api`;

// Token salvo no login (sessao.token). Enviado em todas as requisições para que o
// backend saiba quem é o atendente/gestor (401 sem login, 403 sem permissão).
export function tokenDaSessao() {
  try {
    const sessao = JSON.parse(localStorage.getItem('sessao') || 'null');
    return sessao?.token || localStorage.getItem('token') || null;
  } catch {
    return localStorage.getItem('token') || null;
  }
}

export function cabecalhoAutorizacao() {
  const token = tokenDaSessao();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function request(caminho, { method = 'GET', body } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  const rota = caminho.startsWith('/') ? caminho : `/${caminho}`;

  try {
    const resposta = await fetch(`${baseURL}${rota}`, {
      method,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...cabecalhoAutorizacao() },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    const texto = await resposta.text();
    let dados = {};
    try {
      dados = texto ? JSON.parse(texto) : {};
    } catch {
      dados = {};
    }

    if (!resposta.ok) {
      const erro = new Error(dados.erro || dados.mensagem || dados.message || `Erro HTTP ${resposta.status}`);
      erro.status = resposta.status;
      throw erro;
    }

    return dados;
  } catch (erro) {
    if (erro.name === 'AbortError') throw new Error('A API demorou para responder. Tente novamente.');
    if (erro instanceof TypeError) throw new Error('Falha de conexão. Verifique se o backend está ligado.');
    throw erro;
  } finally {
    clearTimeout(timeout);
  }
}