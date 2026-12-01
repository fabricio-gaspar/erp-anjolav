import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { useOfflineRuntime } from "@/contexts/OfflineRuntimeContext";
import { clientCatalogQuery } from "@/lib/clientCatalogQuery";
import { clientClassificationMatchesArea } from "@/lib/operations";
import { supabase } from "@/integrations/supabase/client";
import type { Cliente } from "@/hooks/useClientes";
import { usePdvCustomerOnlineSearch } from "@/hooks/usePdvCustomerOnlineSearch";
import { usePdvCustomerApiSession } from "@/contexts/PdvCustomerApiContext";

type ResumoCliente = Pick<Cliente, "id" | "razao_social" | "nome_fantasia" | "cpf_cnpj" | "telefone" | "email">;

const normalizar = (value: string | null) => (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
const digitos = (value: string | null) => (value ?? "").replace(/\D/g, "");

function buscarLocal(clientes: Cliente[], termo: string, area: string): ResumoCliente[] {
  const texto = normalizar(termo);
  if (!texto || texto.length > 120) return [];
  const numero = /^[+()0-9 ./-]+$/.test(texto) ? digitos(texto) : "";
  return clientes.flatMap(cliente => {
    if (!cliente.ativo || !clientClassificationMatchesArea(cliente.classificacao, area)) return [];
    const nomes = [normalizar(cliente.razao_social), normalizar(cliente.nome_fantasia)];
    const email = normalizar(cliente.email);
    const ids = [cliente.cpf_cnpj, cliente.telefone, cliente.telefone2].map(digitos);
    const exato = nomes.includes(texto) || email === texto || Boolean(numero && ids.includes(numero));
    const prefixo = nomes.some(nome => nome.startsWith(texto));
    if (!exato && !prefixo && !nomes.some(nome => nome.includes(" " + texto)) && !email.startsWith(texto)
        && !(numero && ids.some(id => id.startsWith(numero)))) return [];
    return [{ cliente, ordem: exato ? 0 : prefixo ? 1 : 2 }];
  }).sort((a, b) => a.ordem - b.ordem ||
    (a.cliente.nome_fantasia || a.cliente.razao_social).localeCompare(b.cliente.nome_fantasia || b.cliente.razao_social, "pt-BR")
    || a.cliente.id.localeCompare(b.cliente.id)).slice(0, 20).map(row => row.cliente);
}

export function useBuscaClientesPdv(busca: string, enabled = true) {
  const { user, funcionario, activeTenant } = useAuth();
  const apiSession = usePdvCustomerApiSession();
  const useCore = import.meta.env.DEV && import.meta.env.VITE_DEV_PDV_CUSTOMER_PROVIDER === "core";
  const coreAuthorized = Boolean(apiSession && user && funcionario && activeTenant &&
    apiSession.employeeId.toLowerCase() === funcionario.id.toLowerCase() && apiSession.tenantId.toLowerCase() === activeTenant.id.toLowerCase() &&
    Date.now() < apiSession.expiresAt);
  const { activeArea } = useWorkspace();
  const { isOperationalOnline } = useOfflineRuntime();
  const offlineAuthorizationRequired = Boolean(useCore && coreAuthorized && !isOperationalOnline && !apiSession?.offlineAreas.includes(activeArea));
  const canSearch = !useCore || (coreAuthorized && !offlineAuthorizationRequired);
  const termo = busca.trim();
  const [termoEstavel, setTermoEstavel] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setTermoEstavel(termo), 120);
    return () => window.clearTimeout(timer);
  }, [termo]);
  // O pacote offline possui sua própria atualização em segundo plano.
  const local = useQuery({ ...clientCatalogQuery(user?.id, activeTenant?.id, activeArea), enabled: false });
  const resultadosLocais = useMemo(() => canSearch && !isOperationalOnline && enabled && local.data
    ? buscarLocal(local.data, termo, activeArea) : [], [canSearch, isOperationalOnline, enabled, local.data, termo, activeArea]);
  const online = usePdvCustomerOnlineSearch({
    actorId: user?.id,
    tenantId: activeTenant?.id,
    area: activeArea,
    term: termoEstavel,
    enabled: canSearch && enabled && isOperationalOnline && Boolean(termo && termo === termoEstavel),
    cacheScope: useCore ? apiSession?.cacheScope ?? "no-auth" : undefined,
    staleTimeMs: useCore ? 0 : undefined,
    gcTimeMs: useCore ? 0 : undefined,
    search: async ({ tenantId, area, term }, signal) => {
      if (useCore) {
        if (!coreAuthorized || !apiSession || Date.now() >= apiSession.expiresAt) throw new Error("Autenticação da API necessária.");
        return (await apiSession.search({ tenantId, area, term }, signal)).items;
      }
      const { data, error } = await supabase.rpc("buscar_clientes_pdv", {
        _empresa: tenantId, _area: area, _termo: term,
      }).abortSignal(signal);
      if (error) throw error;
      return (data ?? []) as ResumoCliente[];
    },
  });
  return {
    clientes: !canSearch ? [] : isOperationalOnline ? (termo === termoEstavel ? online.data ?? [] : []) : resultadosLocais,
    isLoading: canSearch && isOperationalOnline && Boolean(termo) && (termo !== termoEstavel || online.isLoading || (useCore && online.isFetching)),
    isError: (!canSearch && enabled && Boolean(termo)) || (isOperationalOnline && termo === termoEstavel && online.isError),
    authRequired: useCore && !coreAuthorized,
    offlineAuthorizationRequired,
    refetch: online.refetch,
    catalogoLocal: canSearch ? local.data : undefined,
  };
}
