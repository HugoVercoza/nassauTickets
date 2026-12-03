import { useState } from 'react';
import { Link } from 'react-router-dom';
import '../styles/MenuNavegacao.css';
import Botao from './botao';


export default function MenuNavegacao({sessao,encerrarSessao}) {
  const [menuAberto, setMenuAberto] = useState(false);
  // Histórico/relatórios e cadastros são exclusivos do perfil GESTOR
  const ehGestor = (sessao?.tipo || sessao?.usuario?.tipo) === 'GESTOR';

  const toggleMenu = () => {
    setMenuAberto(!menuAberto);
  };

  return (
    <>
      <button className="menu-btn-hamburguer" onClick={toggleMenu}>
        <div className={`tracinho ${menuAberto ? 'animar' : ''}`}></div>
        <div className={`tracinho ${menuAberto ? 'animar' : ''}`}></div>
        <div className={`tracinho ${menuAberto ? 'animar' : ''}`}></div>
      </button>

      <div 
        className={`menu-overlay ${menuAberto ? 'visivel' : ''}`} 
        onClick={toggleMenu}
      ></div>

      <nav className={`menu-lateral ${menuAberto ? 'aberto' : ''}`}>
        <div className="menu-cabecalho">
          <h2>Navegação</h2>
          <button className="menu-btn-fechar" onClick={toggleMenu}>X</button>
        </div>

        <ul className="menu-lista">
          <li>
            <Link to="/" onClick={toggleMenu}>🏠 Início</Link>
          </li>
          <li>
            <Link to="/emissao" onClick={toggleMenu}>🎫 Emissão de Senhas</Link>
          </li>
          <li>
            <Link to="/login" onClick={toggleMenu}>🔑 Login</Link>
          </li>
          <li>
            <Link to="/painel" onClick={toggleMenu} >📺 Painel (TV)</Link>
          </li>
          {sessao &&(
            <>
            <li>
            <Link to="/guiche" onClick={toggleMenu}>👩‍💻 Guichê de Atendimento</Link>
          </li>
          {ehGestor && (
            <>
              <li>
                <Link to="/historico" onClick={toggleMenu}>📊 Histórico / Relatórios</Link>
              </li>
              <li>
                <Link to="/adm" onClick={toggleMenu}>👩‍💼 Gestor</Link>
              </li>
            </>
          )}
          <li><Botao onClick={encerrarSessao}texto="sair"></Botao>
          </li></>)}
        </ul>
      </nav>
    </>
  );
}