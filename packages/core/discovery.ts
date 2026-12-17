import type {Client} from "ssh2"
import type {DiscoveredSource,DiscoveredService,DiscoveredEnv} from "../protocol"
import {exec} from "./ssh"

const keys=["POSTGRES_DB","POSTGRES_USER","MYSQL_DATABASE","MYSQL_USER","MARIADB_DATABASE","MARIADB_USER","MONGO_INITDB_DATABASE","MONGO_INITDB_ROOT_USERNAME"]
// Filter keys inside the Docker template. JSON quoting protects record boundaries.
const allowed=keys.map(k=>'(eq $key "' +k+ '")').join(' ')
const label=(key:string)=>'{{json (index .Config.Labels "com.docker.compose.'+key+'")}}'
const template='[{{json .Name}},{{json .Config.Image}},{{json .State.Status}},'+label('service')+','+label('project.working_dir')+','+label('project.config_files')+','+label('project')+'{{range .Config.Env}}{{$key := index (split . "=") 0}}{{if or '+allowed+'}},{{json .}}{{end}}{{end}}]'
export const discoveryScript=`set -eu
DOCKER=docker
if ! ids=$(docker ps -q 2>/dev/null); then
  if ids=$(sudo -n docker ps -q 2>/dev/null); then DOCKER="sudo -n docker"; else DOCKER=""; ids=""; fi
fi
echo "===CONTAINERS==="
if [ -n "$ids" ]; then
  printf '%s\n' "$ids" | grep -E '^[0-9a-f]+$' | xargs -r -n 64 $DOCKER inspect --format '${template}' || true
fi
echo "===VOLUMES==="
if [ -n "$DOCKER" ]; then $DOCKER volume ls --format '{{.Name}}' || true; fi
echo "===SYSTEMD==="
for svc in postgresql mysql mariadb mongod; do
  if systemctl is-active --quiet "$svc" 2>/dev/null; then echo "$svc"; fi
done
echo "===DONE==="`
const names={postgres:"PostgreSQL",mysql:"MySQL",mariadb:"MariaDB",mongodb:"MongoDB",minio:"MinIO",volume:"Volume",folder:"Folder"}
function detect(image:string):DiscoveredSource|undefined{
if(/postgres|postgis|timescale/i.test(image))return "postgres"
if(/mariadb/i.test(image))return "mariadb"
if(/mysql/i.test(image))return "mysql"
if(/mongo/i.test(image))return "mongodb"
if(/minio|silo/i.test(image))return "minio"
}
function defaults(source:DiscoveredSource,env:Record<string,string>){
switch(source){
case "postgres":return {dbUser:env.POSTGRES_USER||"postgres",target:env.POSTGRES_DB||env.POSTGRES_USER||"postgres"}
case "mysql":return {dbUser:env.MYSQL_USER||"root",target:env.MYSQL_DATABASE||""}
case "mariadb":return {dbUser:env.MARIADB_USER||env.MYSQL_USER||"root",target:env.MARIADB_DATABASE||env.MYSQL_DATABASE||""}
case "mongodb":return {dbUser:env.MONGO_INITDB_ROOT_USERNAME||"",target:env.MONGO_INITDB_DATABASE||""}
default:return {target:""}
}
}
function inferProject(raw:string,name:string,dir:string){
const clean=raw.trim()
if(clean&&/^[\w][\w.-]{0,99}$/.test(clean))return clean
const fromDir=dir?dir.replace(/\/+$/,"").split("/").pop()??"":""
if(fromDir&&/^[\w][\w.-]{0,99}$/.test(fromDir))return fromDir
const m=/^([a-zA-Z0-9][a-zA-Z0-9.]{0,98})[-_]/.exec(name)
return m?.[1]
}
function container(fields:unknown[]):DiscoveredService|undefined{
if(fields.length<6||!fields.every(v=>typeof v==="string"||v===null))return
const hasProject=fields.length>=7&&!String(fields[6]??"").includes("=")
const [raw,image,status,,dir,file,...rest]=fields.map(v=>String(v??""))
const projectLabel=hasProject?rest[0]??"":""
const vars=hasProject?rest.slice(1):rest
const name=raw.replace(/^\//,"")
const source=detect(image)
if(!source||!/^[\w][\w.-]*$/.test(name)||!/^[\w./:@-]+$/.test(image))return
const env:Record<string,string>={}
for(const v of vars){
const [key,value]=v.split("=",2)
if(keys.includes(key)&&value&&/^[\w.-]{1,100}$/.test(value)&&v===key+"="+value)env[key]=value
}
const safePath=(s:string)=>/^\/[\w./ ,+-]+$/.test(s)?s:undefined
const composeDir=safePath(dir)
return {suggestedName:(name+" ("+names[source]+")").slice(0,100),project:inferProject(projectLabel,name,composeDir??""),source,containerOrService:name,deployment:"docker",image,status:/^[\w ().-]+$/.test(status)?status:undefined,composeDir,composeFile:safePath(file),...defaults(source,env)}
}
export function parseDiscovery(text:string):DiscoveredService[]{
const containers:DiscoveredService[]=[],volumes:DiscoveredService[]=[],system:DiscoveredService[]=[]
let part="",pending:string[]=[]
function add(fields:unknown[]){const item=container(fields);if(item)containers.push(item)}
for(const line of text.split(/\r?\n/)){
if(line.startsWith("===")){part=line;pending=[];continue}
if(part==="===CONTAINERS==="){
if(line.startsWith("[")){try{const f=JSON.parse(line);if(Array.isArray(f))add(f)}catch{continue}}
else if(line.startsWith("ITEM|"))pending=line.split("|").slice(1,7)
else if(line.startsWith("ENV|")&&pending.length>=6)pending.push(line.slice(4))
else if(line==="ENDITEM"){add(pending);pending=[]}
}else if(part==="===VOLUMES==="&&/^[\w][\w.-]*$/.test(line)&&!/^[0-9a-f]{64}$/i.test(line)){
volumes.push({suggestedName:line.slice(0,100),source:"volume",deployment:"docker",target:line,containerOrService:""})
}else if(part==="===SYSTEMD==="&&["postgresql","mysql","mariadb","mongod"].includes(line)){
const source=detect(line)!
system.push({suggestedName:names[source]+" (systemd)",source,deployment:"bare-metal",containerOrService:"",status:"active",...defaults(source,{})})
}
}
const knownProjects=[...new Set(containers.map(c=>c.project).filter((p):p is string=>!!p))].sort((a,b)=>b.length-a.length)
for(const v of volumes){
v.project=knownProjects.find(p=>v.target.startsWith(p+"_")||v.target.startsWith(p+"-"))??/^([a-zA-Z0-9][a-zA-Z0-9.]{0,98})_/.exec(v.target)?.[1]
}
const priority=(s:DiscoveredService)=>Number(/minio|data|upload|storage/i.test(s.target))
return [...containers,...volumes.sort((a,b)=>priority(b)-priority(a)),...system]
}
export async function discover(client:Client){
let timeout:ReturnType<typeof setTimeout>|undefined
try{
const raw=await Promise.race([exec(client,"tr -d '\\015' | sh -s",discoveryScript+"\n"),new Promise<never>((_,reject)=>{timeout=setTimeout(()=>{reject(Error("timeout"));client.destroy()},15000)})])
if(!raw.includes("===DONE==="))throw Error("Incomplete discovery")
return parseDiscovery(raw)
}finally{clearTimeout(timeout)}
}
const envTemplate='{{.Name}}|{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.project.working_dir"}}'
export const envDiscoveryScript=`set -eu
DOCKER=docker
if ! ids=$(docker ps -q 2>/dev/null); then
  if ids=$(sudo -n docker ps -q 2>/dev/null); then DOCKER="sudo -n docker"; else DOCKER=""; ids=""; fi
fi
echo "===ENVS==="
if [ -n "$ids" ]; then
  printf '%s\n' "$ids" | grep -E '^[0-9a-f]+$' | xargs -r -n 64 $DOCKER inspect --format '${envTemplate}' 2>/dev/null | while IFS='|' read -r rawname proj wdir; do
    cname=$(printf '%s' "$rawname" | sed 's#^/##')
    [ -n "$cname" ] && echo "CTR|$proj|$cname"
    if [ -n "$wdir" ] && [ -d "$wdir" ]; then
      for f in .env .env.production .env.local; do
        [ -f "$wdir/$f" ] && echo "FILE|$proj|$wdir/$f"
      done
    fi
  done || true
fi
echo "===DONE==="`
export function parseEnvDiscovery(text:string):DiscoveredEnv[]{
const files=new Map<string,DiscoveredEnv>(),containers=new Map<string,DiscoveredEnv>()
let inSection=false
for(const line of text.split(/\r?\n/)){
  if(line==="===ENVS==="){inSection=true;continue}
  if(line==="===DONE==="){inSection=false;continue}
  if(!inSection)continue
  const [kind,proj,val]=line.split("|",3)
  const project=proj&&/^[\w][\w.-]{0,99}$/.test(proj)?proj:undefined
  if(kind==="FILE"&&val&&/^\/[\w./ -]+$/.test(val)&&!val.split("/").includes("..")){
    if(!files.has(val))files.set(val,{project,path:val})
  }else if(kind==="CTR"&&val&&/^[\w][\w.-]*$/.test(val)){
    if(!containers.has(val))containers.set(val,{project,container:val})
  }
}
return [...files.values(),...containers.values()]
}
export async function discoverEnv(client:Client){
let timeout:ReturnType<typeof setTimeout>|undefined
try{
const raw=await Promise.race([exec(client,"tr -d '\\015' | sh -s",envDiscoveryScript+"\n"),new Promise<never>((_,reject)=>{timeout=setTimeout(()=>{reject(Error("timeout"));client.destroy()},15000)})])
if(!raw.includes("===DONE==="))throw Error("Incomplete discovery")
return parseEnvDiscovery(raw)
}finally{clearTimeout(timeout)}
}
