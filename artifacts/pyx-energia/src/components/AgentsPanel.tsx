import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ApiError,
  getGetAgentQueryKey,
  getListAgentsQueryKey,
  useCreateAgent,
  useCreateAgentCommission,
  useDeleteAgentCommission,
  useGetAgent,
  useLinkAgentClient,
  useListAgents,
  useUnlinkAgentClient,
  useUpdateAgent,
  useUpdateAgentCommission,
  type Agent,
  type AgentClient,
} from "@workspace/api-client-react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCents, formatDay } from "@/lib/agentFormat";
import { SITE_ORIGIN } from "@/lib/seo";

const INPUT = "h-10 w-full rounded-lg border border-input px-3 text-sm";

function errorText(error: unknown): string {
  const data = error instanceof ApiError ? (error.data as { error?: string } | null) : null;
  return data?.error ?? "Não foi possível salvar. Tente de novo.";
}

/** "1.234,56" ou "1234.56" em centavos; null quando não é um valor. */
function parseCents(value: string): number | null {
  const clean = value.replace(/[R$\s]/g, "");
  const normalized = clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return cents > 0 ? cents : null;
}

function CopyLink({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <input readOnly value={value} aria-label={label} onFocus={(event) => event.target.select()} className={INPUT} />
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          navigator.clipboard.writeText(value).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        <Copy className="mr-1 h-4 w-4" /> {copied ? "Copiado" : label}
      </Button>
    </div>
  );
}

function CommissionForm({ client, onSaved }: { client: AgentClient; onSaved: () => void }) {
  const create = useCreateAgentCommission();
  const [month, setMonth] = useState("");
  const [received, setReceived] = useState("");
  const [paidOn, setPaidOn] = useState("");
  const cents = parseCents(received);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!cents) return;
    create.mutate(
      { id: client.id, data: { referenceMonth: month, receivedCents: cents, clientPaidOn: paidOn } },
      {
        onSuccess: () => {
          setMonth("");
          setReceived("");
          setPaidOn("");
          onSaved();
        },
      },
    );
  };

  return (
    <form onSubmit={submit} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
      <label className="text-xs text-muted-foreground">
        Mês da fatura
        <input type="month" required value={month} onChange={(event) => setMonth(event.target.value)} className={INPUT} />
      </label>
      <label className="text-xs text-muted-foreground">
        Quanto a PYX recebeu (R$)
        <input
          inputMode="decimal"
          required
          value={received}
          onChange={(event) => setReceived(event.target.value)}
          placeholder="0,00"
          className={INPUT}
        />
      </label>
      <label className="text-xs text-muted-foreground">
        Cliente pagou em
        <input type="date" required value={paidOn} onChange={(event) => setPaidOn(event.target.value)} className={INPUT} />
      </label>
      <Button type="submit" disabled={!month || !cents || !paidOn || create.isPending}>
        Registrar
      </Button>
      {create.error && <p className="text-sm text-destructive sm:col-span-4">{errorText(create.error)}</p>}
    </form>
  );
}

function AgentDetails({ agent, refresh }: { agent: Agent; refresh: () => void }) {
  const { data, error } = useGetAgent(agent.id);
  const update = useUpdateAgent();
  const link = useLinkAgentClient();
  const unlink = useUnlinkAgentClient();
  const setPaid = useUpdateAgentCommission();
  const remove = useDeleteAgentCommission();
  const [phone, setPhone] = useState("");
  const [openClient, setOpenClient] = useState<number | null>(null);
  const failure = update.error ?? link.error ?? unlink.error ?? setPaid.error ?? remove.error;

  return (
    <div className="mt-5 space-y-6 border-t border-border/70 pt-5">
      <div className="space-y-2">
        <CopyLink label="Link do agente" value={`${SITE_ORIGIN}/?ag=${agent.code}`} />
        <CopyLink label="Link do extrato" value={`${SITE_ORIGIN}/extrato#${agent.statementToken}`} />
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={update.isPending}
            onClick={() => {
              if (window.confirm("O link atual do extrato deixa de funcionar. Trocar?")) {
                update.mutate({ id: agent.id, data: { replaceStatementLink: true } }, { onSuccess: refresh });
              }
            }}
          >
            Trocar link do extrato
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={update.isPending}
            onClick={() => update.mutate({ id: agent.id, data: { active: !agent.active } }, { onSuccess: refresh })}
          >
            {agent.active ? "Desativar" : "Reativar"}
          </Button>
        </div>
      </div>

      {failure && <p className="text-sm text-destructive">{errorText(failure)}</p>}
      {error && <p className="text-sm text-destructive">Não foi possível carregar este agente.</p>}

      <div>
        <h3 className="font-semibold">Clientes</h3>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            link.mutate(
              { id: agent.id, data: { phone } },
              {
                onSuccess: () => {
                  setPhone("");
                  refresh();
                },
              },
            );
          }}
          className="mt-2 flex gap-2"
        >
          <input
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="WhatsApp de um cliente já cadastrado"
            aria-label="WhatsApp do cliente"
            className={INPUT}
          />
          <Button type="submit" variant="outline" disabled={phone.trim().length < 8 || link.isPending}>
            Ligar cliente
          </Button>
        </form>
        <ul className="mt-3 divide-y divide-border/70">
          {data?.clients.map((client) => (
            <li key={client.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium">{client.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {client.phone} · {client.months} de {client.maxMonths} meses
                  </p>
                </div>
                <div className="flex gap-2">
                  {client.months < client.maxMonths && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setOpenClient(openClient === client.id ? null : client.id)}
                    >
                      Registrar mês pago
                    </Button>
                  )}
                  {client.months === 0 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={unlink.isPending}
                      onClick={() => {
                        if (window.confirm(`Desligar ${client.name} deste agente?`)) {
                          unlink.mutate({ id: client.id }, { onSuccess: refresh });
                        }
                      }}
                    >
                      Desligar
                    </Button>
                  )}
                </div>
              </div>
              {openClient === client.id && client.months < client.maxMonths && (
                <CommissionForm client={client} onSaved={refresh} />
              )}
            </li>
          ))}
          {data?.clients.length === 0 && (
            <li className="py-3 text-sm text-muted-foreground">Nenhum cliente ligado ainda.</li>
          )}
        </ul>
      </div>

      <div>
        <h3 className="font-semibold">Comissões</h3>
        <ul className="mt-2 divide-y divide-border/70">
          {data?.commissions.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <p className="text-sm font-medium">
                  {item.clientName} · {formatDay(item.referenceMonth)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatCents(item.commissionCents)} (20% de {formatCents(item.receivedCents)}) ·{" "}
                  {item.paidOn ? `pago em ${formatDay(item.paidOn)}` : `pagar até ${formatDay(item.payBy)}`}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={setPaid.isPending}
                  onClick={() => setPaid.mutate({ id: item.id, data: { paid: !item.paidOn } }, { onSuccess: refresh })}
                >
                  {item.paidOn ? "Desfazer pagamento" : "Marcar como paga"}
                </Button>
                {!item.paidOn && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (window.confirm("Apagar esta comissão?")) {
                        remove.mutate({ id: item.id }, { onSuccess: refresh });
                      }
                    }}
                  >
                    Apagar
                  </Button>
                )}
              </div>
            </li>
          ))}
          {data?.commissions.length === 0 && (
            <li className="py-3 text-sm text-muted-foreground">Nenhuma comissão registrada.</li>
          )}
        </ul>
      </div>
    </div>
  );
}

export function AgentsPanel() {
  const client = useQueryClient();
  const { data: agents = [], isLoading, error } = useListAgents();
  const create = useCreateAgent();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);

  const refresh = (id?: number) => {
    client.invalidateQueries({ queryKey: getListAgentsQueryKey() });
    if (id) client.invalidateQueries({ queryKey: getGetAgentQueryKey(id) });
  };

  return (
    <section className="space-y-4">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate(
            { data: { name: name.trim(), phone, city } },
            {
              onSuccess: (agent) => {
                setName("");
                setPhone("");
                setCity("");
                setOpenId(agent.id);
                refresh();
              },
            },
          );
        }}
        className="rounded-2xl border border-border/70 bg-white p-5 shadow-sm"
      >
        <h2 className="font-display text-lg font-bold">Novo Agente PYX</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          O código é criado na hora. Quem chegar pelo link do agente fica ligado a ele no primeiro cadastro.
        </p>
        <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome" aria-label="Nome do agente" className={INPUT} />
          <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="WhatsApp com DDD" aria-label="WhatsApp do agente" className={INPUT} />
          <input value={city} onChange={(event) => setCity(event.target.value)} placeholder="Cidade/UF" aria-label="Cidade do agente" className={INPUT} />
          <Button type="submit" disabled={name.trim().length < 2 || phone.trim().length < 8 || create.isPending}>
            Criar agente
          </Button>
        </div>
        {create.error && <p className="mt-3 text-sm text-destructive">{errorText(create.error)}</p>}
      </form>

      {error && <p className="text-sm text-destructive">Não foi possível carregar os agentes.</p>}
      {!isLoading && !error && agents.length === 0 && (
        <p className="text-sm text-muted-foreground">Nenhum agente cadastrado ainda.</p>
      )}

      {agents.map((agent) => (
        <div key={agent.id} className="rounded-2xl border border-border/70 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-display text-lg font-bold">
                {agent.name} · {agent.code}
                {!agent.active && <span className="ml-2 text-sm font-normal text-muted-foreground">inativo</span>}
              </p>
              <p className="text-xs text-muted-foreground">
                {agent.phone}
                {agent.city ? ` · ${agent.city}` : ""} · {agent.clientCount} cliente(s) · a pagar{" "}
                {formatCents(agent.pendingCents)} · pago {formatCents(agent.paidCents)}
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setOpenId(openId === agent.id ? null : agent.id)}>
              {openId === agent.id ? "Fechar" : "Abrir"}
            </Button>
          </div>
          {openId === agent.id && <AgentDetails agent={agent} refresh={() => refresh(agent.id)} />}
        </div>
      ))}
    </section>
  );
}
