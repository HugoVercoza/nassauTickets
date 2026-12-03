// =============================================================
// Token de sessão assinado (HMAC-SHA256), sem dependências externas.
//
// Formato: <payload em base64url>.<assinatura em base64url>
// O payload guarda quem é o usuário (id_usu, nome, login, tipo) e a validade.
// Como o token é assinado, ele continua válido mesmo se o servidor reiniciar,
// e ninguém consegue trocar o "tipo" para GESTOR sem invalidar a assinatura.
//
// Middlewares:
//  - identificarUsuario: preenche req.usuario quando há token válido (não bloqueia)
//  - exigirAutenticacao: 401 quando não há token válido
//  - exigirPerfil("GESTOR"): 403 quando o perfil não tem permissão
// =============================================================
const crypto = require("crypto");

const SEGREDO_PADRAO = "nassauTickets-segredo-local-defina-AUTH_SECRET-no-env";
let avisoSegredoExibido = false;

function segredo() {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  if (!avisoSegredoExibido) {
    avisoSegredoExibido = true;
    console.warn("[auth] AUTH_SECRET não definido no .env — usando segredo padrão de desenvolvimento.");
  }
  return SEGREDO_PADRAO;
}

function validadeMs() {
  const horas = Number(process.env.AUTH_VALIDADE_HORAS || 12);
  return (Number.isFinite(horas) && horas > 0 ? horas : 12) * 60 * 60 * 1000;
}

function base64url(texto) {
  return Buffer.from(texto).toString("base64url");
}

function assinar(conteudo) {
  return crypto.createHmac("sha256", segredo()).update(conteudo).digest("base64url");
}

function gerarToken(usuario) {
  const payload = {
    id_usu: usuario.id_usu ?? null,
    nome: usuario.nome || "",
    login: usuario.login || "",
    tipo: String(usuario.tipo || "ATENDENTE").toUpperCase(),
    origem: usuario.origem || "mysql",
    exp: Date.now() + validadeMs(),
  };
  const corpo = base64url(JSON.stringify(payload));
  return `${corpo}.${assinar(corpo)}`;
}

function verificarToken(token) {
  if (!token || typeof token !== "string") return null;
  const partes = token.split(".");
  if (partes.length !== 2) return null;

  const [corpo, assinatura] = partes;
  const esperada = Buffer.from(assinar(corpo));
  const recebida = Buffer.from(assinatura);
  if (esperada.length !== recebida.length || !crypto.timingSafeEqual(esperada, recebida)) return null;

  try {
    const payload = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8"));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function extrairToken(req) {
  const cabecalho = req.get ? req.get("authorization") : req.headers?.authorization;
  if (!cabecalho) return null;
  const [esquema, valor] = String(cabecalho).split(" ");
  return /^bearer$/i.test(esquema) && valor ? valor.trim() : null;
}

function identificarUsuario(req, _res, next) {
  req.usuario = verificarToken(extrairToken(req));
  next();
}

function exigirAutenticacao(req, res, next) {
  if (req.usuario === undefined) req.usuario = verificarToken(extrairToken(req));
  if (!req.usuario) {
    const mensagem = "Sessão inválida ou expirada. Faça login novamente.";
    return res.status(401).json({ erro: mensagem, mensagem });
  }
  return next();
}

function exigirPerfil(...perfis) {
  const permitidos = perfis.map((p) => String(p).toUpperCase());
  return (req, res, next) => {
    if (!req.usuario || !permitidos.includes(String(req.usuario.tipo).toUpperCase())) {
      const mensagem = `Acesso negado. Esta funcionalidade é exclusiva do perfil ${permitidos.join(" ou ")}.`;
      return res.status(403).json({ erro: mensagem, mensagem });
    }
    return next();
  };
}

// Dados do usuário que ficam gravados na senha e nos eventos de auditoria
function resumoUsuario(usuario) {
  if (!usuario) return null;
  return {
    id_usu: usuario.id_usu ?? null,
    nome: usuario.nome || usuario.login || "Usuário",
    login: usuario.login || "",
    origem: usuario.origem || "mysql",
  };
}

module.exports = {
  gerarToken,
  verificarToken,
  extrairToken,
  identificarUsuario,
  exigirAutenticacao,
  exigirPerfil,
  resumoUsuario,
};
