import { createClient } from "https://esm.sh/@supabase/supabase-js@2.90.1";
import { requireAdmin } from "../_shared/auth.ts";
import {
  handlePreflight,
  jsonResponse,
  readJsonBody,
  requireJsonPost,
} from "../_shared/http.ts";

const TABLES = [
  "clientes",
  "enderecos_clientes",
  "configuracoes_cliente",
  "configuracoes_pagamento_cliente",
  "produtos",
  "precos_especiais",
  "funcionarios",
  "motoristas",
  "veiculos",
  "fornecedores",
  "estoque_produtos",
  "contratos_aluguel",
  "itens_contrato_aluguel",
  "modulo_permissoes",
  "ordens_servico",
  "itens_ordem_servico",
  "lancamentos",
  "itens_lancamento",
  "lancamentos_cliente",
  "itens_lancamento_cliente",
  "agendamentos",
  "eventos_agenda",
  "rotas_entrega",
  "paradas_rota",
  "movimentacoes_estoque",
  "orcamentos",
  "mensagens_log",
  "notificacoes_enviadas",
  "faturas",
  "lancamentos_fatura",
  "contas_pagar",
  "caixas",
  "caixa_movimentacoes",
  "asaas_charges",
  "asaas_webhook_events",
  "folha_pagamento",
  "folha_beneficios",
  "historico_envios",
  "lotes_producao",
  "lotes_ordens",
  "historico_producao",
] as const;

const TABLE_SET = new Set<string>(TABLES);
const EXPORT_PAGE_SIZE = 500;
const EXPORT_MAX_ROWS_PER_TABLE = 100_000;
type Operation = "stats" | "export-manifest" | "export-page" | "import-page" | "delete-table" | "delete-tables" | "delete-test-data" | "delete-all";

interface DataAdminRequest {
  operation?: Operation;
  expectedTenantId?: string;
  table?: string;
  offset?: number;
  records?: Array<Record<string, unknown>>;
}

function destructiveOperationsEnabled(): boolean {
  return Deno.env.get("ENABLE_DESTRUCTIVE_DATA_ADMIN") === "true";
}

function validTable(value: unknown): value is string {
  return typeof value === "string" && TABLE_SET.has(value);
}

Deno.serve(async (req) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  const invalidRequest = requireJsonPost(req);
  if (invalidRequest) return invalidRequest;

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(req, { error: "Serviço temporariamente indisponível" }, 503);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const authorization = await requireAdmin(req, supabase);
  if (!authorization.ok) return authorization.response;

  const parsedBody = await readJsonBody(req, 2_000_000);
  if (!parsedBody.ok) return parsedBody.response;
  if (!parsedBody.value || typeof parsedBody.value !== "object" || Array.isArray(parsedBody.value)) {
    return jsonResponse(req, { error: "JSON inválido" }, 400);
  }
  const body = parsedBody.value as DataAdminRequest;
  if (body.expectedTenantId !== undefined && body.expectedTenantId !== authorization.tenantId) {
    return jsonResponse(req, { error: "A empresa ativa mudou. Reabra a ferramenta na empresa desejada." }, 409);
  }

  // This endpoint is shared by live tenants. Table-wide deletion cannot
  // distinguish real records from fixtures and is never available here.
  if (body.operation === "delete-table" || body.operation === "delete-tables"
    || body.operation === "delete-test-data" || body.operation === "delete-all") {
    return jsonResponse(req, { error: "A limpeza por tabela está bloqueada para proteger dados reais." }, 403);
  }

  try {
    if (body.operation === "stats") {
      const counts: Record<string, number> = {};
      const concurrency = 4;
      for (let start = 0; start < TABLES.length; start += concurrency) {
        const batch = TABLES.slice(start, start + concurrency);
        const results = await Promise.all(batch.map(async table => {
          const { count, error } = await supabase.from(table)
            .select("id", { count: "exact", head: true })
            .eq("tenant_id", authorization.tenantId);
          if (error || count === null) throw new Error("Falha ao contar registros em " + table);
          return [table, count] as const;
        }));
        for (const [table, count] of results) counts[table] = count;
      }
      return jsonResponse(req, {
        data: {
          counts,
          destructiveEnabled: destructiveOperationsEnabled(),
          canDeleteTestData: false,
        },
      });
    }

    if (body.operation === "export-manifest") {
      return jsonResponse(req, {
        data: {
          formatVersion: 1,
          scope: "tenant-operational-partial",
          tables: TABLES,
          pageSize: EXPORT_PAGE_SIZE,
          maxRowsPerTable: EXPORT_MAX_ROWS_PER_TABLE,
          exclusions: [
            "Outras tabelas public fora desta lista, incluindo compras, PDV e configurações",
            "auth, Storage (metadados e objetos) e outros schemas",
          ],
          consistency: "Leituras sequenciais; não há snapshot transacional entre tabelas",
        },
      });
    }

    if (body.operation === "export-page") {
      if (!validTable(body.table)) return jsonResponse(req, { error: "Tabela inválida" }, 400);
      const offset = body.offset ?? 0;
      if (!Number.isInteger(offset) || offset < 0 || offset > EXPORT_MAX_ROWS_PER_TABLE || offset % EXPORT_PAGE_SIZE !== 0) {
        return jsonResponse(req, { error: "Página de exportação inválida" }, 400);
      }
      const { data, count, error } = await supabase
        .from(body.table)
        .select("*", { count: "exact" })
        .eq("tenant_id", authorization.tenantId)
        .range(offset, offset + EXPORT_PAGE_SIZE - 1)
        .order("id", { ascending: true });
      if (error) throw error;
      if (count === null) throw new Error("Contagem indisponível");
      return jsonResponse(req, { data: { rows: data ?? [], count } });
    }

    if (body.operation === "import-page") {
      if (!destructiveOperationsEnabled()) {
        return jsonResponse(req, { error: "Importação desabilitada neste ambiente" }, 403);
      }
      if (!validTable(body.table)) return jsonResponse(req, { error: "Tabela inválida" }, 400);
      if (!Array.isArray(body.records) || body.records.length < 1 || body.records.length > 250) {
        return jsonResponse(req, { error: "Lote de importação inválido" }, 400);
      }
      if (body.records.some((record) => !record || Array.isArray(record) || typeof record !== "object")) {
        return jsonResponse(req, { error: "Registros de importação inválidos" }, 400);
      }

      if (body.records.some((record) =>
        typeof record.tenant_id === "string" && record.tenant_id !== authorization.tenantId
      )) {
        return jsonResponse(req, { error: "O lote contém dados de outra empresa" }, 403);
      }
      const tenantRecords: Array<Record<string, unknown> & { tenant_id: string }> = body.records.map((record) => ({
        ...record,
        tenant_id: authorization.tenantId,
      }));
      const importedIds = tenantRecords
        .map((record) => record.id)
        .filter((id): id is string => typeof id === "string");
      if (importedIds.length > 0) {
        const { data: existingRecords, error: existingError } = await supabase
          .from(body.table)
          .select("id, tenant_id")
          .in("id", importedIds);
        if (existingError) throw existingError;
        if ((existingRecords ?? []).some((record) => record.tenant_id !== authorization.tenantId)) {
          return jsonResponse(req, { error: "Um identificador do lote pertence a outra empresa" }, 403);
        }
      }
      const { error } = await supabase
        .from(body.table)
        .upsert(tenantRecords, { onConflict: "id", ignoreDuplicates: false });
      if (error) throw error;
      return jsonResponse(req, { data: { imported: body.records.length } });
    }

    return jsonResponse(req, { error: "Operação inválida" }, 400);
  } catch (error) {
    const errorCode =
      typeof error === "object" && error && "code" in error ? String(error.code) : "unexpected";
    console.error("Falha na administração de dados", {
      operation: body.operation,
      table: body.table,
      errorCode,
    });
    return jsonResponse(req, { error: "Não foi possível concluir a operação" }, 500);
  }
});
