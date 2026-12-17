import {useState} from "react"
import {Fingerprint,KeyRound,ShieldCheck} from "lucide-react"
import type {Snapshot} from "../../../packages/protocol"
import {call} from "../client"
import {language} from "../i18n"
import {Button,FormPanel,PasswordField,StatusMessage,Field,Input} from "./base"
import "./local-access.css"

type Props={data:Snapshot;busy:boolean;action:(fn:()=>Promise<unknown>,message?:string)=>Promise<void>}
const tr=(id:string,en:string)=>language==="en"?en:id
function NewPassword(){
return <><PasswordField name="next" required minLength={12} label={tr("Passphrase baru · minimal 12 karakter","New passphrase · at least 12 characters")}/><PasswordField name="confirm" required minLength={12} label={tr("Ulangi passphrase baru","Repeat new passphrase")}/></>
}
function confirmed(fd:FormData){
const next=String(fd.get("next"))
if(next!==fd.get("confirm"))throw Error(tr("Passphrase tidak cocok","Passphrases do not match"))
return next
}
export function LocalAccess({data,busy,action}:Props){
const [mode,set]=useState<"changePassphrase"|"createRecovery"|"setHello">("changePassphrase")
const [code,show]=useState("")
return <div className="localAccess">
<h1>{tr("Keamanan vault","Vault security")}</h1>
<p>{tr("Akses lokal di perangkat ini. Tidak ada akun cloud.","Local access on this device. No cloud account.")}</p>
<div className="methods">{(["changePassphrase","createRecovery","setHello"] as const).map((id,i)=><Button key={id} disabled={busy} aria-pressed={mode===id} onClick={()=>{set(id);show("")}}>{[<KeyRound key="key"/>,<ShieldCheck key="shield"/>,<Fingerprint key="hello"/>][i]}{[tr("Ganti passphrase","Change passphrase"),"Recovery key","Windows Hello"][i]}</Button>)}</div>
<FormPanel key={mode} onSubmit={e=>{
e.preventDefault()
const form=e.currentTarget,fd=new FormData(form),password=String(fd.get("password"))
void action(async()=>{
if(mode==="changePassphrase")await call({op:mode,password,next:confirmed(fd)})
else if(mode==="createRecovery"){
if(data.recovery&&!confirm(tr("Ganti recovery key? Kode sebelumnya akan dinonaktifkan.","Replace recovery key? The previous code will be disabled.")))return
show(await call<string>({op:mode,password}))
}else await call({op:mode,password,enabled:!data.hello})
form.reset()
},mode==="createRecovery"?"":tr("Pengaturan keamanan tersimpan","Security settings saved"))
}}>
{mode==="changePassphrase"&&<p>{tr("Arsip lama tetap bisa dibuka. Aktifkan ulang Windows Hello setelah mengganti passphrase.","Existing archives stay accessible. Enable Windows Hello again after changing your passphrase.")}</p>}
{mode==="setHello"&&<p>{tr("Buka vault dengan PIN, sidik jari, atau wajah melalui Windows Hello. Salinan kunci vault dilindungi oleh akun Windows ini. Tetap simpan passphrase dan recovery key.","Unlock with a PIN, fingerprint or face through Windows Hello. Your Windows account protects a copy of the vault key. Keep your passphrase and recovery key.")}</p>}
{mode==="createRecovery"&&<>
<h2>{data.recovery?tr("Recovery key aktif","Recovery key active"):tr("Belum ada recovery key","No recovery key yet")}</h2>
<p>{tr("Simpan kode satu kali pakai ini secara offline, terpisah dari cadangan vault. Setelah membuat kode, cadangkan ulang folder vault termasuk vaultpull.db. Kode saja tidak bisa mengganti file yang hilang.","Store this single-use code offline, separately from your vault backup. Back up the vault folder including vaultpull.db after generating the code. The code cannot replace missing files.")}</p></>}
{code?<><Field>{tr("Salin sekarang. Kode hanya ditampilkan sekali.","Copy now. This code is only shown once.")}<Input readOnly value={code} onFocus={e=>e.currentTarget.select()}/></Field><Button onClick={()=>show("")}>{tr("Sudah disimpan","Saved offline")}</Button></>:<>
<PasswordField name="password" label={tr("Passphrase saat ini","Current passphrase")} required minLength={12} autoComplete="current-password"/>
{mode==="changePassphrase"&&<NewPassword/>}
<Button type="submit" variant="primary" disabled={busy}>{mode==="changePassphrase"?tr("Ganti passphrase","Change passphrase"):mode==="setHello"?data.hello?tr("Nonaktifkan Windows Hello","Disable Windows Hello"):tr("Aktifkan Windows Hello","Enable Windows Hello"):tr("Buat recovery key","Generate recovery key")}</Button></>}
</FormPanel>
</div>
}
export function Login({data,busy,action,message}:Props&{message:string}){
const [reset,recover]=useState(false)
return <main className="auth"><FormPanel key={String(reset)} onSubmit={e=>{
e.preventDefault()
const fd=new FormData(e.currentTarget)
void action(async()=>{
if(reset){await call({op:"recover",code:String(fd.get("code")).trim(),next:confirmed(fd)});recover(false)}
else{
const password=String(fd.get("password"))
if(!data.initialized&&password!==fd.get("repeat"))throw Error(tr("Passphrase tidak cocok","Passphrases do not match"))
await call({op:"unlock",password})
}
},reset?tr("Gunakan passphrase baru, lalu buat recovery key pengganti.","Use your new passphrase and generate a replacement recovery key."):"")
}}>
<img className="wordmark" src="./vaultpull.png" alt="VaultPull"/>
<h2>{reset?tr("Pulihkan VaultPull","Recover VaultPull"):data.initialized?tr("Buka VaultPull","Open VaultPull"):tr("Siapkan VaultPull","Set up VaultPull")}</h2>
{reset?<><PasswordField label="Recovery key" name="code" required autoFocus/><NewPassword/></>:<>
<p>{data.initialized?tr("Masukkan passphrase untuk membuka vault lokal.","Enter your passphrase to unlock your local vault."):tr("Buat passphrase minimal 12 karakter. Setelah masuk, buat recovery key di menu Keamanan.","Create a passphrase of at least 12 characters. Then generate a recovery key in Security.")}</p>
<PasswordField name="password" autoFocus required minLength={12} label={tr("Passphrase utama","Master passphrase")} autoComplete={data.initialized?"current-password":"new-password"}/>
{!data.initialized&&<PasswordField name="repeat" required minLength={12} label={tr("Ulangi passphrase","Repeat passphrase")}/>}</>}
<Button type="submit" variant="primary" disabled={busy}>{reset?tr("Reset passphrase","Reset passphrase"):data.initialized?tr("Buka vault","Unlock vault"):tr("Buat vault","Create vault")}</Button>
{!reset&&data.hello&&<Button className="hello" disabled={busy} onClick={()=>void action(()=>call({op:"hello"}),"")}><Fingerprint/>Windows Hello</Button>}
{data.recovery&&<Button className="recover" disabled={busy} onClick={()=>recover(!reset)}>{reset?tr("Kembali","Back"):tr("Lupa passphrase?","Forgot passphrase?")}</Button>}
<StatusMessage>{message}</StatusMessage></FormPanel></main>
}
