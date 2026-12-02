# Conferir as telas em desenvolvimento

Como subir o app com dados de exemplo e tirar capturas de tela, sem Clerk e sem tocar em
dados reais. Tudo roda no Postgres local de teste (porta 54329); nunca aponte `DATABASE_URL`
para um banco de produção.

## 1. Banco com dados de exemplo

```bash
# Sobe o Postgres local (se ainda não estiver no ar) e cria o banco de desenvolvimento.
PG_TESTE_DIR=/var/lib/postgresql/pyx-teste/data pnpm --filter @workspace/db run pg-teste -- iniciar
psql -h 127.0.0.1 -p 54329 -U postgres -c "create role pyx_dono_teste login createrole nosuperuser" || true
psql -h 127.0.0.1 -p 54329 -U postgres -c "create database pyx_dev owner pyx_dono_teste" || true

# Migra e carrega os dados de exemplo (acrescente -- --muitos para mais 300 leads na PYX).
export DATABASE_URL=postgres://pyx_dono_teste@127.0.0.1:54329/pyx_dev
pnpm --filter @workspace/db run migrar
PERMITIR_DADOS_DE_EXEMPLO=1 pnpm --filter @workspace/db run semear
```

O `semear` recusa rodar sem `PERMITIR_DADOS_DE_EXEMPLO=1` e num banco que já tenha lead que
não seja de exemplo (`source` diferente de `exemplo`). Rodar de novo não duplica nada.

## 2. API de desenvolvimento (login falso)

```bash
export DATABASE_URL=postgres://pyx_dono_teste@127.0.0.1:54329/pyx_dev
SUPER_ADMIN_EMAILS=devsuper@exemplo.test EMPRESA_PADRAO_SLUG=pyx PORT=8080 \
  pnpm --filter @workspace/db exec tsx ../../artifacts/api-server/src/dev.ts
```

- O usuário vem do cabeçalho `X-Dev-Usuario: dev_admin` ou de `Authorization: Bearer dev:dev_admin`.
- `SUPER_ADMIN_EMAILS=devsuper@exemplo.test` é o que faz `dev_super` ser super administrador:
  a lista é conferida a cada acesso, então a API precisa subir com ela.
- `EMPRESA_PADRAO_SLUG=pyx` é necessário porque existem duas empresas (formulário do site e
  WhatsApp precisam saber qual é a empresa do canal).

## 3. Front de desenvolvimento

```bash
VITE_API_PROXY=http://localhost:8080 PORT=5173 BASE_PATH=/ \
  pnpm --filter @workspace/pyx-energia run dev
```

`VITE_API_PROXY` liga o repasse de `/api` para a API local; sem ela o proxy não existe.

## Usuários de desenvolvimento

| Usuário             | E-mail                      | O que é                                         |
| ------------------- | --------------------------- | ----------------------------------------------- |
| `dev_admin`         | `devadmin@exemplo.test`     | administrador da PYX                            |
| `dev_vendedor1`     | `devvendedor1@exemplo.test` | vendedor da PYX                                 |
| `dev_vendedor2`     | `devvendedor2@exemplo.test` | vendedor da PYX                                 |
| `dev_gerador`       | `devgerador@exemplo.test`   | membro com perfil gerador na PYX                |
| `dev_super`         | `devsuper@exemplo.test`     | super administrador (vê a plataforma) e admin da PYX |
| `dev_sem_vinculo`   | `devsemvinculo@exemplo.test`| existe, mas não pertence a nenhuma empresa      |
| `dev_duas_empresas` | `devduasempresas@exemplo.test` | administrador da PYX e da Demonstração       |

A empresa PYX tem um plano de exemplo com limite de 5 clientes (e os 5 clientes de exemplo já
o ocupam). A empresa Demonstração tem outra marca (cor de destaque clara `#FFF3B0`, primária
roxa), plano sem limites e nenhum canal de WhatsApp.

## Capturas de tela

```bash
node e2e/capturar.mjs <usuario> <rota> [largura]   # a partir de artifacts/pyx-energia
node e2e/capturar.mjs dev_admin /painel/leads 390
```

- Abre `<E2E_BASE_URL><rota>?usuario=<usuario>` (padrão `http://localhost:5173`), espera a rede
  parar e grava a página inteira em `e2e/capturas/<usuario>-<rota>-<largura>.png`.
- Largura padrão 390 (celular), altura 844, escala 2. `e2e/capturas/` não vai para o git.
- Usa o Playwright já instalado no ambiente; ele não é dependência do projeto.
- O parâmetro `?usuario=` (login de desenvolvimento no front) é tratado pelo front, não pelo script.

## Conferência final (todas as telas)

```bash
node e2e/conferencia-final.mjs            # todos os perfis, a partir de artifacts/pyx-energia
node e2e/conferencia-final.mjs dev_admin  # só um perfil
```

- Percorre as rotas do app a 390 px como `dev_admin`, `dev_vendedor1`, `dev_duas_empresas` (na
  Demonstração), `dev_super` (plataforma) e `dev_sem_vinculo`, mais a folha "Mais".
- Para cada página confere `scrollWidth <= clientWidth` (sem rolagem horizontal), mede o menor botão
  principal e o menor botão do app (mínimo 44 px) e grava `e2e/capturas/final-<usuario>-<rota>-390.png`.
- Imprime a tabela, grava `e2e/capturas/final-resultado.json` e sai com 1 se alguma página reprova.
- Os ids das rotas (lead 1, lead 3, cliente 1, gerador 1…) vêm dos dados de exemplo sem `--muitos`.
- As capturas de página inteira mostram a barra inferior e o botão flutuante no meio da imagem: é
  efeito da captura (elementos fixos na altura da janela), não da tela.
