import {useState} from "react"
import {ScanSearch} from "lucide-react"
import {service,engine,type DiscoveredService,type Service} from "../../../packages/protocol"
import {Button,Field,FormPanel,Input,PasswordField,Select,StatusMessage,Toolbar} from "./base"
import {call} from "../client"
import {t,language} from "../i18n"
import "./service.css"
export const objectStore=(s:Service)=>s.engine==="minio"||s.engine==="s3"
const db=(s:Service)=>!objectStore(s)&&s.engine!=="folder"&&s.engine!=="volume"
function draft(p:Service,source:Service["engine"]):Service{
return {id:p.id,profileId:p.profileId,engine:source,name:p.name,project:p.project,envPath:p.envPath,keepLast:p.keepLast,mode:source==="volume"?"docker":"bare",target:"",container:"",dbUser:source==="postgres"?"postgres":source==="mysql"||source==="mariadb"?"root":"",...(source==="minio"?{endpoint:"http://127.0.0.1:9000",tunnel:true}:{})}
}
export function fromScan(p:Service,item:DiscoveredService):Service{
const rawEnv=item.composeDir?item.composeDir.replace(/\/+$/,"")+"/.env":undefined
const envPath=rawEnv&&/^\/[\w./ -]+$/.test(rawEnv)&&!rawEnv.split("/").includes("..")?rawEnv:undefined
return {...draft(p,item.source),name:item.suggestedName,project:item.project,envPath,target:item.target,mode:item.deployment==="bare-metal"?"bare":item.deployment,container:item.containerOrService,dbUser:item.dbUser??""}
}
export function ServiceEditor({initial,existing,busy,action,close}:{initial:Service,existing:Service[],busy:boolean,action:(fn:()=>Promise<unknown>,success?:string)=>Promise<void>,close:()=>void}){
const [s,edit]=useState(initial),[items,results]=useState<DiscoveredService[]>(),[scanning,scan]=useState(false),[selected,choose]=useState<number[]>([]),[error,say]=useState("")
const old=existing.find(v=>v.id===initial.id)
const projects=[...new Set(existing.filter(v=>v.profileId===s.profileId).map(v=>v.project?.trim()).filter((v):v is string=>!!v))]
const newKeys=old?.endpoint!==s.endpoint||old?.tunnel!==s.tunnel||!old
const valid=service.safeParse(s).success
function duplicate(v:Service){return existing.some(x=>x.profileId===v.profileId&&x.engine===v.engine&&x.target===v.target&&x.mode===v.mode&&x.container===v.container)}
async function search(){
scan(true);results(undefined);choose([]);say("")
try{const r=await window.vault.discover(s.profileId);if(r.error)say(r.error);else results(r.items??[])}catch{say("Pemindaian gagal. Periksa koneksi SSH dan izin Docker.")}finally{scan(false)}
}
function bulk(){
const services=selected.map(i=>({...fromScan(initial,items![i]),id:crypto.randomUUID()}))
void action(async()=>{await call({op:"addDiscovered",profileId:s.profileId,services});close()})
}
return <FormPanel className="serviceEditor" onSubmit={e=>{
e.preventDefault();if(!valid)return
const fd=new FormData(e.currentTarget)
const accessKey=String(fd.get("accessKey")??""),secretKey=String(fd.get("secretKey")??"")
if(objectStore(s)&&(newKeys||accessKey||secretKey)&&!(accessKey&&secretKey)){say("Lengkapi kredensial storage");return}
void action(async()=>{await call({op:"service",service:s,credentials:accessKey&&secretKey?{accessKey,secretKey}:undefined});close()})
}}>
<Toolbar><h2>{old?t("Edit service"):t("Tambah service")}</h2>
{!old&&<Button disabled={busy||scanning} onClick={search}><ScanSearch/>{scanning?t("Memindai…"):t("Pindai dari Server")}</Button>}</Toolbar>
<StatusMessage>{t(error)}</StatusMessage>
{items&&<div className="discovered">
{!items.length&&<p>{t("Tidak ada service terdeteksi. Periksa izin Docker atau isi manual.")}</p>}
{items.map((item,i)=>{
const v=fromScan(initial,item),saved=duplicate(v),ready=!saved&&service.safeParse(v).success&&!objectStore(v)
return <div className="candidate" key={i}>
<Input aria-label={item.suggestedName} type="checkbox" disabled={!ready||busy} checked={selected.includes(i)} onChange={()=>choose(selected.includes(i)?selected.filter(x=>x!==i):[...selected,i])}/>
<div><span>{item.source}</span> <b>{item.containerOrService||item.target||item.suggestedName}</b>
<small>{[item.project?t("Project")+" "+item.project:"",item.deployment,item.target&&db(v)?"DB "+item.target:"",item.dbUser,item.status,saved?t("Sudah ada"):!ready?t("Lengkapi manual"):""].filter(Boolean).join(" · ")}</small></div>
<Button disabled={busy} onClick={()=>{edit(v);results(undefined);choose([]);say("")}}>{t("Isi Form")}</Button></div>})}
{!!items.length&&<Button disabled={!selected.length||busy||selected.length>500} onClick={bulk}>{t("Tambahkan Terpilih")} ({selected.length})</Button>}</div>}
<div className="pair">
<Field>{t("Nama service")}<Input required maxLength={100} value={s.name} onChange={e=>edit({...s,name:e.target.value})}/></Field>
<Field>{t("Sumber")}<Select value={s.engine} disabled={!!old} onChange={e=>{edit(draft(s,e.target.value as Service["engine"]));say("")}}>{engine.options.map(k=><option key={k}>{k}</option>)}</Select></Field></div>
<Field>{t("Project / Grup (opsional)")}<Input list="project-groups" maxLength={100} placeholder="satumoment" value={s.project??""} onChange={e=>edit({...s,project:e.target.value||undefined})}/></Field>
{!!projects.length&&<datalist id="project-groups">{projects.map(p=><option key={p} value={p}/>)}</datalist>}
{objectStore(s)&&<Field>Endpoint<Input type="url" required value={s.endpoint??""} placeholder="https://s3.amazonaws.com" onChange={e=>edit({...s,endpoint:e.target.value})}/></Field>}
<Field>{objectStore(s)?"Bucket":s.engine==="volume"?t("Nama Docker Volume"):s.engine==="folder"?t("Path Folder Absolut di VPS"):t("Nama Database")}
<Input required placeholder={s.engine==="folder"?"/home/ubuntu/projects/titikharu":""} value={s.target} onChange={e=>edit({...s,target:e.target.value})}/></Field>
{db(s)&&<>
<Field>Deployment<Select value={s.mode} onChange={e=>edit({...s,mode:e.target.value as Service["mode"],container:e.target.value==="bare"?"":s.container})}><option value="bare">Bare-metal</option><option value="docker">Docker</option><option value="compose">Docker Compose</option></Select></Field>
{s.mode!=="bare"&&<Field>{t("Container / service Compose")}<Input required value={s.container} onChange={e=>edit({...s,container:e.target.value})}/></Field>}
<Field>{t("User database")}<Input required={s.engine!=="mongodb"} value={s.dbUser} onChange={e=>edit({...s,dbUser:e.target.value})}/></Field></>}
{objectStore(s)&&<div key={s.engine}>
<PasswordField label="Access Key" name="accessKey" required={newKeys}/><PasswordField label="Secret Key" name="secretKey" required={newKeys}/>
<Field className="tunnel"><Input type="checkbox" checked={s.tunnel??false} onChange={e=>edit({...s,tunnel:e.target.checked})}/>{language==="en"?"Use SSH tunnel":"Gunakan SSH Tunnel"} · 127.0.0.1:9000</Field>
<p>{t("Konfigurasi saja. Transfer S3 belum tersedia.")}</p></div>}
{!objectStore(s)&&<Field>{t("Auto-bersihkan arsip lama")}<Select value={s.keepLast?String(s.keepLast):""} onChange={e=>edit({...s,keepLast:e.target.value?Number(e.target.value):undefined})}><option value="">{t("Nonaktif (simpan semua)")}</option><option value="3">{t("Sisakan 3 backup terakhir")}</option><option value="5">{t("Sisakan 5 backup terakhir")}</option><option value="10">{t("Sisakan 10 backup terakhir")}</option><option value="30">{t("Sisakan 30 backup terakhir")}</option></Select></Field>}
<footer><Button onClick={close}>{t("Batal")}</Button><Button type="submit" variant="primary" disabled={busy||scanning||!valid}>{t("Simpan")}</Button></footer>
</FormPanel>
}
