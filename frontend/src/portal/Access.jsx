import {useState,createContext,useContext,useEffect,useRef} from 'react'
import {Link,useNavigate} from 'react-router-dom'
import {ArrowRight,BriefcaseBusiness,Building2,CarFront,GraduationCap,UsersRound,CircleGauge as Wheel,MapPin} from 'lucide-react'
import Road from '../features/Road'
import {createClient} from '../api/client'

export const roles={
  owner:['Owner','Rohan Shah',BriefcaseBusiness,'overview reports fees payroll fleet schedule learners enquiries licence courses'],
  office:['Office','Mira Kulkarni',Building2,'overview enquiries learners schedule licence fees courses'],
  instructor:['Instructor','Aarav Shah',Wheel,'overview schedule learners'],
  learner:['Learner','Priya Joshi',GraduationCap,'overview schedule progress quiz licence fees courses'],
  parent:['Parent','Asha Joshi',UsersRound,'overview progress'],
  fleet:['Fleet manager','Dev Patel',CarFront,'overview fleet schedule']
}
export const labels={overview:'Overview',reports:'Reports',courses:'Courses',learners:'Learners',schedule:'Schedule',enquiries:'Enquiries',progress:'Progress',licence:'Licence',quiz:'Practice quiz',fees:'Fees',fleet:'Fleet',payroll:'Payroll',inbox:'Inbox'}
labels.history='Audit trail'
labels.shift='Shift review'
export const pages=role=>roles[role][3].split(' ')
export const home=role=>'/'+role+'/overview'
const Auth=createContext(null)
export const useAuth=()=>useContext(Auth)
export function AuthProvider({children}){
  const [role,choose]=useState(null)
  const [user,setUser]=useState(null)
  const [sessionNotice,setSessionNotice]=useState('')
  const live=import.meta.env.VITE_USE_FIXTURES!=='true'
  const key='fg:session'
  const [initial]=useState(()=>live?localStorage.getItem(key)||sessionStorage.getItem(key):null)
  const session=useRef(initial)
  const [restoring,restore]=useState(session.current?'loading':null)
  const navigate=useNavigate()
  function forget(notice=''){
    if(live&&localStorage.getItem(key)===session.current)localStorage.removeItem(key)
    session.current=null
    setUser(null)
    choose(null)
    restore(null)
    setSessionNotice(notice)
    if(!['/forgot-password','/reset-password'].includes(window.location.pathname)){
      navigate('/',{replace:true})
    }
  }
  const [api]=useState(()=>createClient(()=>session.current,()=>forget('Your session has ended. Sign in again.')))
  useEffect(()=>{
    if(!live)return
    // Migrate the previous tab-only selector. The token stays in the HttpOnly cookie.
    if(sessionStorage.getItem(key)){
      if(!localStorage.getItem(key)&&session.current)localStorage.setItem(key,session.current)
      sessionStorage.removeItem(key)
    }
    function sync(){
      // Discard the previous user's page state when another tab changes accounts.
      if(localStorage.getItem(key)!==session.current)window.location.replace('/')
    }
    window.addEventListener('storage',sync)
    window.addEventListener('pageshow',sync)
    sync()
    return ()=>{
      window.removeEventListener('storage',sync)
      window.removeEventListener('pageshow',sync)
    }
  },[live])
  async function logout(){
    const id=session.current
    try{
      if(id)await api.post('/auth/logout',{}, {headers:{'X-FirstGear-Session':id}})
      if(id===session.current)forget()
    }catch{
      setSessionNotice('Sign-out could not be confirmed. Please retry.')
    }
  }
  useEffect(()=>{
    if(restoring!=='loading')return
    let active=true
    api.get('/auth/me').then(account=>{
      if(!active)return
      if(!Object.hasOwn(roles,account.role))return forget()
      setUser(account)
      choose(account.role)
      restore(null)
    }).catch(error=>{
      if(active&&error.status!==401)restore('retry')
    })
    return ()=>{active=false}
  },[api,restoring])
  function login(id){choose(id);navigate(home(id),{replace:true})}
  async function authenticate(phone,password,expectedRole){
    const id=crypto.randomUUID()
    const headers={'X-FirstGear-Session':id}
    await api.post('/auth/login',{phone:phone.trim(),password,expectedRole},{headers})
    try{
      const account=await api.get('/auth/me',{headers})
      if(!Object.hasOwn(roles,account.role))throw Error('Unknown account role.')
      if(expectedRole&&account.role!==expectedRole)throw Error('Select the role assigned to this account.')
      localStorage.setItem(key,id)
      session.current=id
      setUser(account)
      setSessionNotice('')
      login(account.role)
    }catch(error){
      api.post('/auth/logout',{}, {headers}).catch(()=>{})
      throw error
    }
  }
  if(restoring==='loading')return <main className="wrap" role="status">Restoring your session...</main>
  if(restoring==='retry')return <main className="wrap">
    <p role="alert">Could not reach the school service.</p>
    {sessionNotice&&<p role="alert">{sessionNotice}</p>}
    <button className="primary" onClick={()=>restore('loading')}>Retry</button>
    <button className="secondary" onClick={logout}>Sign out</button>
  </main>
  return <Auth.Provider value={{role,login,logout,api,user,authenticate,sessionNotice}}>{children}</Auth.Provider>
}
export function Brand({to}){
  return <Link className="brand" to={to}><img width="35" height="35" src="/gear.svg" alt=""/>FirstGear</Link>
}
export function Login(){
  const {login}=useAuth()
  const [choice,select]=useState('owner')
  return <div className="entryPage">
    <div className="poster"><Road/><div className="posterTop"><Brand to="/"/><span><MapPin size={16}/> Pune</span></div></div>
    <div className="loginBox">
      <form onSubmit={e=>{e.preventDefault();login(choice)}}>
        <div className="kicker">FirstGear driving school</div>
        <h1>Welcome back</h1>
        <p>Choose your role to sign in.</p>
        <fieldset aria-label="Your role">
          {Object.entries(roles).map(([id,[title,,Icon]])=><label key={id} className={choice===id?'chosenRole':''}>
            <input type="radio" name="role" value={id} checked={choice===id} onChange={()=>select(id)}/>
            <Icon size={22} strokeWidth={1.7}/>{title}<i/>
          </label>)}
        </fieldset>
        <button className="primary">Sign in <ArrowRight size={18}/></button>
      </form>
    </div>
  </div>
}

