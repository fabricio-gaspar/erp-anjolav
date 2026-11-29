import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { useOfflineRuntime } from "@/contexts/OfflineRuntimeContext";
import { clientCatalogQuery } from "@/lib/clientCatalogQuery";
import { clientClassificationMatchesArea } from "@/lib/operations";
import { supabase } from "@/integrations/supabase/client";
import type { Cliente } from "@/hooks/useClientes";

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
  const { user, activeTenant } = useAuth();
  const { activeArea } = useWorkspace();
  const { isOperationalOnline } = useOfflineRuntime();
  const termo = busca.trim();
  const [termoEstavel, setTermoEstavel] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setTermoEstavel(termo), 120);
    return () => window.clearTimeout(timer);
  }, [termo]);
  // O pacote offline possui sua própria atualização em segundo plano.
  const local = useQuery({ ...clientCatalogQuery(user?.id, activeTenant?.id, activeArea), enabled: false });
  const resultadosLocais = useMemo(() => !isOperationalOnline && enabled && local.data
    ? buscarLocal(local.data, termo, activeArea) : [], [isOperationalOnline, enabled, local.data, termo, activeArea]);
  const online = useQuery({
    queryKey: ["client-directory", "pdv", user?.id, activeTenant?.id, activeArea, termoEstavel],
    enabled: enabled && isOperationalOnline && Boolean(user && activeTenant && activeArea !== "central" && termo && termo === termoEstavel),
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      if (!activeTenant || !user || activeArea === "central" || !termoEstavel) return [];
      const { data, error } = await supabase.rpc("buscar_clientes_pdv", {
        _empresa: activeTenant.id, _area: activeArea, _termo: termoEstavel,
      }).abortSignal(signal);
      if (error) throw error;
      return (data ?? []) as ResumoCliente[];
    },
  });
  return {
    clientes: isOperationalOnline ? (termo === termoEstavel ? online.data ?? [] : []) : resultadosLocais,
    isLoading: isOperationalOnline && Boolean(termo) && (termo !== termoEstavel || online.isLoading),
    isError: isOperationalOnline && termo === termoEstavel && online.isError,
    refetch: online.refetch,
    catalogoLocal: local.data,
  };
}
