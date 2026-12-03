const mysql = require("mysql2/promise");
require("dotenv").config({
  path: require("path").resolve(__dirname, "../.env")
});

const conexao = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: Number(process.env.DB_PORT || 3306),
  // Datas gravadas e lidas em UTC: o frontend converte para o horário de Recife.
  // Assim os horários dos relatórios não mudam conforme o fuso do servidor MySQL.
  timezone: "Z",
  charset: "utf8mb4",
  connectTimeout: 5000,
});

module.exports = conexao;