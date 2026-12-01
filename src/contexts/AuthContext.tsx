import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from "react";
import { Session, User } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { limparCacheFinanceiroAgregado } from "@/lib/financeiroDashboardState";
import { presentAuthError } from "@/lib/authErrorPresentation";
import { clearAllScopedDrafts } from "@/lib/scopedDraft";
import { isOfflineLikeError, OFFLINE_QUERY_CACHE_MAX_AGE_MS } from "@/lib/offlinePolicy";
import {
  clearOfflineSessionCache,
  loadOfflineAuthSnapshot,
  saveOfflineAuthSnapshot,
} from "@/lib/offlineStore";
import { toast } from "sonner";
import { coreLegacyAuthEnabled } from "@/dev/coreDevMode";
import { useCoreAuth } from "@/dev/CoreAuthProvider";

interface Funcionario {
  id: string;
  nome: string;
  cargo: string;
  email: string | null;
  avatar_url: string | null;
  departamento: string | null;
}

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  role: "owner" | "admin" | "member";
  active: boolean;
}

interface TenantContext {
  activeTenantId: string | null;
  tenants: TenantSummary[];
  isPlatformAdmin: boolean;
}

export interface AuthSecurityContext {
  tenantId: string | null;
  isAdmin: boolean;
  requireMfaForAdmins: boolean;
  currentAal: "aal1" | "aal2" | null;
  mfaSatisfied: boolean;
  policyUpdatedAt: string | null;
}

const EMPTY_SECURITY_CONTEXT: AuthSecurityContext = {
  tenantId: null,
  isAdmin: false,
  requireMfaForAdmins: false,
  currentAal: null,
  mfaSatisfied: true,
  policyUpdatedAt: null,
};

interface AuthContextType {
  provider: "supabase" | "core";
  authenticated: boolean;
  authPhase: "signed_out" | "challenge" | "authenticated" | "invalid";
  restoreSession?: () => Promise<void>;
  cacheScope?: string;
  session: Session | null;
  user: User | null;
  funcionario: Funcionario | null;
  activeTenant: TenantSummary | null;
  tenants: TenantSummary[];
  isPlatformAdmin: boolean;
  security: AuthSecurityContext;
  mfaChallengeRequired: boolean;
  loading: boolean;
  signIn: (login: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  signOutAllSessions: () => Promise<void>;
  revokeOtherSessions: () => Promise<{ error: Error | null }>;
  refreshSecurityContext: () => Promise<AuthSecurityContext>;
  resetPassword: (email: string) => Promise<{ error: Error | null }>;
  updatePassword: (password: string) => Promise<{ error: Error | null }>;
  switchTenant: (tenantId: string) => Promise<{ error: Error | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  return coreLegacyAuthEnabled() ? <CoreLegacyAuthBridge>{children}</CoreLegacyAuthBridge> : <SupabaseAuthProvider>{children}</SupabaseAuthProvider>;
}

function SupabaseAuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [funcionario, setFuncionario] = useState<Funcionario | null>(null);
  const [tenantContext, setTenantContext] = useState<TenantContext>({
    activeTenantId: null,
    tenants: [],
    isPlatformAdmin: false,
  });
  const [security, setSecurity] = useState<AuthSecurityContext>(EMPTY_SECURITY_CONTEXT);
  const [loading, setLoading] = useState(true);

  // Fetch funcionario data linked to user
  const fetchFuncionario = useCallback(async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from("funcionarios")
        .select("id, nome, cargo, email, avatar_url, departamento")
        .eq("user_id", userId)
        .eq("ativo", true)
        .maybeSingle();

      if (error) {
        console.error("Error fetching funcionario:", error);
        throw error;
      }

      return data;
    } catch (err) {
      console.error("Error in fetchFuncionario:", err);
      throw err;
    }
  }, []);

  const normalizeTenantContext = useCallback((value: unknown): TenantContext => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { activeTenantId: null, tenants: [], isPlatformAdmin: false };
    }
    const source = value as Record<string, unknown>;
    const tenants = Array.isArray(source.tenants)
      ? source.tenants.filter((candidate): candidate is TenantSummary => {
          if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return false;
          const tenant = candidate as Record<string, unknown>;
          return typeof tenant.id === "string" && typeof tenant.name === "string" &&
            typeof tenant.slug === "string" && ["owner", "admin", "member"].includes(String(tenant.role));
        }).map((tenant) => ({ ...tenant, active: tenant.active === true }))
      : [];
    return {
      activeTenantId: typeof source.activeTenantId === "string" ? source.activeTenantId : null,
      tenants,
      isPlatformAdmin: source.platformAdmin === true,
    };
  }, []);

  const fetchTenantContext = useCallback(async (): Promise<TenantContext> => {
    const { data, error } = await supabase.rpc("get_my_tenant_context");
    if (error) throw error;
    const context = normalizeTenantContext(data);
    if (!context.activeTenantId || !context.tenants.some((tenant) => tenant.id === context.activeTenantId)) {
      throw new Error("Usuário sem empresa ativa autorizada");
    }
    return context;
  }, [normalizeTenantContext]);

  const normalizeSecurityContext = useCallback((value: unknown): AuthSecurityContext => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("Contexto de segurança inválido");
    }
    const source = value as Record<string, unknown>;
    const currentAal = source.currentAal === "aal2" ? "aal2" : "aal1";
    return {
      tenantId: typeof source.tenantId === "string" ? source.tenantId : null,
      isAdmin: source.isAdmin === true,
      requireMfaForAdmins: source.requireMfaForAdmins === true,
      currentAal,
      mfaSatisfied: source.mfaSatisfied === true,
      policyUpdatedAt: typeof source.policyUpdatedAt === "string" ? source.policyUpdatedAt : null,
    };
  }, []);

  const fetchSecurityContext = useCallback(async (): Promise<AuthSecurityContext> => {
    const { data, error } = await supabase.rpc("get_my_security_context");
    if (error) throw error;
    const context = normalizeSecurityContext(data);
    if (!context.tenantId) throw new Error("Empresa ativa não encontrada no contexto de segurança");
    return context;
  }, [normalizeSecurityContext]);

  const loadUserContext = useCallback(async (userId: string) => {
    try {
      const [employee, tenants, securityContext] = await Promise.all([
        fetchFuncionario(userId),
        fetchTenantContext(),
        fetchSecurityContext(),
      ]);
      setFuncionario(employee);
      setTenantContext(tenants);
      setSecurity(securityContext);
      await saveOfflineAuthSnapshot({
        userId,
        funcionario: employee,
        tenantContext: tenants,
        security: securityContext,
        cachedAt: new Date().toISOString(),
      });
      return;
    } catch (error) {
      if (!isOfflineLikeError(error)) throw error;
      const cached = await loadOfflineAuthSnapshot<Funcionario | null, TenantContext, AuthSecurityContext>(userId);
      const cachedAt = cached ? Date.parse(cached.cachedAt) : Number.NaN;
      const activeTenantId = cached?.tenantContext.activeTenantId ?? null;
      const tenantIsValid = Boolean(
        activeTenantId && cached?.tenantContext.tenants.some((tenant) => tenant.id === activeTenantId && tenant.active),
      );
      if (
        !cached ||
        !Number.isFinite(cachedAt) ||
        Date.now() - cachedAt > OFFLINE_QUERY_CACHE_MAX_AGE_MS ||
        !tenantIsValid ||
        cached.security.tenantId !== activeTenantId
      ) {
        throw error;
      }
      setFuncionario(cached.funcionario);
      setTenantContext(cached.tenantContext);
      setSecurity(cached.security);
    }
  }, [fetchFuncionario, fetchSecurityContext, fetchTenantContext]);

  const refreshSecurityContext = useCallback(async () => {
    const nextSecurity = await fetchSecurityContext();
    setSecurity(nextSecurity);
    await queryClient.invalidateQueries({ queryKey: ["authorization"] });
    return nextSecurity;
  }, [fetchSecurityContext, queryClient]);

  useEffect(() => {
    // Set up auth state listener BEFORE checking session
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, currentSession) => {
        if (_event === "SIGNED_OUT") clearAllScopedDrafts();
        setSession(currentSession);
        setUser(currentSession?.user ?? null);

        if (currentSession?.user) {
          setLoading(true);
          // Use setTimeout to avoid Supabase client deadlock
          setTimeout(async () => {
            try {
              await loadUserContext(currentSession.user.id);
            } catch (error) {
              console.error("Não foi possível carregar o contexto da empresa", error);
              setFuncionario(null);
              setTenantContext({ activeTenantId: null, tenants: [], isPlatformAdmin: false });
              setSecurity(EMPTY_SECURITY_CONTEXT);
            } finally {
              setLoading(false);
            }
          }, 0);
        } else {
          setFuncionario(null);
          setTenantContext({ activeTenantId: null, tenants: [], isPlatformAdmin: false });
          setSecurity(EMPTY_SECURITY_CONTEXT);
          setLoading(false);
        }
      }
    );

    // Then check for existing session
    supabase.auth
      .getSession()
      .then(async ({ data: { session: existingSession }, error }) => {
        if (error) throw error;
        setSession(existingSession);
        setUser(existingSession?.user ?? null);

        if (existingSession?.user) {
          await loadUserContext(existingSession.user.id);
        } else {
          setFuncionario(null);
          setTenantContext({ activeTenantId: null, tenants: [], isPlatformAdmin: false });
          setSecurity(EMPTY_SECURITY_CONTEXT);
        }
      })
      .catch(() => {
        console.error("Não foi possível restaurar a sessão do usuário");
        setSession(null);
        setUser(null);
        setFuncionario(null);
        setTenantContext({ activeTenantId: null, tenants: [], isPlatformAdmin: false });
        setSecurity(EMPTY_SECURITY_CONTEXT);
      })
      .finally(() => setLoading(false));

    return () => {
      subscription.unsubscribe();
    };
  }, [loadUserContext]);

  const signIn = async (login: string, password: string) => {
    try {
      const { data, error } = await supabase.functions.invoke<{
        data?: { access_token: string; refresh_token: string };
        error?: string;
      }>("sign-in", { body: { login, password } });

      if (!error && data?.data) {
        const { error: sessionError } = await supabase.auth.setSession(data.data);
        if (sessionError) throw sessionError;

        toast.success("Login realizado com sucesso!");
        return { error: null };
      }

      // A função permite login por nome de usuário, mas instalações novas podem
      // ainda não ter a Edge Function publicada. Para e-mails, o Supabase Auth
      // oferece o mesmo fluxo de forma nativa e mantém o sistema utilizável.
      if (login.includes("@")) {
        const { error: passwordError } = await supabase.auth.signInWithPassword({
          email: login,
          password,
        });
        if (!passwordError) {
          toast.success("Login realizado com sucesso!");
          return { error: null };
        }
        toast.error(presentAuthError(passwordError).message);
        return { error: passwordError };
      }

      const signInError = error ?? new Error(data?.error || "Serviço de login indisponível");
      toast.error(presentAuthError(signInError).message);
      return { error: signInError };
    } catch (err) {
      const error = err as Error;
      toast.error(presentAuthError(error).message);
      return { error };
    }
  };

  const signOut = async () => {
    try {
      const signedOutUserId = session?.user.id ?? null;
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) throw error;
      clearAllScopedDrafts();
      queryClient.clear();
      if (signedOutUserId) await clearOfflineSessionCache(signedOutUserId);
      setFuncionario(null);
      setTenantContext({ activeTenantId: null, tenants: [], isPlatformAdmin: false });
      setSecurity(EMPTY_SECURITY_CONTEXT);
      toast.success("Logout realizado com sucesso!");
    } catch (err) {
      console.error("Error signing out:", err);
      toast.error("Erro ao fazer logout");
    }
  };

  const signOutAllSessions = async () => {
    try {
      const signedOutUserId = session?.user.id ?? null;
      const { error } = await supabase.auth.signOut({ scope: "global" });
      if (error) throw error;
      clearAllScopedDrafts();
      queryClient.clear();
      if (signedOutUserId) await clearOfflineSessionCache(signedOutUserId);
      setFuncionario(null);
      setTenantContext({ activeTenantId: null, tenants: [], isPlatformAdmin: false });
      setSecurity(EMPTY_SECURITY_CONTEXT);
      toast.success("Todas as sessões foram encerradas.");
    } catch (caught) {
      console.error("Error signing out all sessions:", caught);
      toast.error("Não foi possível encerrar todas as sessões.");
    }
  };

  const revokeOtherSessions = async () => {
    try {
      const { error } = await supabase.auth.signOut({ scope: "others" });
      if (error) throw error;
      toast.success("As outras sessões foram encerradas.");
      return { error: null };
    } catch (caught) {
      const error = caught instanceof Error ? caught : new Error("Não foi possível encerrar as outras sessões");
      toast.error(error.message);
      return { error };
    }
  };

  const switchTenant = async (tenantId: string) => {
    try {
      if (!session?.user || tenantId === tenantContext.activeTenantId) return { error: null };
      const { data, error } = await supabase.rpc("switch_active_tenant", { _tenant_id: tenantId });
      if (error) throw error;
      const nextContext = normalizeTenantContext(data);
      if (nextContext.activeTenantId !== tenantId) throw new Error("A empresa ativa não foi confirmada");

      limparCacheFinanceiroAgregado(queryClient);
      queryClient.clear();
      const nextEmployee = await fetchFuncionario(session.user.id);
      const nextSecurity = await fetchSecurityContext();
      setTenantContext(nextContext);
      setFuncionario(nextEmployee);
      setSecurity(nextSecurity);
      await saveOfflineAuthSnapshot({
        userId: session.user.id,
        funcionario: nextEmployee,
        tenantContext: nextContext,
        security: nextSecurity,
        cachedAt: new Date().toISOString(),
      });
      toast.success("Empresa alterada com segurança.");
      return { error: null };
    } catch (caught) {
      const error = caught instanceof Error ? caught : new Error("Não foi possível alterar a empresa");
      toast.error(error.message);
      return { error };
    }
  };

  const activeTenant = tenantContext.tenants.find(
    (tenant) => tenant.id === tenantContext.activeTenantId,
  ) ?? null;

  const resetPassword = async (email: string) => {
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });

      if (error) {
        console.error("Erro ao solicitar recuperação de senha:", error);
        toast.error("Não foi possível processar a solicitação. Tente novamente mais tarde.");
        return { error };
      }

      toast.success("Email de recuperação enviado! Verifique sua caixa de entrada.");
      return { error: null };
    } catch (err) {
      const error = err as Error;
      toast.error("Erro inesperado: " + error.message);
      return { error };
    }
  };

  const updatePassword = async (password: string) => {
    try {
      if (password.length < 6 || password.length > 128) {
        const error = new Error("A senha deve ter entre 6 e 128 caracteres.");
        toast.error(error.message);
        return { error };
      }

      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        console.error("Erro ao redefinir senha:", error);
        toast.error("Não foi possível redefinir a senha. Solicite um novo link.");
        return { error };
      }

      toast.success("Senha redefinida com sucesso.");
      return { error: null };
    } catch (err) {
      const error = err as Error;
      toast.error("Não foi possível redefinir a senha. Solicite um novo link.");
      return { error };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        provider: "supabase",
        authenticated: !!session,
        authPhase: session ? "authenticated" : "signed_out",
        session,
        user,
        funcionario,
        activeTenant,
        tenants: tenantContext.tenants,
        isPlatformAdmin: tenantContext.isPlatformAdmin,
        security,
        mfaChallengeRequired:
          security.isAdmin && security.requireMfaForAdmins && !security.mfaSatisfied,
        loading,
        signIn,
        signOut,
        signOutAllSessions,
        revokeOtherSessions,
        refreshSecurityContext,
        resetPassword,
        updatePassword,
        switchTenant,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// Core sessions are not Supabase sessions. Only the fields actually returned by
// the API are mapped; legacy operations remain disabled until separately ported.
function CoreLegacyAuthBridge({ children }: { children: ReactNode }) {
  const core = useCoreAuth();
  const queryClient = useQueryClient();
  const raw = core.state.context;
  const profile = raw?.profile;
  const tenant = raw?.tenantContext;
  const sec = raw?.securityContext;
  const tenants: TenantSummary[] = Array.isArray(tenant?.tenants)
    ? tenant.tenants.filter((item): item is TenantSummary => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const t = item as Record<string, unknown>;
      return typeof t.id === "string" && typeof t.name === "string" && typeof t.slug === "string" &&
        ["owner", "admin", "member"].includes(String(t.role)) && typeof t.active === "boolean";
    }) : [];
  const active = tenants.filter(item => item.id === tenant?.activeTenantId && item.active === true);
  const profileValid = profile && typeof profile.id === "string" && typeof profile.nome === "string" &&
    typeof profile.cargo === "string" && (profile.email === null || typeof profile.email === "string") &&
    (profile.avatar_url === null || typeof profile.avatar_url === "string") &&
    (profile.departamento === null || typeof profile.departamento === "string");
  const securityValid = sec && typeof sec.tenantId === "string" && sec.tenantId === tenant?.activeTenantId &&
    typeof sec.isAdmin === "boolean" && typeof sec.requireMfaForAdmins === "boolean" &&
    (sec.currentAal === "aal1" || sec.currentAal === "aal2") && typeof sec.mfaSatisfied === "boolean" &&
    (!sec.isAdmin || !sec.requireMfaForAdmins || (sec.currentAal === "aal2" && sec.mfaSatisfied === true));
  const authenticated = core.state.phase === "authenticated" && !!core.state.expiresAt &&
    core.state.expiresAt > Date.now() && !!profileValid && !!securityValid && active.length === 1;
  const funcionario: Funcionario | null = authenticated ? {
    id: profile.id as string, nome: profile.nome as string, cargo: profile.cargo as string,
    email: profile.email as string | null, avatar_url: profile.avatar_url as string | null,
    departamento: profile.departamento as string | null,
  } : null;
  const security: AuthSecurityContext = authenticated ? {
    tenantId: sec.tenantId as string, isAdmin: sec.isAdmin === true,
    requireMfaForAdmins: sec.requireMfaForAdmins === true, currentAal: sec.currentAal as "aal1" | "aal2",
    mfaSatisfied: sec.mfaSatisfied === true, policyUpdatedAt: typeof sec.policyUpdatedAt === "string" ? sec.policyUpdatedAt : null,
  } : { ...EMPTY_SECURITY_CONTEXT, mfaSatisfied: false };
  const unavailable = () => new Error("Operação indisponível na ponte DEV; requer migração e autorização próprias.");
  useEffect(() => { queryClient.clear(); }, [queryClient, core.state.cacheScope]);
  const signOut = async () => {
    try {
      if (core.state.phase === "challenge") core.cancelChallenge();
      else if (core.state.phase === "authenticated") await core.logout();
    } finally { queryClient.clear(); }
  };
  return <AuthContext.Provider value={{
    provider: "core", authenticated,
    authPhase: core.state.phase === "challenge" ? "challenge" : authenticated ? "authenticated" : core.state.phase === "authenticated" ? "invalid" : "signed_out",
    restoreSession: core.refresh, cacheScope: authenticated ? core.state.cacheScope : undefined,
    // Do not synthesize a Supabase User or Session from a core token.
    session: null, user: null, funcionario,
    activeTenant: authenticated ? active[0] : null, tenants: authenticated ? tenants : [],
    isPlatformAdmin: authenticated && tenant?.platformAdmin === true,
    security, mfaChallengeRequired: core.state.phase === "challenge", loading: core.busy,
    signIn: async (login, password) => {
      try { await core.login(login, password); return { error: null }; }
      catch (error) { return { error: error instanceof Error ? error : unavailable() }; }
    },
    signOut, signOutAllSessions: async () => { throw unavailable(); },
    revokeOtherSessions: async () => ({ error: unavailable() }),
    refreshSecurityContext: async () => { throw unavailable(); },
    resetPassword: async () => ({ error: unavailable() }),
    updatePassword: async () => ({ error: unavailable() }),
    switchTenant: async () => ({ error: unavailable() }),
  }}>{children}</AuthContext.Provider>;
}

// O hook compartilha o contexto no mesmo módulo para manter a API pública existente.
export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

export { CoreLegacyAuthBridge };
