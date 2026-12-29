import {useEffect,useState,lazy,Suspense,useRef} from 'react'
import {NavLink,Navigate,Link,useNavigate,useLocation,Routes,Route} from 'react-router-dom'
import {ArrowRight,Search,Eye,EyeOff,RefreshCw,Bell,LogOut,ChartNoAxesCombined,ChevronDown,Check,MapPin,Menu,X} from 'lucide-react'
import {Brand,useAuth,home,roles,labels} from '../portal/Access'
import Road from '../features/Road'
import {Window,Load,LiveContext,useLive,useRead,initials,date,stamp,day,Empty,Field} from './common'
import {Office,Courses,Enquiries,Learners,Bills} from './Office'
import {Agenda,Personal,Quiz,Licence,Fleet} from './Training'
import {Instructor} from './Teaching'
import {Reports,Payroll,History,Shift} from './Owner'
import './live.css'
import {SchoolFooter} from './SchoolFooter'
import Recovery from './Recovery'
import './finish.css'
const Studio=lazy(()=>import('../features/bion/Studio'))
const menus={
  owner:'overview reports enquiries learners schedule licence fees payroll fleet courses shift history',
  office:'overview enquiries learners schedule licence fees courses',
  learner:'overview schedule quiz fees courses',
  instructor:'overview learners',
  parent:'overview',
  fleet:'overview'
}
const headings={office:'Front desk',owner:'School overview',learner:'My driving course',parent:'Learner progress',instructor:'My teaching day',fleet:'Fleet operations'}
const screens={reports:Reports,shift:Shift,history:History,payroll:Payroll,enquiries:Enquiries,learners:Learners,courses:Courses,schedule:Agenda,fees:Bills,licence:Licence,quiz:Quiz,fleet:Fleet}
const dashboards={owner:Office,office:Office,learner:Personal,parent:Personal,instructor:Instructor,fleet:Fleet}
function Login(){
  const {authenticate,api,sessionNotice}=useAuth()
  const [role,select]=useState('')
  const [signup,register]=useState(false)
  const [phone,setPhone]=useState('')
  const local=import.meta.env.VITE_LOCAL_SCHOOL==='true'
  function switchForm(next){
    register(next);select(next?'learner':'');fail('');setPhone('');reveal(false)
  }
  const [show,reveal]=useState(false)
  const [busy,set]=useState(false)
  const [error,fail]=useState('')
  return <div className="entryPage accountLogin">
    <div className="poster"><Road/><div className="posterTop"><Brand to="/"/><span><MapPin size={16}/>Pune</span></div></div>
    <div className="loginBox"><form onSubmit={async e=>{
      e.preventDefault()
      if(busy)return
      const f=new FormData(e.currentTarget)
      set(true);fail('')
      try{
        if(signup){
          if(f.get('password')!==f.get('confirm'))throw Error('Passwords do not match.')
          await api.post('/auth/signup',{full_name:f.get('name'),phone,password:f.get('password')})
          register(false)
        }
        await authenticate(phone,f.get('password'),role)
      }catch(err){fail(err.message)}finally{set(false)}
    }}>
      <div className="kicker">{local?'FirstGear · Local school':'FirstGear driving school'}</div><h1>{signup?'Create account':'Welcome back'}</h1>
      {signup?<><p>Sign up as a learner</p><label>Full name<input name="name" autoComplete="name" maxLength={100} required/></label></>:<fieldset className="loginRoles" aria-label="Your role" disabled={busy}>
        {Object.entries(roles).map(([id,[name,,Icon]],i)=><label key={id} className={role===id?'chosenRole':''}><input type="radio" name="role" checked={role===id} onChange={()=>{select(id);fail('');if(local)setPhone('900000000'+i)}}/><Icon size={18}/>{name}</label>)}
      </fieldset>}
      <label>Phone number<input value={phone} onChange={e=>setPhone(e.target.value)} pattern={signup?'[0-9]{10}':undefined} autoComplete="username" name="phone" type="tel" placeholder="Enter your phone number" required/></label>
      <label>Password<span className="secret"><input autoComplete={signup?'new-password':'current-password'} minLength={signup?10:undefined} name="password" required type={show?'text':'password'} placeholder="Enter your password"/>
      <button type="button" aria-label={show?'Hide password':'Show password'} onClick={()=>reveal(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></span></label>
      {signup&&<label>Confirm password<input required name="confirm" type="password" autoComplete="new-password" placeholder="Repeat password"/></label>}
      {error&&<div className="fault" role="alert">{error}</div>}
      {!error&&sessionNotice&&<div className="fault" role="status">{sessionNotice}</div>}
      <button disabled={busy} className="primary">{busy?'Please wait…':signup?'Create account':'Sign in'}<ArrowRight size={18}/></button>
      <button type="button" className="link authToggle" disabled={busy} onClick={()=>switchForm(!signup)}>{signup?'Back to sign in':'Sign up as a learner'}</button>
      {!signup&&<Link className="link authToggle" to="/forgot-password">Forgot password?</Link>}
    </form><SchoolFooter compact/></div>
  </div>
}
function Inbox(){
  const q=useRead('/notifications/mine')
  return <Load q={q}>{items=>items.length?items.map(n=><div key={n.id} className="item"><small>{stamp(n.sent_at)}</small><div>{n.body}</div></div>):<Empty>No messages yet</Empty>}</Load>
}
function Preferences({close}){
  const {user,role,logout,api,sessionNotice}=useAuth()
  const [prefs,set]=useState({compact:document.body.classList.contains('compact'),motion:document.body.classList.contains('still')})
  const [create,edit]=useState(false)
  const {notify}=useLive()
  function change(key,checked){
    const next={...prefs,[key]:checked}
    set(next);apply(next)
    localStorage.setItem('fg:preferences:'+user.id,JSON.stringify(next))
  }
  if(create)return <Window title="Add office account" close={()=>edit(false)} submit="Create account" save={async f=>{await api.post('/users',f);notify('Office account created')}}>
    <Field label="Full name" name="full_name" required/><Field label="Phone" type="tel" name="phone" required/><Field label="Password" type="password" autoComplete="new-password" minLength="12" name="password" required/>
  </Window>
  return <Window title="My account" close={close}>
    <div className="identity"><i className="avatar">{initials(user.full_name)}</i><div><b>{user.full_name}</b><small>{roles[role][0]} · {user.phone}</small></div></div>
    <div className="kicker">Display preferences</div>
    {[['compact','Compact tables'],['motion','Reduce motion']].map(([k,label])=><label className="check" key={k}><input type="checkbox" checked={prefs[k]} onChange={e=>change(k,e.target.checked)}/>{label}</label>)}
    {role==='owner'&&<button type="button" className="link" onClick={()=>edit(true)}>Add office account</button>}
    {sessionNotice&&<p className="fault" role="alert">{sessionNotice}</p>}
    <button type="button" className="secondary signOut" onClick={logout}><LogOut size={16}/>Sign out</button>
  </Window>
}
function apply(p){
  document.body.classList.toggle('compact',!!p.compact)
  document.body.classList.toggle('still',!!p.motion)
}
function Finder({close,links}){
  const [text,set]=useState('')
  const {role}=useAuth()
  const navigate=useNavigate()
  const search=['owner','instructor','office'].includes(role)
  const results=links.filter(([label])=>label.toLowerCase().includes(text.toLowerCase()))
  return <Window title="Quick access" close={close}>
    <input autoFocus aria-label="Find a page" type="search" placeholder={search?'Page, learner name or phone':'Find a page'} value={text} onChange={e=>set(e.target.value)}/>
    {search&&text.trim()&&<button type="button" className="jump" onClick={()=>{navigate('/'+role+'/learners',{state:{search:text.trim()}});close()}}>Search learners for “{text}”</button>}
    {results.map(([label,path])=><Link className="jump" key={path} onClick={close} to={path}>{label}<ArrowRight size={15}/></Link>)}
    {!results.length&&!search&&<Empty>No matching pages</Empty>}
  </Window>
}
function BionPage({drafts,update}){
  const q=useRead('/workspace/suggestions')
  return <Suspense fallback={<p>Loading scenarios…</p>}><Studio drafts={drafts} update={update} live={q}/></Suspense>
}
function SignedIn(){
  const {role,user}=useAuth()
  const [popup,open]=useState(null)
  const [revision,bump]=useState(0)
  const [notice,say]=useState('')
  const [drafts,update]=useState({})
  const [child,selectChild]=useState(null)
  const [menuOpen,showMenu]=useState(false)
  const {pathname,key}=useLocation()
  const timer=useRef()
  const mobileMenu=useRef()
  const parts=pathname.split('/')
  const section=parts[2]
  const pages=menus[role].split(' ')
  const scale=role==='owner'&&import.meta.env.VITE_BION_ENABLED!=='false'
  const links=pages.map(k=>[labels[k],'/'+role+'/'+k])
  const Screen=section==='overview'?dashboards[role]:screens[section]
  const title=section==='overview'?headings[role]:labels[section]||'Scale with BION'
  useEffect(()=>{
    document.title=title+' · FirstGear'
    window.scrollTo(0,0)
    open(null)
    mobileMenu.current?.close()
  },[title,pathname])
  useEffect(()=>{
    const desktop=matchMedia('(min-width: 768px)')
    const closeOnDesktop=event=>{if(event.matches)mobileMenu.current?.close()}
    desktop.addEventListener('change',closeOnDesktop)
    return ()=>desktop.removeEventListener('change',closeOnDesktop)
  },[])
  useEffect(()=>{
    try{apply(JSON.parse(localStorage.getItem('fg:preferences:'+user.id)||'{}'))}catch{}
    const shortcut=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
      e.preventDefault()
      if(!document.querySelector('dialog[open]'))open('search')
    }}
    window.addEventListener('keydown',shortcut)
    return ()=>{window.removeEventListener('keydown',shortcut);clearTimeout(timer.current);apply({});document.title='FirstGear'}
  },[user])
  function notify(text){
    clearTimeout(timer.current);say(text);timer.current=setTimeout(()=>say(''),4000)
  }
  function refresh(){bump(n=>n+1)}
  if(parts[1]!==role||!(pages.includes(section)&&parts.length===3||scale&&section==='scale'&&parts.length===4))return <Navigate replace to={home(role)}/>
  const close=()=>open(null)
  return <LiveContext.Provider value={{revision,refresh,notify,child,selectChild}}>
    <header><div className="wrap bar topbar liveBar">
      <Brand to={home(role)}/><span className="roleName">{roles[role][0]}</span>
      <div className="tools">
        {(links.length>1||scale)&&<button type="button" className="mobileMenuButton" aria-label="Open navigation"
          aria-expanded={menuOpen} aria-controls="school-mobile-menu" onClick={()=>{mobileMenu.current.showModal();showMenu(true)}}><Menu size={21}/></button>}
        {scale&&<Link className="scaleLink" to="/owner/scale/capacity"><ChartNoAxesCombined size={17}/>Scale with BION</Link>}
        <button className="quick" title="Quick access" aria-label="Quick access" onClick={()=>open('search')}><Search size={17}/><span>Search</span><kbd>Ctrl K</kbd></button>
        <button className="inboxButton" aria-label="Inbox" onClick={()=>open('inbox')}><Bell size={19}/></button>
        <button className="profile" aria-label="My account" onClick={()=>open('profile')}><i className="avatar">{initials(user.full_name)}</i><span>{user.full_name.split(' ')[0]}</span><ChevronDown size={14}/></button>
      </div>
    </div></header>
    <main className="wrap school live">
      {links.length>1&&<nav className="schoolnav desktopSchoolNav" aria-label="School navigation">{links.map(([name,path])=><NavLink key={path} to={path}>{name}</NavLink>)}</nav>}
      {section==='scale'?<Routes><Route path="/owner/scale/:model" element={<BionPage drafts={drafts} update={update}/>}/></Routes>:
        <div key={key} className="portal">
          <div className="line schoolhead"><div><div className="kicker">{user.full_name} &nbsp; / &nbsp; {date(day())}</div><h1>{title}</h1></div>
          {section!=='quiz'&&<button className="refresh" onClick={refresh} title="Refresh records" aria-label="Refresh records"><RefreshCw key={revision} size={17}/></button>}</div>
          <Screen/>
        </div>}
      {popup==='search'&&<Finder links={scale?[...links,['Scale with BION','/owner/scale/capacity']]:links} close={close}/>}
      {popup==='profile'&&<Preferences close={close}/>}
      {popup==='inbox'&&<Window title="Inbox" close={close}><Inbox/></Window>}
      {notice&&<div role="status" className="toast"><Check size={17}/>{notice}</div>}
    </main>
    <dialog id="school-mobile-menu" ref={mobileMenu} className="mobileSchoolMenu" aria-labelledby="school-menu-title" onClose={()=>showMenu(false)}>
      <div className="line"><h2 id="school-menu-title">Navigation</h2><button type="button" aria-label="Close navigation" onClick={()=>mobileMenu.current.close()}><X size={20}/></button></div>
      <nav aria-label="School navigation">
        {(scale?[...links,['Scale with BION','/owner/scale/capacity']]:links).map(([name,path])=>
          <NavLink key={path} to={path} onClick={()=>mobileMenu.current.close()}>{name}</NavLink>)}
      </nav>
    </dialog>
    <SchoolFooter/>
  </LiveContext.Provider>
}
export default function Live(){
  const {user}=useAuth()
  const {pathname}=useLocation()
  if(pathname==='/forgot-password')return <Recovery key="forgot"/>
  if(pathname==='/reset-password')return <Recovery key="reset" reset/>
  return user?<SignedIn key={user.id}/>:pathname==='/'?<Login/>:<Navigate replace to="/"/>
}
