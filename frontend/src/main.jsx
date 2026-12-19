import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter, NavLink, Routes, Route, Navigate,Link,useLocation} from 'react-router-dom'
import {ChartNoAxesCombined, History, ChevronDown, RotateCcw,Bell,LogOut} from 'lucide-react'
import '@fontsource-variable/manrope/index.css'
import '@fontsource-variable/ibm-plex-sans/index.css'
import './style.css'
import './workspace.css'
import School from './features/School'
import {initial} from './portal/data'
import {Workspace} from './portal/shared'
import {AuthProvider,Login,Brand,useAuth,roles,pages,home,labels} from './portal/Access'
import './portal/portal.css'
import Studio from './features/bion/Studio'
import Bion from './features/bion/Bion'
import Audit from './features/audit/Audit'
import {seed, recordDecision} from './fixtures/history'

const scenarios = {
  standard:'Morning shift', missing:'Missing rate', leave:'Zero capacity',
  preference:'No eligible move', stale:'Stale preview', denied:'Permission denied'
}
function OwnerDemo({data}) {
  const [school,setSchool]=useState(initial)
  const {role,logout}=useAuth()
  function change(message,mutate,to=['owner','office']){
    const next=structuredClone(school)
    const error=mutate(next)
    if(error)return error
    if(message){
      next.alerts.unshift({message,to:[...new Set(to)],seen:[]})
      next.log.unshift({action:message,actor:roles[role][0],entity:'School',id:String(next.log.length+1),request:'FG-'+(1000+next.log.length),date:'2030-01-09',time:'08:00',reason:message,field:'Status',before:'Pending',after:'Recorded'})
    }
    setSchool(next)
  }
  const [drafts,update]=useState({})
  const {pathname}=useLocation()
  const shift=pathname==='/owner/bion'
  const owner=pathname.startsWith('/owner/')
  const [scenario,setScenario] = useState('standard')
  const [events,setEvents] = useState(seed)
  const [revision,setRevision] = useState(0)
  const [applied,setApplied] = useState(null)
  const [notice,setNotice] = useState(null)
  function reset(value) {
    setScenario(value)
    setApplied(null)
    setNotice(null)
    setRevision(v=>v+1)
    setEvents(seed)
  }
  const state = data[scenario] ?? data.standard
  function decide(move,action,reason) {
    if (scenario==='stale') {
      setScenario('standard')
      setRevision(v=>v+1)
      setNotice({text:'Schedule changed. Recommendations refreshed. Preview again before deciding.'})
      return
    }
    const records = recordDecision(move,action,reason,events.length)
    setEvents([...records,...events])
    if(action==='approve') setApplied(move)
    setNotice({id:records[0].decision,text:action==='approve'?'Shift updated.':'Declined. Schedule unchanged.'})
    setRevision(v=>v+1)
  }
  if(!role)return pathname==='/'?<Login/>:<Navigate to="/" replace/>
  const [label,user]=roles[role]
  const parts=pathname.split('/')
  const section=parts[2]
  const allowed=parts[1]===role&&((parts.length===3&&[...pages(role),'inbox'].includes(section))||
    (role==='owner'&&enabled==='true'&&['audit','bion','scale'].includes(section)))
  if(pathname==='/')return <Navigate replace to={home(role)}/>
  if(!allowed)return <main className="wrap"><div className="title"><h1>Access denied</h1><Link className="link" to={home(role)}>Back to dashboard</Link></div></main>
  const unread=school.alerts.filter(a=>a.to.includes(role)&&!a.seen?.includes(role)).length
  return <Workspace.Provider value={{s:school,role,user,change,section}}>
    <header><div className="wrap bar topbar">
      <Brand to={home(role)}/>
      <span className="roleName">{label}</span>
      <div className="tools">
        {role==='owner'&&enabled==='true'&&<>
          <Link className="auditLink" to="/owner/audit"><History size={17}/>Audit trail</Link>
          <Link to="/owner/scale/capacity" className="scaleLink"><ChartNoAxesCombined size={17}/>Scale with BION</Link>
        </>}
        <Link aria-label="Inbox" title="Inbox" className="inboxButton" to={'/'+role+'/inbox'}><Bell size={19}/>{unread>0&&<i/>}</Link>
        <span className="avatar" title={user}>{user.split(' ').map(x=>x[0])}</span>
        <button className="logout" onClick={logout} aria-label="Switch role" title="Switch role"><LogOut size={18}/>Switch role</button>
      </div>
    </div></header>
    <main className="wrap school">
      <div className="schoolnav">
        {pages(role).map(k=><NavLink key={k} to={'/'+role+'/'+k}>{labels[k]}</NavLink>)}
        {role==='owner'&&enabled==='true'&&<NavLink to="/owner/bion">Shift review</NavLink>}
      </div>
      {(shift||pathname==='/owner/audit'||(owner&&scenario==='denied'))&&<div className="shiftActions">
        <Link className="link" to="/owner/scale/workload">Custom workload</Link>
        <label className="scenario">Shift options <ChevronDown size={14}/>
          <select value={scenario} aria-label="Demo data" onChange={e=>reset(e.target.value)}>
            {Object.entries(scenarios).map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <button className="icon" aria-label="Reset demo" title="Reset demo" onClick={()=>reset('standard')}><RotateCcw size={16}/></button>
      </div>}
      {scenario==='denied' && owner && ['bion','audit','scale'].includes(section) ? <section className="panel"><h1>Access denied</h1>Only the school owner can view BION and audit history.</section> :
      <Routes>
        <Route path="/:role/:section" element={<School key={pathname}/>}/>
        <Route path="/owner/scale/:model" element={<Studio drafts={drafts} update={update} school={school}/>}/>
        <Route path="/owner/bion" element={<Bion key={revision} state={applied?data['applied'+applied.slotId]:state} applied={applied} notice={notice} decide={decide}/>}/>
        <Route path="/owner/audit" element={<Audit key={scenario} events={[...school.log,...events]}/>}/>
        <Route path="*" element={<Navigate replace to="/"/>}/>
      </Routes>}
    </main>
  </Workspace.Provider>
}
const root = createRoot(document.getElementById('root'))
const enabled = import.meta.env.VITE_BION_ENABLED ?? import.meta.env.DEV.toString()
const demo = import.meta.env.VITE_USE_FIXTURES
if(demo==='true') {
  import('./fixtures/bion.json').then(({default:data})=>root.render(<BrowserRouter><AuthProvider><OwnerDemo data={data}/></AuthProvider></BrowserRouter>))
} else {
  import('./live/Live').then(({default:Live})=>root.render(<BrowserRouter><AuthProvider><Live/></AuthProvider></BrowserRouter>))
}
