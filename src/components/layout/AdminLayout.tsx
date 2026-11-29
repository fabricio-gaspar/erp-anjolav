import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Building2,
  Menu,
  LogOut,
  Moon,
  Sun,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { useAdminContext } from "@/contexts/AdminContext";
import { useAuth } from "@/contexts/AuthContext";
import { useThemeMode } from "@/contexts/ThemeModeContext";
import { ADMIN_ROUTES, toAdminPermissionRoute } from "@/lib/adminRoutes";
import { adminScopedHref, legacyAreaFromOperation, OPERATION_LABELS, OPERATION_TYPES } from "@/lib/operations";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useNavigationAccess } from "@/hooks/usePermissoesUsuario";
import { useAccessibleWorkspaces } from "@/hooks/useAccessibleWorkspaces";

interface AdminLayoutProps {
  title?: string;
  subtitle?: string;
  children?: React.ReactNode;
}

export function AdminLayout({ title, subtitle, children }: AdminLayoutProps) {
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    mainRef.current?.scrollTo(0, 0);
  }, [location.pathname]);
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();
  const {
    activeTenant,
    tenants,
    funcionario,
    user,
    signOut,
    switchTenant,
  } = useAuth();
  const { isDark, toggleMode } = useThemeMode();
  const { canAccessRoute, isLoading: isLoadingAccess } = useNavigationAccess();
  const access = useAccessibleWorkspaces();
  const {
    operation,
    setOperation,
  } = useAdminContext();
  const content = children || <Outlet />;
  const displayName = funcionario?.nome || user?.email?.split("@")[0] || "Usuário";
  const availableOperations = OPERATION_TYPES.filter(value => access.areas[legacyAreaFromOperation(value)]);
  const selectedOperation = operation === "all" || availableOperations.includes(operation) ? operation : "all";

  useEffect(() => {
    if (access.isSuccess && selectedOperation !== operation) setOperation("all");
  }, [access.isSuccess, operation, selectedOperation, setOperation]);

  const navigation = useMemo(() => {
    const hub = ADMIN_ROUTES.find((route) => route.path === "/admin/relatorios/central");
    const hasHub = !isLoadingAccess && !!hub && canAccessRoute(toAdminPermissionRoute(hub));
    const consolidatedReports = new Set(["/admin/relatorios", "/admin/relatorios/quilometragem"]);
    const visible = ADMIN_ROUTES.filter((route) => !route.hiddenFromNavigation && (isLoadingAccess || canAccessRoute(toAdminPermissionRoute(route))) && !(hasHub && consolidatedReports.has(route.path)));
    return visible.reduce<Array<{ section: string; routes: typeof visible }>>((groups, route) => {
      const current = groups.at(-1);
      if (current?.section === route.section) {
        current.routes.push(route);
      } else {
        groups.push({ section: route.section, routes: [route] });
      }
      return groups;
    }, []);
  }, [canAccessRoute, isLoadingAccess]);

  const isActive = (path: string) => location.pathname === path || (path === "/admin/relatorios/central" && ["/admin/relatorios", "/admin/relatorios/quilometragem"].includes(location.pathname));

  const handleTenantChange = async (tenantId: string) => {
    if (tenantId === activeTenant?.id) return;
    const { error } = await switchTenant(tenantId);
    if (!error) navigate("/admin/visao-geral", { replace: true });
  };

  const handleSignOut = async () => {
    await signOut();
    navigate("/login/central", { replace: true });
  };

  const currentSection = ADMIN_ROUTES.find((route) => route.path === location.pathname)?.section;
  const navigationItems = navigation.map((group) => (
    <Fragment key={group.section}>
      <p className="admin-nav-group">{group.section}</p>
      {group.routes.map((route) => {
        const Icon = route.icon;
        return (
          <Link key={route.path} to={adminScopedHref(route.path, selectedOperation)}
            className="admin-nav-link" aria-current={isActive(route.path) ? "page" : undefined}
            onClick={() => setMenuOpen(false)}>
            <Icon aria-hidden="true" />
            {route.label}
          </Link>
        );
      })}
    </Fragment>
  ));

  return (
    <div className="admin-app-shell flex min-h-screen w-full min-w-0 bg-background">
      <aside className="admin-rail admin-sidebar">
        <div className="admin-brand">
          <Building2 aria-hidden="true" />
          <div><strong>AnjoLav</strong><span>Administração</span></div>
        </div>
        <nav aria-label="Navegação administrativa" className="admin-nav">{navigationItems}</nav>
        <div className="admin-session">
          <strong>{displayName}</strong>
          <span>{funcionario?.cargo || "Acesso autorizado"}</span>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="admin-topbar">
          <div className="admin-topbar-title">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="admin-menu-toggle" aria-label="Abrir menu administrativo">
                  <Menu aria-hidden="true" />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                className="admin-rail admin-menu-sheet"
                aria-describedby={undefined}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setMenuOpen(false);
                  }
                }}
              >
                <SheetTitle className="admin-menu-title">Menu administrativo</SheetTitle>
                <nav aria-label="Navegação administrativa móvel" className="admin-nav">{navigationItems}</nav>
              </SheetContent>
            </Sheet>
            <div className="min-w-0">
              <p className="truncate font-semibold">{currentSection || title || "Painel administrativo"}</p>
              {subtitle && <p className="hidden truncate text-xs text-muted-foreground sm:block">{subtitle}</p>}
            </div>
          </div>
          <div className="admin-context">
            {activeTenant && (
              <label className="admin-context-field">
                <span>Empresa</span>
                <select aria-label="Empresa ativa" value={activeTenant.id}
                  onChange={(event) => void handleTenantChange(event.target.value)}>
                  {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
                </select>
              </label>
            )}
            <label className="admin-context-field">
              <span>Operação</span>
              <select aria-label="Operação" value={selectedOperation} disabled={!access.isSuccess}
                onChange={(event) => setOperation(event.target.value as typeof operation)}>
                <option value="all">Geral</option>
                {availableOperations.map((type) => <option key={type} value={type}>{OPERATION_LABELS[type]}</option>)}
              </select>
            </label>
          </div>
          <div className="admin-session-actions">
            <Button type="button" variant="ghost" size="icon" onClick={toggleMode}
              aria-label={isDark ? "Ativar modo diurno" : "Ativar modo noturno"}>
              {isDark ? <Sun /> : <Moon />}
            </Button>
            <Button type="button" variant="ghost" size="icon" onClick={() => void handleSignOut()} aria-label="Sair">
              <LogOut />
            </Button>
          </div>
        </header>
        <main ref={mainRef} className="admin-app-main min-w-0 w-full flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="admin-app-content mx-auto min-h-full w-full max-w-[1920px]">{content}</div>
        </main>
      </div>
    </div>
  );
}
