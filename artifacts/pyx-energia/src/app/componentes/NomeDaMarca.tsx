/** O nome de exibição da empresa como logotipo de texto (Space Grotesk, espaçado, traço de destaque). */
export function NomeDaMarca({ nome, sobrePrimaria = false }: { nome: string; sobrePrimaria?: boolean }) {
  return (
    <span className="app-nome-marca" data-sobre-primaria={sobrePrimaria ? "" : undefined}>
      <span className="app-nome-marca-texto">{nome}</span>
    </span>
  );
}
