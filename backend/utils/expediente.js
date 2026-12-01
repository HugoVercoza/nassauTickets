const HORA_ABERTURA = 7;
const HORA_ENCERRAMENTO = 17;

function horaRecife(data = new Date()) {
  // hourCycle "h23" evita que a meia-noite seja retornada como "24" em alguns ambientes
  return Number(
    new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Recife",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(data)
  );
}

function dentroDoExpedienteServidor(data = new Date()) {
  if (process.env.IGNORAR_EXPEDIENTE === "true") {
    return true;
  }

  const hora = horaRecife(data);
  return hora >= HORA_ABERTURA && hora < HORA_ENCERRAMENTO;
}

// RN06: depois das 17h as senhas que ainda estão na fila devem ser descartadas.
function expedienteEncerradoServidor(data = new Date()) {
  if (process.env.IGNORAR_EXPEDIENTE === "true") {
    return false;
  }

  return horaRecife(data) >= HORA_ENCERRAMENTO;
}

module.exports = {
  HORA_ABERTURA,
  HORA_ENCERRAMENTO,
  horaRecife,
  dentroDoExpedienteServidor,
  expedienteEncerradoServidor,
};
