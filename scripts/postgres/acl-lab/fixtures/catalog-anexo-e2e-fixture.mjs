import { randomUUID, createHash } from "node:crypto";
import { hashPassword } from "../../../../services/core-api/src/crypto.mjs";

// Called only after the harness has created its own disposable database.
// Fixture writes bypass triggers only inside this transaction: restored trigger
// owners may be in quarantine. Consequently this is not a trigger/write test.
export async function seedCatalogFixture(client, { includeCatalog = true } = {}) {
  const ids = Object.fromEntries(["tenant", "otherTenant", "actor", "employee", "limitedActor", "limitedEmployee", "otherActor", "otherEmployee", "customer", "industrialCustomer", "otherCustomer", "product", "industrialProduct", "inactiveProduct", "otherProduct", "order", "objectId", "fileId"].map((key) => [key, randomUUID()]));
  const marker = `e2e${randomUUID().replaceAll("-", "")}`;
  const login = `${marker}@example.test`;
  const limitedLogin = `${marker}-limited@example.test`;
  const otherLogin = `${marker}-other@example.test`;
  const password = `Fixture-${randomUUID()}-aA9!`;
  const passwordHash = await hashPassword(password);
  const bytes = Buffer.from("Anexo ficticio de laboratorio para verificacao de integridade.\n", "utf8");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const bucket = "order-attachments";
  const objectPath = `${ids.tenant}/${ids.order}/documento/${ids.fileId}.pdf`;
  const objectVersion = randomUUID();
  await client.query("begin");
  try {
    await client.query("set local session_replication_role = 'replica'");
    await client.query("insert into public.tenants(id,nome,slug,status) values ($1,$2,$3,'active'),($4,$5,$6,'active')",
      [ids.tenant, "Empresa fictícia A", `${marker}-a`, ids.otherTenant, "Empresa fictícia B", `${marker}-b`]);
    await client.query("insert into auth.users(id) values ($1),($2),($3)", [ids.actor, ids.limitedActor, ids.otherActor]);
    await client.query(`insert into app_auth.accounts(id,email,login_name,password_hash,must_activate,account_status) values
      ($1,$2,$3,$4,false,'active'),($5,$6,$7,$4,false,'active'),($8,$9,$10,$4,false,'active')`,
      [ids.actor, login, marker, passwordHash, ids.limitedActor, limitedLogin, `${marker}-limited`, ids.otherActor, otherLogin, `${marker}-other`]);
    await client.query("insert into public.tenant_memberships(tenant_id,user_id,role,enabled,is_active) values ($1,$2,'member',true,true),($1,$3,'member',true,true),($4,$5,'member',true,true)", [ids.tenant, ids.actor, ids.limitedActor, ids.otherTenant, ids.otherActor]);
    await client.query("insert into public.tenant_security_settings(tenant_id,require_mfa_for_admins) values ($1,false),($2,false)", [ids.tenant, ids.otherTenant]);
    await client.query(`insert into public.funcionarios(id,tenant_id,user_id,nome,login,cargo,email,ativo) values
      ($1,$2,$3,$4,$5,$6,$7,true),($8,$2,$9,$10,$11,$6,$12,true),($13,$14,$15,$16,$17,$6,$18,true)`,
      [ids.employee, ids.tenant, ids.actor, "Operador fictício", marker, "atendente", login,
       ids.limitedEmployee, ids.limitedActor, "Operador sem catálogo", `${marker}-limited`, limitedLogin,
       ids.otherEmployee, ids.otherTenant, ids.otherActor, "Operador de outra empresa", `${marker}-other`, otherLogin]);
    await client.query("insert into public.area_permissoes(tenant_id,user_id,area) values ($1,$2,'residencial'),($1,$3,'residencial'),($4,$5,'residencial')", [ids.tenant, ids.actor, ids.limitedActor, ids.otherTenant, ids.otherActor]);
    await client.query("insert into public.modulo_permissoes(tenant_id,funcionario_id,modulo_key,tem_acesso) values ($1,$2,'clientes',true),($1,$2,'produtos',true),($1,$2,'ordens',true),($1,$3,'clientes',true),($4,$5,'ordens',true)", [ids.tenant, ids.employee, ids.limitedEmployee, ids.otherTenant, ids.otherEmployee]);
    await client.query(`insert into public.clientes(id,tenant_id,razao_social,classificacao,ativo) values
      ($1,$2,$3,'domestico',true),($4,$2,$5,'industrial',true),($6,$7,$8,'domestico',true)`,
      [ids.customer, ids.tenant, `${marker} residencial`, ids.industrialCustomer, `${marker} industrial`, ids.otherCustomer, ids.otherTenant, `${marker} outra empresa`]);
    // The trigger is suppressed during fixture setup, so seed the real search
    // index explicitly. All three names deliberately share the same prefix.
    await client.query(`insert into private.pdv_cliente_termos(cliente_id,tenant_id,area,chave) values
      ($1,$2,'residencial',$3),($4,$2,'industrial',$3),($5,$6,'residencial',$3)`,
      [ids.customer, ids.tenant, marker, ids.industrialCustomer, ids.otherCustomer, ids.otherTenant]);
    await client.query("insert into public.ordens_servico(id,tenant_id,cliente_id,numero,origem) values ($1,$2,$3,$4,'residencial')",
      [ids.order, ids.tenant, ids.customer, marker]);
    await client.query("insert into storage.objects(id,bucket_id,name,version,metadata) values ($1,$2,$3,$4,$5::jsonb)",
      [ids.objectId, bucket, objectPath, objectVersion, JSON.stringify({ size: bytes.length })]);
    if (includeCatalog) {
      await client.query(`insert into public.produtos(id,tenant_id,nome,codigo,preco,unidade,unidade_negocio,status) values
      ($1,$2,$3,$4,12.50,'peca','ID2','ativo'),($5,$2,$6,$7,13.00,'peca','ID1','ativo'),
      ($8,$2,$9,$10,14.00,'peca','ID2','inativo'),($11,$12,$13,$14,15.00,'peca','ID2','ativo')`,
      [ids.product, ids.tenant, `${marker} residencial`, `${marker}-a`, ids.industrialProduct, `${marker} industrial`, `${marker}-b`,
       ids.inactiveProduct, `${marker} inativo`, `${marker}-c`, ids.otherProduct, ids.otherTenant, `${marker} outra empresa`, `${marker}-d`]);
      // Candidate column-only grant exists exclusively in the throwaway clone.
      // It does not add, remove or replace any existing RLS policy.
      await client.query(`grant select (id,tenant_id,nome,codigo,descricao,preco,tabelas_preco,unidade,unidade_negocio,
      categoria,porte,status,peso_medio_kg,tempo_processo_min,processo_lavagem,temperatura_maxima,requer_secadora,
      cor,composicao,instrucoes_especiais,created_at,updated_at) on public.produtos to anjolav_api`);
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  }
  return { ...ids, marker, login, limitedLogin, otherLogin, password,
    attachment: { objectId: ids.objectId, tenantId: ids.tenant, bucket, path: objectPath, objectVersion,
      sizeBytes: bytes.length, sha256, bytes } };
}
