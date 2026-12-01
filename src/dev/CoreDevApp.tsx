import CoreAdminFinanceSettings from "./CoreAdminFinanceSettings";
import { Fragment, lazy, Suspense, useCallback, useState } from "react";
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation, type Location } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/LoginForm";
import { MfaCodeInput } from "@/components/auth/MfaCodeInput";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getCanonicalPdvPath, getPdvFrontPath, type PdvArea } from "@/lib/authorization";
import { getLoginPath, getLoginPdvSector } from "@/lib/loginRouting";
import { getPdvReturnNavigation } from "@/lib/pdvNavigation";
import { CoreAuthProvider, useCoreAuth } from "./CoreAuthProvider";
import CorePdvCustomerSearch from "./CorePdvCustomerSearch";
import CorePdv from "./CorePdv";
import CoreEmployeeAdmin from "./CoreEmployeeAdmin";
import CoreChangePassword from "./CoreChangePassword";
import CoreCustomerDirectory from "./CoreCustomerDirectory";
import { coreAgendaEnabled, coreAdminActivationEnabled, coreCustomerDirectoryEnabled, coreCustomerWriteEnabled, coreDevOrigin, coreFilesEnabled, corePdvEnabled, coreStockEnabled, coreManualRecoveryEnabled, coreProductionEnabled, coreIndustrialBillingEnabled, coreSupplierDirectoryEnabled } from "./coreDevMode";
import { CoreForgotPassword, CorePasswordRecovery } from "./CorePasswordRecovery";
import CoreStock from "./CoreStock";
import CoreSupplierDirectory from "./CoreSupplierDirectory";
import type { SupplierScope } from "@/lib/coreSupplierDirectoryClient";
import CoreProduction from "./CoreProduction";
import CoreAgenda from "./CoreAgenda";
import CoreIndustrialBilling from "./CoreIndustrialBilling";
import CoreOrderAttachments from "./CoreOrderAttachments";
import { CoreAdminActivationConsume, CoreAdminActivationIssue } from "./CoreAdminActivation";
import type { ActivationSecret } from "./adminActivationFragment";

const CoreCustomerEditor = lazy(() => import("./CoreCustomerEditor"));

const pdvAreas = [
  { area: "residencial", label: "Doméstico" },
  { area: "industrial", label: "Industrial" },
] as const;

function coreLoginDestination(location: Location) {
  const from = location.state?.from as Partial<Location> | undefined;
  if (typeof from?.pathname === "string" && /^\/(?!\/)[^\\]*$/.test(from.pathname)) {
    return {
      pathname: from.pathname,
      search: typeof from.search === "string" ? from.search : "",
      hash: typeof from.hash === "string" ? from.hash : "",
      state: from.state,
    };
  }
  const sector = getLoginPdvSector(location.pathname, location.search);
  return {
    pathname: sector ? getPdvFrontPath(sector === "industrial" ? "industrial" : "residencial")
      : location.pathname === "/login/pdv" ? "/pdv/painel" : "/dev/inicio",
  };
}

function CoreLogin() {
  const auth = useCoreAuth();
  const location = useLocation();
  const { state, ...destination } = coreLoginDestination(location);
  if (auth.state.phase === "challenge") return <Navigate to="/mfa" replace state={{ from: { ...destination, state } }} />;
  if (auth.state.phase === "authenticated") return <Navigate to={destination} state={state} replace />;
  return <LoginForm
    signIn={async (login, password) => {
      try { await auth.login(login, password); return { error: null }; }
      catch (error) { return { error: error instanceof Error ? error : new Error("Acesso indisponível.") }; }
    }}
    navigateOnSuccess={false}
    showDevLink={false}
    notice={auth.notice}
    onRestore={auth.refresh}
  />;
}

function CoreMfa() {
  const auth = useCoreAuth();
  const location = useLocation();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { state, ...destination } = coreLoginDestination(location);
  if (auth.state.phase === "authenticated") return <Navigate to={destination} state={state} replace />;
  const challenge = auth.state.challenge;
  if (!challenge) return <Navigate to={getLoginPath(destination.pathname)} state={location.state} replace />;
  return <AuthShell badge="Verificação adicional" title="Confirme que é você" subtitle="Use seu aplicativo autenticador para concluir o acesso.">
    <div className="space-y-5">
      {error && <Alert variant="destructive"><AlertTitle>Não foi possível confirmar</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
      {challenge.needsEnrollment ? <Button className="w-full" disabled={auth.busy} onClick={async () => {
        setError(null);
        try { await auth.enroll(); } catch (caught) { setError(caught instanceof Error ? caught.message : "Não foi possível configurar o autenticador."); }
      }}>Configurar aplicativo autenticador</Button> : <>
        {challenge.uri && challenge.secret && <div className="space-y-3 rounded-xl border p-4 text-center">
          <p className="text-sm font-semibold">Leia o QR code no autenticador</p>
          <div className="mx-auto w-fit rounded-xl bg-white p-3"><QRCodeSVG value={challenge.uri} size={180} level="M" /></div>
          <p className="text-xs text-muted-foreground">Ou informe esta chave manualmente:</p>
          <code className="break-all text-xs">{challenge.secret}</code>
        </div>}
        <p className="text-center text-sm">Digite o código do autenticador.</p>
        <MfaCodeInput value={code} onChange={setCode} disabled={auth.busy} autoFocus />
        <Button className="w-full" disabled={auth.busy || code.length !== 6} onClick={async () => {
          setError(null);
          try { await auth.verify(code); }
          catch (caught) { setError(caught instanceof Error ? caught.message : "Código inválido ou expirado."); }
          finally { setCode(""); }
        }}>Confirmar e continuar</Button>
      </>}
      <Button variant="ghost" className="w-full" disabled={auth.busy} onClick={() => auth.cancelChallenge()}>Voltar ao login</Button>
    </div>
  </AuthShell>;
}

function CoreAuthenticatedRoutes() {
  const auth = useCoreAuth();
  const location = useLocation();
  if (auth.state.phase === "signed_out") return <Navigate to={getLoginPath(location.pathname)} state={{ from: location }} replace />;
  if (auth.state.phase === "challenge") return <Navigate to="/mfa" state={{ from: location }} replace />;
  return <Outlet />;
}

function CoreRedirect({ to }: { to: string }) {
  const { search, hash, state } = useLocation();
  return <Navigate to={{ pathname: to, search, hash }} state={state} replace />;
}

function CoreProductionRedirect({ area }: { area: PdvArea }) {
  const { search, hash, state } = useLocation();
  return <Navigate to={{ pathname: "/dev/producao", search, hash }} state={{ ...state, productionReturnArea: area }} replace />;
}

function CoreProductionRoute() {
  const { state } = useLocation();
  const area = state?.productionReturnArea;
  const back = area === "residencial" || area === "industrial"
    ? getPdvReturnNavigation(corePdvEnabled() ? state : null, area)
    : null;
  return <>
    {back && <nav aria-label="Navegação da produção" className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-5 pt-5">
      <Button asChild variant="outline"><Link to={back.to}>{back.label}</Link></Button>
      <p className="text-sm text-muted-foreground">Selecione a área de produção antes de operar.</p>
    </nav>}
    <CoreProduction />
  </>;
}

function CoreSupplierRoute({ area }: { area: SupplierScope["area"] }) {
  const auth = useCoreAuth();
  const { supplierSearch } = auth;
  const search = useCallback((input: SupplierScope & { term: string; page: number }, signal: AbortSignal) => supplierSearch(input, signal), [supplierSearch]);
  const tenantId = auth.state.context?.securityContext.tenantId;
  if (auth.state.phase !== "authenticated") return <Navigate to="/login" replace />;
  if (typeof tenantId !== "string" || !auth.state.cacheScope) return <main role="alert" className="p-6">Empresa da sessão indisponível.</main>;
  return <main className="mx-auto max-w-5xl space-y-5 p-5"><Button asChild variant="outline"><Link to="/dev/inicio">Voltar ao início</Link></Button><CoreSupplierDirectory scope={{ tenantId, area }} sessionKey={auth.state.cacheScope} search={search} /></main>;
}

function CoreNavigation({ area, unavailable = false }: { area?: PdvArea; unavailable?: boolean }) {
  const auth = useCoreAuth();
  const [error, setError] = useState<string | null>(null);

  return <AuthShell badge="Acesso DEV" title={area ? `Painel PDV ${pdvAreas.find(operation => operation.area === area)?.label}` : "Navegação AnjoLav"} subtitle="Escolha uma opção para continuar.">
    <div className="space-y-4">
      {unavailable && <Alert><AlertTitle>Área indisponível no DEV CORE</AlertTitle><AlertDescription>Escolha um dos módulos disponíveis abaixo.</AlertDescription></Alert>}
      <nav aria-label={area ? "Módulos do PDV" : "Ambientes e módulos"} className="grid gap-2">
        {area ? <>
          {corePdvEnabled() && <Button asChild variant="outline"><Link to={`${getCanonicalPdvPath(area)}/rol`}>Balcão / ROL</Link></Button>}
          {coreCustomerDirectoryEnabled() && <Button asChild variant="outline"><Link to={`${getCanonicalPdvPath(area)}/clientes`}>Clientes</Link></Button>}
          {coreProductionEnabled() && <Button asChild variant="outline"><Link to={`${getCanonicalPdvPath(area)}/producao`}>Produção</Link></Button>}
          {coreAgendaEnabled() && <Button asChild variant="outline"><Link to={`${getCanonicalPdvPath(area)}/agenda`}>Agenda</Link></Button>}
          {coreStockEnabled() && <Button asChild variant="outline"><Link to={`${getCanonicalPdvPath(area)}/estoque`}>Estoque</Link></Button>}
          {area === "industrial" && coreSupplierDirectoryEnabled() && <Button asChild variant="outline"><Link to="/industrial/fornecedores">Fornecedores</Link></Button>}
          <Button asChild variant="ghost"><Link to="/pdv/painel">Trocar operação</Link></Button>
        </> : <>
          {pdvAreas.map(operation => <Button key={operation.area} asChild variant="outline"><Link to={getPdvFrontPath(operation.area)}>PDV {operation.label}</Link></Button>)}
          {coreSupplierDirectoryEnabled() && <Button asChild variant="outline"><Link to="/admin/cadastros/fornecedores">Fornecedores</Link></Button>}
          {coreProductionEnabled() && <Button asChild variant="outline"><Link to="/dev/producao">Produção</Link></Button>}
          {coreAgendaEnabled() && <Button asChild variant="outline"><Link to="/admin/operacoes/agenda">Agenda</Link></Button>}
          {coreIndustrialBillingEnabled() && <Button asChild variant="outline"><Link to="/industrial/faturamento">Faturamento industrial</Link></Button>}
          {coreStockEnabled() && <Button asChild variant="outline"><Link to="/admin/estoque">Estoque Central</Link></Button>}
          {import.meta.env.VITE_DEV_ADMIN_FINANCE_SETTINGS === "core" && auth.state.context?.securityContext.isAdmin === true && <Button asChild variant="outline"><Link to="/dev/configuracoes-financeiras">Configurações financeiras</Link></Button>}
          {import.meta.env.VITE_DEV_EMPLOYEE_MANAGE === "core" && <Button asChild variant="outline"><Link to="/dev/funcionarios">Funcionários</Link></Button>}
          {coreFilesEnabled() && <Button asChild variant="outline"><Link to="/dev/anexos">Consultar anexos</Link></Button>}
        </>}
        <Button asChild variant="outline"><Link to="/pdv/clientes/busca">Buscar clientes no PDV</Link></Button>
      </nav>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button asChild variant="outline" className="w-full"><Link to="/dev/minha-senha">Alterar minha senha</Link></Button>
      <Button className="w-full" disabled={auth.busy} onClick={async () => {
        setError(null);
        try { await auth.logout(); } catch { setError("Não foi possível confirmar o encerramento da sessão no servidor."); }
      }}>Sair</Button>
    </div>
  </AuthShell>;
}

export default function CoreDevApp({ activationSecret }: { activationSecret: ActivationSecret | null }) {
  try {
    const configured = coreDevOrigin();
    return <CoreAuthProvider origin={configured}><BrowserRouter><Routes>
      <Route path="/login" element={<CoreLogin />} />
      <Route path="/login/central" element={<CoreLogin />} />
      <Route path="/login/pdv" element={<CoreLogin />} />
      <Route path="/mfa" element={<CoreMfa />} />
      {coreAdminActivationEnabled() && <Route path="/ativacao-admin" element={<CoreAdminActivationConsume secret={activationSecret} />} />}
      {coreAdminActivationEnabled() && <Route path="/admin/ativacoes" element={<CoreAdminActivationIssue />} />}
      <Route path="/forgot-password" element={<CoreForgotPassword />} />
      {coreManualRecoveryEnabled() && <Route path="/reset-password" element={<CorePasswordRecovery />} />}
      <Route element={<CoreAuthenticatedRoutes />}>
        <Route path="/" element={<CoreRedirect to="/dev/inicio" />} />
        <Route path="/dev/inicio" element={<CoreNavigation />} />
        <Route path="/dev/minha-senha" element={<CoreChangePassword />} />
        <Route path="/pdv" element={<CoreRedirect to="/pdv/painel" />} />
        <Route path="/pdv/painel" element={<CoreNavigation />} />
        <Route path="/pdv/clientes/busca" element={<CorePdvCustomerSearch />} />
        {import.meta.env.VITE_DEV_ADMIN_FINANCE_SETTINGS === "core" && <Route path="/dev/configuracoes-financeiras" element={<CoreAdminFinanceSettings />} />}
        {import.meta.env.VITE_DEV_EMPLOYEE_MANAGE === "core" && <Route path="/dev/funcionarios" element={<CoreEmployeeAdmin />} />}
        {coreFilesEnabled() && <Route path="/dev/anexos" element={<CoreOrderAttachments />} />}
        {corePdvEnabled() && <>
          <Route path="/pdv/dev" element={<CoreRedirect to="/pdv/painel" />} />
          <Route path="/pdv/residencial" element={<CoreRedirect to="/pdv/domestico/rol" />} />
          <Route path="/caixa" element={<CoreRedirect to="/pdv/painel" />} />
        </>}
        {coreCustomerDirectoryEnabled() && <Route path="/clientes" element={<CoreRedirect to="/pdv/industrial/clientes" />} />}
        {coreSupplierDirectoryEnabled() && <>
          <Route path="/admin/cadastros/fornecedores" element={<CoreSupplierRoute area="central" />} />
          <Route path="/industrial/fornecedores" element={<CoreSupplierRoute area="industrial" />} />
          <Route path="/fornecedores" element={<CoreRedirect to="/industrial/fornecedores" />} />
        </>}
        {coreAgendaEnabled() && <Route path="/admin/operacoes/agenda" element={<CoreAgenda />} />}
        {coreIndustrialBillingEnabled() && <Route path="/industrial/faturamento" element={<CoreIndustrialBilling />} />}
        {coreProductionEnabled() && <>
          <Route path="/dev/producao" element={<CoreProductionRoute />} />
          <Route path="/producao" element={<CoreRedirect to="/dev/producao" />} />
          <Route path="/admin/operacoes/producao" element={<CoreRedirect to="/dev/producao" />} />
        </>}
        {coreStockEnabled() && <>
          <Route path="/admin/estoque" element={<CoreStock key="central" area="central" />} />
          <Route path="/estoque" element={<CoreRedirect to="/industrial/estoque" />} />
        </>}
        {pdvAreas.map(({ area }) => {
          const pdv = getCanonicalPdvPath(area);
          return <Fragment key={area}>
            <Route path={getPdvFrontPath(area)} element={<CoreNavigation key={area} area={area} />} />
            {corePdvEnabled() && <>
              <Route path={pdv} element={<CoreRedirect to={`${pdv}/rol`} />} />
              <Route path={`${pdv}/rol`} element={<CorePdv key={area} area={area} />} />
              <Route path={`/${area}/caixa`} element={<CoreRedirect to={`${pdv}/rol`} />} />
            </>}
            {coreCustomerDirectoryEnabled() && <>
              <Route path={`${pdv}/clientes`} element={<Suspense fallback={<main role="status">Carregando clientes…</main>}>{coreCustomerWriteEnabled() ? <CoreCustomerEditor key={area} /> : <CoreCustomerDirectory key={area} area={area} />}</Suspense>} />
              <Route path={`/${area}/clientes`} element={<CoreRedirect to={`${pdv}/clientes`} />} />
            </>}
            {coreAgendaEnabled() && <>
              <Route path={`${pdv}/agenda`} element={<CoreAgenda key={area} initialArea={area} />} />
              <Route path={`/${area}/agenda`} element={<CoreAgenda key={area} initialArea={area} />} />
            </>}
            {coreProductionEnabled() && <>
              <Route path={`${pdv}/producao`} element={<CoreProductionRedirect area={area} />} />
              <Route path={`/${area}/producao`} element={<CoreProductionRedirect area={area} />} />
            </>}
            {coreStockEnabled() && <>
              <Route path={`${pdv}/estoque`} element={<CoreStock key={`${area}:pdv`} area={area} pdv />} />
              <Route path={`/${area}/estoque`} element={<CoreStock key={area} area={area} />} />
            </>}
          </Fragment>;
        })}
        <Route path="*" element={<CoreNavigation unavailable />} />
      </Route>
    </Routes></BrowserRouter></CoreAuthProvider>;
  } catch (error) {
    return <main className="p-6" role="alert">{error instanceof Error ? error.message : "Configuração inválida."}</main>;
  }
}
