// Telas de estado. Fora da moldura (sessão não pronta): carregando, sem acesso, empresa
// suspensa, escolher empresa, erro. Dentro da moldura: sem permissão, não encontrada, em
// construção e perfil sem telas.
import { useState } from "react";
import { Compass, Hammer, KeyRound, Lock } from "lucide-react";
import { useAutenticacao } from "../autenticacao";
import { Botao, BotaoLink } from "../componentes/Botao";
import { Carregando } from "../componentes/Carregando";
import { EstadoVazio } from "../componentes/EstadoVazio";
import { Pagina } from "../componentes/Pagina";
import { TelaCheia } from "../componentes/TelaCheia";
import { MARCA_PADRAO } from "../tema/tema";
import { useControleDaSessao, useSessao, type EstadoDaSessao } from "./Sessao";
import { SeletorDeEmpresa } from "./SeletorDeEmpresa";

const PLATAFORMA = MARCA_PADRAO.nomeExibicao;

export function BotaoSair() {
  const { sair } = useAutenticacao();
  const [saindo, setSaindo] = useState(false);
  return (
    <Botao
      variante="secundario"
      ocupado={saindo}
      onClick={() => {
        setSaindo(true);
        void sair().finally(() => setSaindo(false));
      }}
    >
      Sair
    </Botao>
  );
}

/** Lista para trocar de empresa, quando há outra além da que está bloqueada. */
function OutrasEmpresas() {
  const { vinculos, empresaAtual, trocarEmpresa } = useControleDaSessao();
  if (vinculos.length < 2) return null;
  return (
    <div className="app-tela-cheia-secao">
      <h2 className="app-subtitulo">Entrar em outra empresa</h2>
      <SeletorDeEmpresa vinculos={vinculos} atual={empresaAtual} aoEscolher={trocarEmpresa} />
    </div>
  );
}

/** A tela de cada estado da sessão que não é "pronta". */
export function TelaDoEstado({ estado }: { estado: Exclude<EstadoDaSessao, { tipo: "pronta" }> }) {
  const { tentarDeNovo, trocarEmpresa, empresaAtual, entrada } = useControleDaSessao();
  const atalho =
    entrada === "estado_com_plataforma" ? (
      <BotaoLink para="/plataforma" variante="secundario">
        Abrir a plataforma
      </BotaoLink>
    ) : null;
  switch (estado.tipo) {
    case "carregando":
      return <Carregando cheio rotulo="Abrindo o painel…" />;
    case "sem_acesso":
      return (
        <TelaCheia
          marca={PLATAFORMA}
          titulo="Você ainda não tem acesso"
          texto="Peça um convite ao administrador da sua empresa. Quando ele enviar, entre de novo com o mesmo e-mail."
          acoes={
            <>
              <Botao variante="primario" onClick={tentarDeNovo}>
                Já recebi o convite
              </Botao>
              {atalho}
              <BotaoSair />
            </>
          }
        >
          <OutrasEmpresas />
        </TelaCheia>
      );
    case "empresa_suspensa":
      return (
        <TelaCheia
          marca={PLATAFORMA}
          titulo="O acesso desta empresa está suspenso"
          texto="Enquanto a suspensão durar, ninguém da empresa consegue usar o painel. Os dados continuam guardados. Fale com o responsável pela empresa."
          acoes={
            <>
              <Botao variante="primario" onClick={tentarDeNovo}>
                Tentar de novo
              </Botao>
              {atalho}
              <BotaoSair />
            </>
          }
        >
          <OutrasEmpresas />
        </TelaCheia>
      );
    case "escolher_empresa":
      return (
        <TelaCheia
          marca={PLATAFORMA}
          titulo="Em qual empresa você vai trabalhar?"
          texto="Você faz parte de mais de uma. Dá para trocar depois, no menu."
          acoes={<BotaoSair />}
        >
          <SeletorDeEmpresa vinculos={estado.vinculos} atual={empresaAtual} aoEscolher={trocarEmpresa} />
        </TelaCheia>
      );
    case "erro":
      return (
        <TelaCheia
          marca={PLATAFORMA}
          titulo="Não foi possível abrir o painel"
          texto="Confira a sua conexão e tente de novo."
          acoes={
            <>
              <Botao variante="primario" onClick={estado.tentarDeNovo}>
                Tentar de novo
              </Botao>
              <BotaoSair />
            </>
          }
        />
      );
  }
}

/** Rota que o perfil não pode abrir (ex.: vendedor em /painel/geradores). */
export function SemPermissao() {
  return (
    <EstadoVazio
      nivel={1}
      icone={<Lock size={26} />}
      titulo="Sem permissão"
      texto="Seu perfil não tem acesso a esta tela. Se precisar dela, fale com o administrador da empresa."
      acao={
        <BotaoLink para="/" variante="secundario">
          Voltar ao início
        </BotaoLink>
      }
    />
  );
}

export function NaoEncontrada() {
  return (
    <EstadoVazio
      nivel={1}
      icone={<Compass size={26} />}
      titulo="Página não encontrada"
      texto="O endereço não existe ou mudou."
      acao={
        <BotaoLink para="/" variante="secundario">
          Voltar ao início
        </BotaoLink>
      }
    />
  );
}

/** Tela provisória de cada rota até a tarefa dela chegar. */
export function EmConstrucao({ titulo }: { titulo: string }) {
  return (
    <Pagina titulo={titulo}>
      <EstadoVazio
        icone={<Hammer size={26} />}
        titulo="Em construção"
        texto="Esta tela chega nas próximas entregas. A navegação e o acesso já funcionam."
      />
    </Pagina>
  );
}

/** Gerador e cliente: ainda nenhuma tela de dados nesta versão. */
export function SemTelas() {
  const { vinculos, trocarEmpresa, empresa } = useSessao();
  return (
    <div className="app-pilha">
      <EstadoVazio
        icone={<KeyRound size={26} />}
        titulo="Seu perfil ainda não tem telas nesta versão"
        texto="Por enquanto, o painel é usado pela equipe comercial. Avisaremos quando as suas telas chegarem."
        acao={<BotaoSair />}
      />
      {vinculos.length > 1 && (
        <section className="app-secao-estreita">
          <h2 className="app-subtitulo">Entrar em outra empresa</h2>
          <SeletorDeEmpresa vinculos={vinculos} atual={empresa.id} aoEscolher={trocarEmpresa} />
        </section>
      )}
    </div>
  );
}
