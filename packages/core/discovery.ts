import type {Client} from "ssh2"
import type {DiscoveredSource,DiscoveredService} from "../protocol"
import {exec} from "./ssh"

const keys=["POSTGRES_DB","POSTGRES_USER","MYSQL_DATABASE","MYSQL_USER","MARIADB_DATABASE","MARIADB_USER","MONGO_INITDB_DATABASE","MONGO_INITDB_ROOT_USERNAME"]
// Filter keys inside the Docker template. JSON quoting protects record boundaries.
const allowed=keys.map(k=>'(eq $key "' +k+ '")').join(' ')
const label=(key:string)=>'{{json (index .Config.Labels "com.docker.compose.'+key+'")}}'
const template='[{{json .Name}},{{json .Config.Image}},{{json .State.Status}},'+label('service')+','+label('project.working_dir')+','+label('project.config_files')+'{{range .Config.Env}}{{$key := index (split . "=") 0}}{{if or '+allowed+'}},{{json .}}{{end}}{{end}}]'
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
function container(fields:unknown[]):DiscoveredService|undefined{
if(fields.length<6||!fields.every(v=>typeof v==="string"||v===null))return
const [raw,image,status,,dir,file,...vars]=fields.map(v=>String(v??""))
const name=raw.replace(/^\//,"")
const source=detect(image)
if(!source||!/^[\w][\w.-]*$/.test(name)||!/^[\w./:@-]+$/.test(image))return
const env:Record<string,string>={}
for(const v of vars){
const [key,value]=v.split("=",2)
if(keys.includes(key)&&value&&/^[\w.-]{1,100}$/.test(value)&&v===key+"="+value)env[key]=value
}
const safePath=(s:string)=>/^\/[\w./ ,+-]+$/.test(s)?s:undefined
return {suggestedName:(name+" ("+names[source]+")").slice(0,100),source,containerOrService:name,deployment:"docker",image,status:/^[\w ().-]+$/.test(status)?status:undefined,composeDir:safePath(dir),composeFile:safePath(file),...defaults(source,env)}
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
