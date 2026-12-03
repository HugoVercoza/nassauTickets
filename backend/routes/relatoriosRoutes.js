const express = require("express");
const { exigirAutenticacao, exigirPerfil } = require("../utils/auth");
const { criarRelatoriosController } = require("../controllers/relatoriosController");

// Todas as rotas de relatório exigem login (401) e perfil GESTOR (403)
function criarRelatoriosRoutes(dependencias) {
  const router = express.Router();
  const controller = criarRelatoriosController(dependencias);

  router.use(exigirAutenticacao, exigirPerfil("GESTOR"));
  router.get("/", controller.relatorioPeriodo);
  router.get("/senhas", controller.senhasDetalhadas);
  router.get("/status", controller.status);

  return router;
}

module.exports = { criarRelatoriosRoutes };
