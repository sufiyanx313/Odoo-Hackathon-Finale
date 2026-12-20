import {createContext,useContext,useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowUpRight,X} from 'lucide-react'
import {money} from './data'
export const Workspace=createContext(null)
export const useDesk=()=>useContext(Workspace)
export function Sheet({title,action,children}){
  return <section className="sheet">{(title||action)&&<div className="line"><h2>{title}</h2>{action}</div>}{children}</section>
}
export function More({to,children}){
  return <Link className="link" to={to}>{children}<ArrowUpRight size={15}/></Link>
}
export function Table({labels,rows,empty='No records yet'}){
  if(!rows.length)return <p className="emptyText">{empty}</p>
  return <div className="scroll"><table><thead><tr>{labels.map((l,i)=><th key={i}>{l}</th>)}</tr></thead>
    <tbody>{rows.map((cells,i)=><tr key={i}>{cells.map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>
}
export function Modal({title,children,onSave,close,submit='Save',wide=false}){
  const [error,setError]=useState('')
  return <dialog className={wide?'wideDialog':''} ref={el=>{if(el&&!el.open)el.showModal()}} onCancel={close}>
    <form onSubmit={e=>{
      e.preventDefault()
      const err=onSave(Object.fromEntries(new FormData(e.currentTarget)))
      if(err)setError(err)
      else close()
    }}>
      <div className="line"><h2>{title}</h2><button type="button" aria-label="Close" onClick={close}><X size={19}/></button></div>
      {children}
      {error&&<p role="alert">{error}</p>}
      <button className="primary">{submit}</button>
    </form>
  </dialog>
}
export function Field({label,options,...props}){
  return <label>{label}{options?<select className="field" {...props}>{options.map(o=><option key={o.value??o} value={o.value??o}>{o.label??o}</option>)}</select>:<input {...props}/>}</label>
}
export function Export({name,rows,label='Export CSV'}){
  const csv=rows.map(row=>row.map(x=>'"'+String(x).replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n')
  return <a className="secondary" href={'data:text/csv;charset=utf-8,'+encodeURIComponent('\ufeff'+csv)} download={'FirstGear-'+name+'.csv'}>{label}</a>
}
export function Bill({p}){
  const school=p.billed-p.government
  const base=Math.round(school/1.18*100)/100
  return <div className="bill">{[['School fee',base],['GST included · 18%',school-base],['Government fee',p.government],['Total',p.billed],['Received',p.billed-p.due],['Outstanding',p.due]].map(([k,n])=><div key={k} className="line">{k}<b>{money(n)}</b></div>)}</div>
}
