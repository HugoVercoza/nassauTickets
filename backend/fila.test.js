const { test } = require('node:test');
const assert = require('node:assert/strict');
const { selecionarProximaSenha } = require('./utils/fila');

function senha(id, tipo, ordemChamada = 0, estado = 'AGUARDANDO', dataCriacao = '2026-11-26T10:00:00.000Z') {
  return { id, tipo, ordemChamada, estado, dataCriacao };
}

test('alterna SP -> SE -> SP -> SG respeitando a prioridade de SE sobre SG', () => {
  const fila = [senha('sg1', 'SG'), senha('se1', 'SE'), senha('sp1', 'SP'), senha('sp2', 'SP')];
  const chamadas = [];
  for (let ordem = 1; ordem <= 4; ordem++) {
    const proxima = selecionarProximaSenha(fila);
    assert.ok(proxima);
    chamadas.push(proxima.tipo);
    proxima.estado = 'CHAMADA';
    proxima.ordemChamada = ordem;
  }
  assert.deepEqual(chamadas, ['SP', 'SE', 'SP', 'SG']);
});

test('se a fila SP estiver vazia, atende SE e depois SG', () => {
  const fila = [senha('sg1', 'SG'), senha('se1', 'SE')];
  assert.equal(selecionarProximaSenha(fila).tipo, 'SE');
  fila[1].estado = 'CHAMADA'; fila[1].ordemChamada = 1;
  assert.equal(selecionarProximaSenha(fila).tipo, 'SG');
});

test('se a fila comum estiver vazia, continua atendendo SP', () => {
  const fila = [senha('sp1', 'SP'), senha('sp2', 'SP')];
  assert.equal(selecionarProximaSenha(fila).id, 'sp1');
  fila[0].estado = 'CHAMADA'; fila[0].ordemChamada = 1;
  assert.equal(selecionarProximaSenha(fila).id, 'sp2');
});

test('retorna null quando não há senhas aguardando', () => {
  assert.equal(selecionarProximaSenha([senha('sp1', 'SP', 1, 'ATENDIDA')]), null);
});

test('não considera chamadas anteriores sem ordemChamada como última seleção', () => {
  const fila = [senha('sp1', 'SP'), senha('se1', 'SE')];
  fila[0].dataChamada = '2026-11-26T12:00:00.000Z';
  assert.equal(selecionarProximaSenha(fila).tipo, 'SP');
});
