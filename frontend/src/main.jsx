import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter, NavLink, Routes, Route, Navigate} from 'react-router-dom'
import {ChartNoAxesCombined, History, ChevronDown, RotateCcw} from 'lucide-react'
import '@fontsource-variable/manrope/index.css'
import '@fontsource-variable/ibm-plex-sans/index.css'
import './style.css'
import Bion from './features/bion/Bion'
import Audit from './features/audit/Audit'
import {seed, recordDecision} from './fixtures/history'

const scenarios = {
  standard:'Morning shift', missing:'Missing rate', leave:'Zero capacity',
  preference:'No eligible move', stale:'Stale preview', denied:'Permission denied'
}
function OwnerDemo({data}) {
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
    setNotice({id:records[0].decision,text:action==='approve'?'Demo schedule updated.':'Declined. Schedule unchanged.'})
    setRevision(v=>v+1)
  }
  return <>
    <header><div className="wrap bar">
      <div className="brand"><svg width="35" height="35" viewBox="0 0 36 36" aria-hidden="true">
        <rect width="36" height="36" rx="10" fill="#0b362c"/>
        <path fill="#a2f6c2" d="M11 8H30L27 13H9ZM8 16H24L21 21H13L10 28H4Z"/>
      </svg>FirstGear</div>
      <nav>
        <NavLink to="/owner/bion"><ChartNoAxesCombined size={18}/>BION</NavLink>
        <NavLink to="/owner/audit"><History size={17}/>Audit trail</NavLink>
      </nav>
      <div className="tools">
        <label className="scenario">Demo data <ChevronDown size={14}/>
          <select value={scenario} aria-label="Demo data" onChange={e=>reset(e.target.value)}>
            {Object.entries(scenarios).map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <button className="icon" aria-label="Reset demo" title="Reset demo" onClick={()=>reset('standard')}><RotateCcw size={16}/></button>
        <span className="avatar">RS</span>
      </div>
    </div></header>
    <main className="wrap">
      {scenario==='denied' ? <section className="panel"><h1>Access denied</h1>Only the school owner can view BION and audit history.</section> :
      <Routes>
        <Route path="/owner/bion" element={<Bion key={revision} state={applied?data['applied'+applied.slotId]:state} applied={applied} notice={notice} decide={decide}/>}/>
        <Route path="/owner/audit" element={<Audit key={scenario} events={events}/>}/>
        <Route path="*" element={<Navigate replace to="/owner/bion"/>}/>
      </Routes>}
      <footer>FirstGear &nbsp; / &nbsp; Owner workspace <span>Fictional data · Changes reset on reload</span></footer>
    </main>
  </>
}
const root = createRoot(document.getElementById('root'))
const enabled = import.meta.env.VITE_BION_ENABLED ?? import.meta.env.DEV.toString()
const demo = import.meta.env.VITE_USE_FIXTURES ?? import.meta.env.DEV.toString()
if(enabled==='true' && demo==='true') {
  import('./fixtures/bion.json').then(({default:data})=>root.render(<BrowserRouter><OwnerDemo data={data}/></BrowserRouter>))
} else root.render(<main>BION demo disabled. The owner API is not connected.</main>)
