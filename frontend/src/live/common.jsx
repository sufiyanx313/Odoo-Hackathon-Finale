import {createContext,useContext,useEffect,useState} from 'react'
import {X,RotateCw,ChevronRight} from 'lucide-react'
import {Link} from 'react-router-dom'
import {useAuth} from '../portal/Access'
export {Field,Sheet,Table,Export} from '../portal/shared'
export const LiveContext=createContext(null)
export const useLive=()=>useContext(LiveContext)
const zone='Asia/Kolkata'
export const day=(d=Date.now())=>new Date(d).toLocaleDateString('sv-SE',{timeZone:zone})
export const clock=d=>new Date(d).toLocaleTimeString('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit'})
export const date=d=>d?new Date(d).toLocaleDateString('en-GB',{timeZone:zone,day:'numeric',month:'short',year:'numeric'}):'—'
export const stamp=d=>d?date(d)+' · '+clock(d):'—'
export const rupees=n=>n==null?'—':'₹'+Number(n).toLocaleString('en-IN',{maximumFractionDigits:2})
export const words=s=>String(s??'').replaceAll('_',' ').replace(/\b(ll|dl|rto|id)\b/gi,c=>c.toUpperCase()).replace(/^./,c=>c.toUpperCase())
export const initials=s=>s.trim().split(/\s+/).slice(0,2).map(t=>t[0]).join('').toUpperCase()
export function useLearnerSearch(value){
  const term=value.trim()
  return useRead(term?'/learners?search='+encodeURIComponent(term):null,250)
}
export function useRead(path,delay=0){
  const {api}=useAuth()
  const {revision}=useLive()
  const [state,set]=useState({})
  const [attempt,again]=useState(0)
  useEffect(()=>{
    if(!path){set({});return}
    let current=true
    const controller=new AbortController()
    set(old=>!delay&&old.path===path?{...old,pending:true}:{path,pending:true})
    const load=()=>api.get(path,{signal:controller.signal,timeout:path==='/workspace/suggestions'?26000:16000}).then(data=>{
      if(current)set({path,data})
    }).catch(error=>{if(current)set({path,error:error.message})})
    const timer=delay?setTimeout(load,delay):null
    if(!delay)load()
    return ()=>{current=false;clearTimeout(timer);controller.abort()}
  },[api,path,revision,attempt,delay])
  return {...(path&&state.path===path?state:{}),retry:()=>again(a=>a+1)}
}
export function Load({q,children}){
  if(q.error)return <div role="alert" className="fault">{q.error}<button className="link" onClick={q.retry}><RotateCw size={14}/>Retry</button></div>
  if(q.data===undefined)return <div className="skeleton" role="status" aria-label="Loading records"><i/><i/><i/></div>
  return typeof children==='function'?children(q.data):children
}
export function Window({title,close,children,save,submit='Save',wide,disabled=false}){
  const [busy,set]=useState(false)
  const [error,fail]=useState('')
  return <dialog aria-label={title} className={wide?'wideDialog':''} ref={el=>{if(el&&!el.open)el.showModal()}} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <form onSubmit={async e=>{
      e.preventDefault()
      if(busy||disabled||!save)return
      const data=Object.fromEntries(new FormData(e.currentTarget))
      set(true);fail('')
      try{await save(data);close()}catch(err){fail(err.message)}finally{set(false)}
    }}>
      <div className="line"><h2>{title}</h2><button type="button" aria-label="Close" disabled={busy} onClick={close}><X size={19}/></button></div>
      <fieldset disabled={busy}>{children}</fieldset>
      {error&&<div role="alert" className="fault">{error}</div>}
      {save&&<button disabled={disabled||busy} className="primary">{busy?'Saving…':submit}</button>}
    </form>
  </dialog>
}
export function Jump({icon:Icon,to,title,hint}){
  return <Link className="jump" to={to}><i><Icon size={19}/></i><span><b>{title}</b><small>{hint}</small></span><ChevronRight size={16}/></Link>
}
export function Empty({children}){return <p className="emptyText">{children}</p>}
