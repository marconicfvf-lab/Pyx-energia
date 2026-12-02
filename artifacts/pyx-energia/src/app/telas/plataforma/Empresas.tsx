import { useState } from "react";
import { Plus } from "lucide-react";
import {
  getListPlataformaEmpresasQueryKey,
  getListPlataformaPlanosQueryKey,
  useListPlataformaEmpresas,
  useListPlataformaPlanos,
  useUpdatePlataformaEmpresa,
  type EmpresaDaPlataforma,
  type EmpresaDaPlataformaUpdate,
  type Plano,
} from "@workspace/api-client-react";
import { Botao, Carregando, Confirmacao, ErroDeTela, EstadoVazio, Etiqueta, useTelaGrande } from "../../componentes";
import { data } from "../../lib/formato";
import { useEnvioUnico } from "../../lib/useEnvioUnico";
import { useQuemSou } from "../../sessao/Sessao";
import { textoDeReativar, textoDeSuspender, textoDeTrocarPlano, textoDeVencimento } from "./empresas";
import { FolhaDeEmpresa } from "./FolhaDeEmpresa";
import { FolhaDoPlanoDaEmpresa } from "./FolhaDoPlanoDaEmpresa";
import { FolhaDoVencimento } from "./FolhaDoVencimento";
import { useAposGravarPlataforma } from "./useAposGravarPlataforma";
import { situacaoDoVencimento } from "./vencimento";
import { usoContraLimite, type LinhaDeUso } from "./uso";

type Pedido =
  | { tipo: "suspender"; empresa: EmpresaDaPlataforma }
  | { tipo: "reativar"; empresa: EmpresaDaPlataforma }
  | { tipo: "plano"; empresa: EmpresaDaPlataforma; plano: Plano }
  | { tipo: "vencimento"; empresa: EmpresaDaPlataforma; para: string | null };

type Escolha = { tipo: "plano" | "vencimento"; empresa: EmpresaDaPlataforma };

function Barra({ linha }: { linha: LinhaDeUso }) {
  if (linha.percentual === null) return null;
  return (
    <span className="plat-barra" data-tom={linha.tom} aria-hidden="true">
      <span style={{ width: `${linha.percentual}%` }} />
    </span>
  );
}

/** Usuários, clientes e leads da empresa contra os limites do plano (leads não têm limite no plano). */
function Uso({ empresa, plano }: { empresa: EmpresaDaPlataforma; plano: Plano | undefined }) {
  const linhas: { rotulo: string; linha: LinhaDeUso }[] = [
    { rotulo: "Usuários", linha: usoContraLimite({ singular: "usuário", plural: "usuários" }, empresa.uso.usuarios, plano?.limiteUsuarios ?? null) },
    { rotulo: "Clientes", linha: usoContraLimite({ singular: "cliente", plural: "clientes" }, empresa.uso.clientes, plano?.limiteClientes ?? null) },
    { rotulo: "Leads", linha: usoContraLimite({ singular: "lead", plural: "leads" }, empresa.uso.leads, null) },
  ];
  return (
    <ul className="plat-uso" aria-label={`Uso de ${empresa.nome}`}>
      {linhas.map(({ rotulo, linha }) => (
        <li key={rotulo} data-tom={linha.tom}>
          <span className="app-so-leitor">{rotulo}: </span>
          <span className="plat-uso-texto">{linha.texto}</span>
          <Barra linha={linha} />
        </li>
      ))}
    </ul>
  );
}

function EtiquetaDaSituacao({ empresa }: { empresa: EmpresaDaPlataforma }) {
  return empresa.situacao === "ativa" ? <Etiqueta tom="verde">Ativa</Etiqueta> : <Etiqueta tom="vermelho">Suspensa</Etiqueta>;
}

function Vencimento({ empresa, agora }: { empresa: EmpresaDaPlataforma; agora: Date }) {
  const s = situacaoDoVencimento(empresa.assinaturaVenceEm, agora);
  return <Etiqueta tom={s.tom}>{s.texto}</Etiqueta>;
}

interface AcoesProps {
  empresa: EmpresaDaPlataforma;
  aoPedir: (p: Pedido) => void;
  aoEscolher: (e: Escolha) => void;
}

function Acoes({ empresa, aoPedir, aoEscolher }: AcoesProps) {
  const suspensa = empresa.situacao === "suspensa";
  return (
    <div className="adm-acoes">
      {suspensa ? (
        <Botao aria-label={`Reativar ${empresa.nome}`} onClick={() => aoPedir({ tipo: "reativar", empresa })}>
          Reativar
        </Botao>
      ) : (
        <Botao variante="secundario" aria-label={`Suspender ${empresa.nome}`} onClick={() => aoPedir({ tipo: "suspender", empresa })}>
          Suspender
        </Botao>
      )}
      <Botao variante="secundario" aria-label={`Trocar o plano de ${empresa.nome}`} onClick={() => aoEscolher({ tipo: "plano", empresa })}>
        Trocar plano
      </Botao>
      <Botao variante="secundario" aria-label={`Vencimento de ${empresa.nome}`} onClick={() => aoEscolher({ tipo: "vencimento", empresa })}>
        Vencimento
      </Botao>
    </div>
  );
}

interface ListaProps {
  empresas: EmpresaDaPlataforma[];
  planos: Plano[];
  idDaSessao: number | null;
  agora: Date;
  aoPedir: (p: Pedido) => void;
  aoEscolher: (e: Escolha) => void;
}

function Nome({ empresa, daSessao }: { empresa: EmpresaDaPlataforma; daSessao: boolean }) {
  return (
    <>
      <span className="adm-tabela-nome">{empresa.nome}</span>
      {daSessao && (
        <>
          {" "}
          <Etiqueta tom="neutro">Você está aqui</Etiqueta>
        </>
      )}
      <span className="plat-slug">{empresa.slug}</span>
    </>
  );
}

function Lista({ empresas, planos, idDaSessao, agora, aoPedir, aoEscolher }: ListaProps) {
  const grande = useTelaGrande();
  const plano = (e: EmpresaDaPlataforma) => planos.find((p) => p.id === e.plano.id);

  if (grande) {
    return (
      <div className="adm-tabela-caixa">
        <table className="adm-tabela plat-tabela">
          <caption className="app-so-leitor">Empresas da plataforma</caption>
          <thead>
            <tr>
              <th scope="col">Empresa</th>
              <th scope="col">Situação</th>
              <th scope="col">Plano</th>
              <th scope="col">Vencimento</th>
              <th scope="col">Uso</th>
              <th scope="col">
                <span className="app-so-leitor">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {empresas.map((e) => (
              <tr key={e.id}>
                <td className="plat-celula-nome">
                  <Nome empresa={e} daSessao={e.id === idDaSessao} />
                </td>
                <td>
                  <EtiquetaDaSituacao empresa={e} />
                </td>
                <td>{e.plano.nome}</td>
                <td>
                  <Vencimento empresa={e} agora={agora} />
                </td>
                <td>
                  <Uso empresa={e} plano={plano(e)} />
                </td>
                <td data-acoes="" className="plat-celula-acoes">
                  <Acoes empresa={e} aoPedir={aoPedir} aoEscolher={aoEscolher} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <ul className="adm-lista" aria-label="Empresas da plataforma">
      {empresas.map((e) => (
        <li key={e.id}>
          <div className="adm-item">
            <div className="adm-item-topo">
              <div>
                <h3 className="adm-item-nome">{e.nome}</h3>
                <p className="adm-item-linha plat-slug-celular">{e.slug}</p>
              </div>
              <div className="adm-etiquetas">
                <EtiquetaDaSituacao empresa={e} />
                {e.id === idDaSessao && <Etiqueta tom="neutro">Você está aqui</Etiqueta>}
              </div>
            </div>
            <p className="adm-item-linha">
              Plano {e.plano.nome} · <Vencimento empresa={e} agora={agora} />
            </p>
            <Uso empresa={e} plano={plano(e)} />
            <Acoes empresa={e} aoPedir={aoPedir} aoEscolher={aoEscolher} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Empresas de todo o sistema: situação, plano, vencimento e uso; criar, suspender, reativar, trocar plano e vencimento. */
export function Empresas() {
  const { empresaId: idDaSessao } = useQuemSou();
  const empresas = useListPlataformaEmpresas({ query: { queryKey: getListPlataformaEmpresasQueryKey() } });
  const planos = useListPlataformaPlanos({ query: { queryKey: getListPlataformaPlanosQueryKey() } });
  const atualizar = useUpdatePlataformaEmpresa();
  const { aposEmpresa } = useAposGravarPlataforma();
  const [criando, setCriando] = useState(false);
  const [escolha, setEscolha] = useState<Escolha | null>(null);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  // Enquanto a confirmação fecha (animação), ela ainda mostra o último pedido.
  const [ultimo, setUltimo] = useState<Pedido | null>(null);

  const alterar = useEnvioUnico(async (id: number, mudanca: EmpresaDaPlataformaUpdate) => {
    await atualizar.mutateAsync({ id, data: mudanca });
    await aposEmpresa();
  });

  const pedir = (p: Pedido) => {
    setUltimo(p);
    setPedido(p);
  };

  const agora = new Date();
  const lista = empresas.data ?? [];
  const planosLidos = planos.data ?? [];

  let confirmacao = null;
  if (ultimo) {
    const aberta = pedido === ultimo;
    const aoFechar = () => setPedido(null);
    const { empresa } = ultimo;
    if (ultimo.tipo === "suspender") {
      confirmacao = (
        <Confirmacao
          aberta={aberta}
          aoFechar={aoFechar}
          titulo={`Suspender ${empresa.nome}?`}
          texto={textoDeSuspender({ nome: empresa.nome, ehAEmpresaDaSessao: empresa.id === idDaSessao })}
          rotuloConfirmar="Suspender empresa"
          perigo
          exigirTexto={empresa.nome}
          aoConfirmar={() => alterar.enviar(empresa.id, { situacao: "suspensa" })}
        />
      );
    } else if (ultimo.tipo === "reativar") {
      confirmacao = (
        <Confirmacao
          aberta={aberta}
          aoFechar={aoFechar}
          titulo={`Reativar ${empresa.nome}?`}
          texto={textoDeReativar({ nome: empresa.nome })}
          rotuloConfirmar="Reativar empresa"
          aoConfirmar={() => alterar.enviar(empresa.id, { situacao: "ativa" })}
        />
      );
    } else if (ultimo.tipo === "plano") {
      const { plano } = ultimo;
      confirmacao = (
        <Confirmacao
          aberta={aberta}
          aoFechar={aoFechar}
          titulo={`Trocar o plano de ${empresa.nome}?`}
          texto={textoDeTrocarPlano({ nome: empresa.nome, de: empresa.plano.nome, para: plano, uso: empresa.uso })}
          rotuloConfirmar={`Trocar para ${plano.nome}`}
          aoConfirmar={() => alterar.enviar(empresa.id, { planoId: plano.id })}
        />
      );
    } else {
      const { para } = ultimo;
      const jaPassou = para !== null && new Date(para).getTime() < agora.getTime();
      confirmacao = (
        <Confirmacao
          aberta={aberta}
          aoFechar={aoFechar}
          titulo={para === null ? `Tirar o vencimento de ${empresa.nome}?` : `Mudar o vencimento de ${empresa.nome} para ${data(para)}?`}
          texto={textoDeVencimento({ nome: empresa.nome, de: empresa.assinaturaVenceEm, para, agora })}
          rotuloConfirmar={para === null ? "Tirar vencimento" : "Mudar vencimento"}
          perigo={jaPassou}
          aoConfirmar={() => alterar.enviar(empresa.id, { assinaturaVenceEm: para })}
        />
      );
    }
  }

  const corpo = empresas.isLoading || planos.isLoading ? (
    <Carregando rotulo="Carregando as empresas…" />
  ) : empresas.isError ? (
    <ErroDeTela erro={empresas.error} tentarDeNovo={() => void empresas.refetch()} />
  ) : planos.isError ? (
    <ErroDeTela erro={planos.error} tentarDeNovo={() => void planos.refetch()} />
  ) : lista.length === 0 ? (
    <EstadoVazio titulo="Nenhuma empresa ainda" texto="Crie a primeira empresa e convide o administrador dela." />
  ) : (
    <Lista empresas={lista} planos={planosLidos} idDaSessao={idDaSessao} agora={agora} aoPedir={pedir} aoEscolher={setEscolha} />
  );

  return (
    <div className="adm-pilha">
      <div className="plat-barra-de-ferramentas">
        <p className="adm-nota">
          {empresas.data ? `${lista.length} ${lista.length === 1 ? "empresa" : "empresas"}, de todo o sistema.` : "Empresas de todo o sistema."}
        </p>
        <Botao icone={<Plus size={18} aria-hidden="true" />} onClick={() => setCriando(true)} disabled={!planos.data}>
          Nova empresa
        </Botao>
      </div>
      <div>{corpo}</div>
      <FolhaDeEmpresa aberta={criando} aoFechar={() => setCriando(false)} planos={planosLidos} />
      <FolhaDoPlanoDaEmpresa
        empresa={escolha?.tipo === "plano" ? escolha.empresa : null}
        planos={planosLidos}
        aoFechar={() => setEscolha(null)}
        aoContinuar={(empresa, plano) => {
          setEscolha(null);
          pedir({ tipo: "plano", empresa, plano });
        }}
      />
      <FolhaDoVencimento
        empresa={escolha?.tipo === "vencimento" ? escolha.empresa : null}
        aoFechar={() => setEscolha(null)}
        aoContinuar={(empresa, para) => {
          setEscolha(null);
          pedir({ tipo: "vencimento", empresa, para });
        }}
      />
      {confirmacao}
    </div>
  );
}
