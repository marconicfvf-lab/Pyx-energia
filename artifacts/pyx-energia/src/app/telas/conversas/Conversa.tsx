import { useParams } from "wouter";
import { useTelaGrande } from "../../componentes";
import { Painel } from "./Conversas";
import { Fio } from "./Fio";

/** A rota `/conversas/:id`: a conversa em tela cheia no celular; ao lado da lista no computador. */
export default function Conversa({ titulo: _titulo }: { titulo: string }) {
  const grande = useTelaGrande();
  const parametros = useParams<{ id: string }>();
  const id = Number(parametros.id);
  if (grande) return <Painel selecionada={Number.isInteger(id) && id > 0 ? id : -1} />;
  return <Fio key={id} id={id} grande={false} />;
}
