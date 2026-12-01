#!/usr/bin/env node
// Offline import from a trusted, frozen DEV export + local PostgreSQL snapshot.
// Never downloads, never updates the database, never overwrites a destination.
import { constants } from "node:fs";
import { lstat, open, realpath, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { MAX_PUBLIC_ASSET_BYTES, publicAssetId, publicAssetImage, publicAssetTenant } from "../../services/core-api/src/public-assets-common.mjs";
const pg=createRequire(new URL("../../services/core-api/package.json",import.meta.url))("pg");
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HASH=/^[0-9a-f]{64}$/;
const SOURCE=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const DB=/^(anjolav_dev_proprio|anjolav_acl_clone_[a-z0-9_]+)$/;
const ROLE=/^[a-z_][a-z0-9_]{0,62}$/;
const fields=["bucket","path","objectId","objectVersion","sizeBytes","sha256","mime","source"];
const exact=(x,k)=>x && typeof x==="object" && !Array.isArray(x) && Object.keys(x).length===k.length && k.every(a=>Object.hasOwn(x,a));
function fail(message) { throw new Error(message); }
function args(argv) {
  const out={}; const names=["manifest","source","destination","socket","port","database","user"];
  for (let i=0;i<argv.length;i++) {
    const key=argv[i].startsWith("--") ? argv[i].slice(2) : "";
    if (!names.includes(key) || Object.hasOwn(out,key) || !argv[i+1] || argv[i+1].startsWith("--")) fail("Argumentos inválidos.");
    out[key]=argv[++i];
  }
  if (names.some(k=>!out[k]) || !DB.test(out.database) || !ROLE.test(out.user) || !/^[0-9]{1,5}$/.test(out.port) || +out.port<1 || +out.port>65535) fail("Conexão DEV inválida.");
  for (const k of ["manifest","source","destination","socket"]) {
    if (!path.isAbsolute(out[k]) || out[k].includes("\0") || path.resolve(out[k])!==out[k]) fail("Caminho absoluto normalizado obrigatório.");
  }
  if (out.source===out.destination || out.destination.startsWith(`${out.source}/`) || out.source.startsWith(`${out.destination}/`)) fail("Origem e destino devem ser independentes.");
  return out;
}
async function privateDirectory(dir) {
  const s=await lstat(dir);
  if (!s.isDirectory() || s.isSymbolicLink() || s.uid!==process.getuid() || (s.mode&0o077) || await realpath(dir)!==dir) fail("Diretório privado inválido.");
  return s;
}
async function readPrivate(file,max) {
  if (!constants.O_NOFOLLOW || !constants.O_NONBLOCK || await realpath(file)!==file) fail("Proteção de arquivo indisponível.");
  const f=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const before=await f.stat();
    if (!before.isFile() || before.nlink!==1 || before.uid!==process.getuid() || (before.mode&0o077) || before.size>max) fail("Arquivo privado inválido.");
    const data=Buffer.alloc(before.size+1); let offset=0;
    while(offset<data.length) { const r=await f.read(data,offset,data.length-offset,offset); if (!r.bytesRead) break; offset+=r.bytesRead; }
    const after=await f.stat();
    if (offset!==before.size || after.ino!==before.ino || after.dev!==before.dev || after.size!==before.size || after.mtimeMs!==before.mtimeMs || after.ctimeMs!==before.ctimeMs || after.nlink!==1 || after.uid!==before.uid || (after.mode&0o077)) fail("Arquivo mudou durante a leitura.");
    return data.subarray(0,offset);
  } finally { await f.close(); }
}
async function main() {
  const a=args(process.argv.slice(2));
  if (process.env.ANJOLAV_PUBLIC_ASSET_IMPORT_GUARD!=="COPIA_DEV_ISOLADA_SEM_PRODUCAO") fail("Marcador DEV obrigatório.");
  await privateDirectory(a.source); await privateDirectory(path.dirname(a.manifest)); await privateDirectory(path.dirname(a.destination));
  if (await realpath(a.socket)!==a.socket || !(await lstat(a.socket)).isDirectory()) fail("Socket PostgreSQL inválido.");
  const input=JSON.parse((await readPrivate(a.manifest,5*1024*1024)).toString("utf8"));
  if (!exact(input,["version","assets"]) || input.version!==1 || !Array.isArray(input.assets) || input.assets.length<1 || input.assets.length>5000) fail("Manifesto de origem inválido.");
  const refs=new Set(), ids=new Set(), sources=new Set(); let totalBytes=0;
  for(const x of input.assets) {
    if (!exact(x,fields) || !publicAssetTenant(x.bucket,x.path) || typeof x.objectId!=="string" || !UUID.test(x.objectId) ||
        typeof x.objectVersion!=="string" || !x.objectVersion || x.objectVersion.length>256 ||
        !Number.isSafeInteger(x.sizeBytes) || x.sizeBytes<1 || x.sizeBytes>MAX_PUBLIC_ASSET_BYTES ||
        typeof x.sha256!=="string" || !HASH.test(x.sha256) || !["image/jpeg","image/png","image/webp"].includes(x.mime) ||
        typeof x.source!=="string" || !SOURCE.test(x.source) || x.source==="." || x.source==="..") fail("Entrada de origem inválida.");
    totalBytes+=x.sizeBytes;
    if (totalBytes>256*1024*1024) fail("Catálogo excede 256 MiB.");
    const id=publicAssetId(x.bucket,x.path), ref=JSON.stringify([x.bucket,x.path]);
    if (refs.has(ref) || ids.has(id) || sources.has(x.source)) fail("Entrada duplicada.");
    refs.add(ref); ids.add(id); sources.add(x.source);
  }
  const db=new pg.Client({ host:a.socket,port:Number(a.port),database:a.database,user:a.user,connectionTimeoutMillis:5000 });
  await db.connect(); let created=false;
  try {
    await db.query("begin isolation level repeatable read read only");
    const { rows:[server] }=await db.query(`select current_database() as name,inet_server_addr() is null as unix,
      current_setting('server_version_num')::int as version,
      (select not (rolsuper or rolbypassrls) from pg_roles where rolname=current_user) as restricted`);
    if (server?.name!==a.database || !server.unix || !server.restricted || server.version<170000 || server.version>=180000) fail("Banco não corresponde ao alvo DEV restrito.");
    for(const x of input.assets) {
      const { rows }=await db.query(`select b."public", o.id::text,o.version::text,o.metadata->>'size' as size,
          o.metadata->>'mimetype' as mime from storage.objects o join storage.buckets b on b.id=o.bucket_id
          where b.id=$1 and o.name=$2 and o.id=$3::uuid`,[x.bucket,x.path,x.objectId]);
      if (rows.length!==1 || rows[0].public!==true || rows[0].version!==x.objectVersion ||
          rows[0].size!==String(x.sizeBytes) || rows[0].mime!==x.mime) fail("Objeto público não confere com o snapshot local.");
    }
    await mkdir(a.destination,{mode:0o700}); created=true;
    const store=path.join(a.destination,"assets"); await mkdir(store,{mode:0o700});
    const assets=[];
    for(const x of input.assets) {
      const bytes=await readPrivate(path.join(a.source,x.source),MAX_PUBLIC_ASSET_BYTES);
      if (bytes.length!==x.sizeBytes || createHash("sha256").update(bytes).digest("hex")!==x.sha256 || !publicAssetImage(bytes,x.mime)) fail("Bytes públicos não conferem com o manifesto.");
      const id=publicAssetId(x.bucket,x.path);
      await writeFile(path.join(store,id),bytes,{flag:"wx",mode:0o600});
      const asset=Object.fromEntries(Object.entries(x).filter(([key])=>key!=="source")); assets.push({ id,...asset });
    }
    await db.query("commit");
    // The catalog is the activation marker and is created only after verification.
    await writeFile(path.join(a.destination,"manifest.json"),JSON.stringify({version:1,assets}),{flag:"wx",mode:0o600});
    process.stdout.write(`Catálogo DEV preparado: ${assets.length} objetos.\n`);
  } catch(error) {
    await db.query("rollback").catch(()=>{});
    if (created) process.stderr.write("Diretório novo pode estar incompleto; inspecione antes de removê-lo.\n");
    throw error;
  } finally { await db.end(); }
}
main().catch(error=>{ process.stderr.write(`Importação recusada: ${error.message}\n`); process.exitCode=1; });
