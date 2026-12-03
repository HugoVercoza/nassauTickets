
const jwt = require("jsonwebtoken");

function autenticarToken(req, res, next) {
  const cabecalho = req.headers.authorization;

  if (!cabecalho || !cabecalho.startsWith("Bearer ")) {
    return res.status(401).json({
      erro: "Token não fornecido.",
    });
  }

  const token = cabecalho.split(" ")[1];

  try {
    const usuario = jwt.verify(
      token,
      process.env.AUTH_TOKEN_SECRET
    );

    req.usuario = usuario;

    next();
  } catch (erro) {
    return res.status(401).json({
      erro: "Token inválido ou expirado.",
    });
  }
}

function autorizarPerfil(...perfisPermitidos) {
  return (req, res, next) => {
    if (!req.usuario || !perfisPermitidos.includes(req.usuario.tipo)) {
      return res.status(403).json({
        erro: "Você não tem permissão para acessar este recurso.",
      });
    }

    next();
  };
}

module.exports = {
  autenticarToken,
  autorizarPerfil,
};
