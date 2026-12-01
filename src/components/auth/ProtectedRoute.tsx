import { ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useOptionalCoreAuth } from "@/dev/CoreAuthProvider";
import { coreCustomerWriteEnabled } from "@/dev/coreDevMode";
import { useAuth } from "@/contexts/AuthContext";
import { useAreaAccess } from "@/hooks/useAreaAccess";
import { useIsAdmin, usePermissaoModulo } from "@/hooks/usePermissoesUsuario";
import type { ModulePermissionKey, RoutePermissionRequirement } from "@/lib/authorization";
import { AlertTriangle, Loader2, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getLoginPath } from "@/lib/loginRouting";

interface ProtectedRouteProps {
  children: ReactNode;
  requiredArea?: "central" | "industrial" | "residencial";
  requiredModule?: ModulePermissionKey | RoutePermissionRequirement;
  adminOnly?: boolean;
  platformAdminOnly?: boolean;
}

// In the core bridge the API has not supplied legacy area/module permissions,
// and legacy screens still depend on Supabase. Never render them on inference.
export function ProtectedRoute(props: ProtectedRouteProps) {
  const { provider } = useAuth();
  return provider === "core" ? <CoreProtectedRoute {...props} /> : <SupabaseProtectedRoute {...props} />;
}

function CoreProtectedRoute({ children, requiredArea, requiredModule, adminOnly, platformAdminOnly }: ProtectedRouteProps) {
  const { authenticated, loading, mfaChallengeRequired, authPhase, activeTenant, cacheScope, signOut } = useAuth();
  const core = useOptionalCoreAuth();
  const location = useLocation();
  const paths: Record<string, "residencial" | "industrial"> = {
    "/residencial/clientes": "residencial", "/industrial/clientes": "industrial",
    "/pdv/domestico/clientes": "residencial", "/pdv/industrial/clientes": "industrial",
  };
  const area = paths[location.pathname];
  const modules = typeof requiredModule === "string" ? [requiredModule] : requiredModule ?? [];
  const eligible = coreCustomerWriteEnabled() && !!area && requiredArea === area &&
    modules.length === 1 && modules[0] === "clientes" && !adminOnly && !platformAdminOnly;
  const access = useQuery({
    queryKey: ["core-customer-route", cacheScope, activeTenant?.id, area],
    enabled: eligible && authenticated && !!cacheScope && !!activeTenant?.id && !!core,
    retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      if (!core || !activeTenant?.id || !area) throw new Error("Contexto indisponível.");
      await core.directory({ tenantId: activeTenant.id, area, term: "" }, signal);
      return true;
    },
  });
  if (loading) return <div role="status">Validando sessão…</div>;
  if (mfaChallengeRequired) return <Navigate to="/mfa" state={{ from: location }} replace />;
  if (authPhase === "invalid") return <div role="alert">Contexto de autenticação inválido. <Button onClick={() => void signOut()}>Sair</Button></div>;
  if (!authenticated) return <Navigate to={getLoginPath(location.pathname, requiredArea)} state={{ from: location }} replace />;
  if (eligible) {
    if (!core || !cacheScope || !activeTenant?.id || access.isError) return <main role="alert">Não foi possível verificar o acesso a clientes nesta empresa e operação.</main>;
    if (access.isPending || access.isFetching) return <main role="status">Verificando acesso a clientes…</main>;
    if (access.data === true) return <>{children}</>;
  }
  return <div className="min-h-screen flex items-center justify-center bg-background p-4" role="alert">
    <div className="w-full max-w-md rounded-xl border bg-card p-6 text-center">
      <h1 className="text-xl font-bold">Módulo ainda indisponível no DEV próprio</h1>
      <p className="mt-2 text-sm text-muted-foreground">A sessão foi autenticada. Este módulo aguarda autorização e integração de dados pela API própria.</p>
      {coreCustomerWriteEnabled() && <div className="mt-4 flex justify-center gap-2"><Button asChild variant="outline"><Link to="/residencial/clientes">Clientes domésticos</Link></Button><Button asChild variant="outline"><Link to="/industrial/clientes">Clientes industriais</Link></Button></div>}
      <Button className="mt-6" onClick={() => void signOut()}>Sair</Button>
    </div>
  </div>;
}

function SupabaseProtectedRoute({
  children,
  requiredArea,
  requiredModule,
  adminOnly = false,
  platformAdminOnly = false,
}: ProtectedRouteProps) {
  const { session, funcionario, isPlatformAdmin, loading, mfaChallengeRequired, signOut } = useAuth();
  const location = useLocation();
  const {
    data: hasAreaAccess,
    isLoading: checkingArea,
    isError: areaCheckFailed,
  } = useAreaAccess(requiredArea);
  const modulePermission = usePermissaoModulo(requiredModule);
  const adminPermission = useIsAdmin();

  if (
    loading ||
    checkingArea ||
    modulePermission.isLoading ||
    (adminOnly && adminPermission.isLoading)
  ) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
          <p className="text-muted-foreground">Carregando...</p>
        </div>
      </div>
    );
  }

  if (!session) {
    // Redirect to login, preserving the intended destination
    const loginPath = getLoginPath(location.pathname, requiredArea);
    return <Navigate to={loginPath} state={{ from: location }} replace />;
  }

  if (mfaChallengeRequired && location.pathname !== "/mfa") {
    return <Navigate to="/mfa" state={{ from: location }} replace />;
  }

  const accessCheckFailed =
    areaCheckFailed || modulePermission.isError || (adminOnly && adminPermission.isError);
  const accessDenied =
    !funcionario ||
    (requiredArea && hasAreaAccess !== true) ||
    (requiredModule && !modulePermission.allowed) ||
    (adminOnly && adminPermission.data !== true) ||
    (platformAdminOnly && !isPlatformAdmin);

  if (accessCheckFailed || accessDenied) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <div className="w-full max-w-md rounded-xl border bg-card p-6 text-center shadow-sm">
          <AlertTriangle className="mx-auto mb-4 h-10 w-10 text-destructive" />
          <h1 className="text-xl font-bold">
            {accessCheckFailed ? "Não foi possível validar seu acesso" : "Acesso não autorizado"}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {accessCheckFailed
              ? "Tente novamente. Se o problema continuar, contate o administrador."
              : !funcionario
                ? "Sua conta não possui um vínculo ativo com um funcionário."
                : platformAdminOnly
                ? "Esta área é exclusiva para administradores da plataforma."
                : adminOnly
                ? "Esta área é exclusiva para administradores."
                : "Seu usuário não possui permissão para acessar esta área ou módulo."}
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Button variant="outline" onClick={() => window.history.back()}>
              Voltar
            </Button>
            <Button onClick={() => void signOut()}>
              <LogOut className="mr-2 h-4 w-4" />
              Sair
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
