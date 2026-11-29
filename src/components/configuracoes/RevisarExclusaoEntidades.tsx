import { useEffect, useState } from "react";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import type { EntityStats } from "@/hooks/useDataManagement";

const reviewSchema = z.object({
  revisao: z.string().min(1),
  contagens: z.record(z.string(), z.number().int().nonnegative()),
  total: z.number().int().nonnegative(),
  impedimentos: z.array(z.object({ entidade: z.string(), vinculo: z.string() })),
});

const dependencies: Record<string, { name: string; parent: string }> = {
  fidelidade_lancamentos: { name: "Lançamentos de fidelidade", parent: "ordens_servico" },
  pdv_pagamentos: { name: "Pagamentos do PDV", parent: "ordens_servico" },
  mensagens_log_eventos: { name: "Eventos do log de mensagens", parent: "mensagens_log" },
};

const protectedTables = new Set(["funcionarios", "modulo_permissoes"]);

export function canEmptyEntity(table: string) {
  return !protectedTables.has(table);
}

export function RevisarExclusaoEntidades({ tables, entities, onInclude, onClose, onDeleted }: {
  tables: string[];
  entities: EntityStats[];
  onInclude: (extraTables: string[]) => void;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { activeTenant } = useAuth();
  const tenantId = activeTenant?.id;
  const queryClient = useQueryClient();
  const [review, setReview] = useState<z.infer<typeof reviewSchema> | null>(null);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [revisionAttempt, setRevisionAttempt] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const name = (table: string) => entities.find(entity => entity.table === table)?.name ?? dependencies[table]?.name ?? table;
  const links = Array.from(new Map(review?.impedimentos.map(link => [JSON.stringify(link), link])).values());
  const additions = new Set<string>();
  for (const { vinculo } of links) {
    if (tables.includes(vinculo) || !canEmptyEntity(vinculo)) continue;
    const dependency = dependencies[vinculo];
    if (dependency) {
      if (!tables.includes(dependency.parent)) additions.add(dependency.parent);
      additions.add(vinculo);
    } else if (entities.some(entity => entity.table === vinculo)) {
      additions.add(vinculo);
    }
  }

  useEffect(() => {
    if (!tenantId) return;
    setReview(null);
    setError("");
    const abort = new AbortController();
    async function loadReview() {
      try {
        const { data, error } = await supabase.rpc("esvaziar_entidades", {
          _empresa_id: tenantId!, _entidades: tables,
        }).abortSignal(abort.signal);
        if (error) throw new Error(error.message);
        const current = reviewSchema.parse(data);
        if (!abort.signal.aborted) setReview(current);
      } catch (cause) {
        if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : "Falha ao revisar as quantidades.");
      }
    }
    void loadReview();
    return () => abort.abort();
  }, [tables, tenantId, revisionAttempt]);

  async function confirm() {
    if (!tenantId || !review || submitting || error || review.impedimentos.length || !review.total || confirmation.trim() !== "EXCLUIR SELECIONADOS") return;
    setSubmitting(true);
    try {
      const { data, error } = await supabase.rpc("esvaziar_entidades", {
        _empresa_id: tenantId, _entidades: tables, _revisao: review.revisao, _confirmacao: "EXCLUIR",
      });
      if (error) throw new Error(error.message);
      const result = reviewSchema.parse(data);
      void queryClient.invalidateQueries();
      toast({ title: "Exclusão concluída", description: `${result.total} registro(s) excluído(s) de ${tables.length} entidade(s).` });
      onDeleted();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao confirmar. Confira as quantidades novamente.");
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !submitting) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Revisar exclusão de entidades</DialogTitle>
          <DialogDescription>Você está esvaziando as entidades marcadas da empresa <strong>{activeTenant?.name}</strong>.</DialogDescription>
        </DialogHeader>
        {!review && !error && <p role="status">Conferindo quantidades e vínculos…</p>}
        {review && <>
          <ul className="divide-y rounded-md border px-3">
            {tables.map(table => <li key={table} className="flex items-center justify-between gap-3 py-2">
              <span>{name(table)}</span><strong>{review.contagens[table]?.toLocaleString("pt-BR")}</strong>
            </li>)}
          </ul>
          <p className="font-semibold">Total de registros: {review.total.toLocaleString("pt-BR")}</p>
          {review.impedimentos.length > 0 ? <div role="alert" className="space-y-2 text-sm">
            <p className="font-semibold">Resolva os vínculos antes de excluir.</p>
            <ul className="list-disc space-y-1 pl-5">
              {links.map(link => (
                <li key={link.entidade + ":" + link.vinculo}>
                  {name(link.entidade)} tem registros em {name(link.vinculo)}.
                  {!additions.has(link.vinculo) && " Trate esse vínculo no módulo de origem."}
                </li>
              ))}
            </ul>
            {additions.size > 0 && <div className="space-y-2 rounded-md border p-3">
              <p>Para esvaziar também <strong>{Array.from(additions, name).join(", ")}</strong> nesta empresa, inclua essas entidades e confira o novo total.</p>
              <Button type="button" variant="outline" onClick={() => onInclude([...additions])}>
                Incluir na revisão ({additions.size})
              </Button>
            </div>}
          </div> : review.total > 0
            ? <p className="text-sm text-destructive">A exclusão é permanente.</p>
            : <p className="text-sm text-muted-foreground">As entidades marcadas estão vazias.</p>}
          {tables.includes("fidelidade_lancamentos") && <p className="text-sm text-destructive">A exclusão dos lançamentos de fidelidade altera o saldo de pontos dos clientes.</p>}
          {tables.includes("pdv_pagamentos") && <p className="text-sm text-muted-foreground">A exclusão remove os registros de pagamento do ERP. Estornos financeiros são feitos no provedor de pagamento.</p>}
        </>}
        {review && review.total > 0 && !review.impedimentos.length && <div className="space-y-1.5">
          <label htmlFor="maintenance-entities-confirmation" className="block text-sm font-medium">
            Digite EXCLUIR SELECIONADOS para confirmar
          </label>
          <Input id="maintenance-entities-confirmation" autoComplete="off" value={confirmation} maxLength={40}
            disabled={submitting} onChange={event => setConfirmation(event.target.value.toUpperCase())} />
        </div>}
        {error && <div className="space-y-2"><p role="alert" className="text-sm text-destructive">{error}</p>
          <Button variant="outline" onClick={() => setRevisionAttempt(n => n + 1)}>Recalcular revisão</Button></div>}
        <DialogFooter>
          <Button variant="outline" disabled={submitting} onClick={onClose}>Voltar à seleção</Button>
          <Button variant="destructive" className="maintenance-danger" disabled={!review?.total || !!review.impedimentos.length || !!error || submitting || confirmation.trim() !== "EXCLUIR SELECIONADOS"}
            onClick={() => void confirm()}>{submitting ? "Excluindo…" : "Confirmar exclusão"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
