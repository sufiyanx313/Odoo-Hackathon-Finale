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
  const token=useRef(null)
  const navigate=useNavigate()
  function logout(){token.current=null;setUser(null);choose(null);navigate('/',{replace:true})}
  const [api]=useState(()=>createClient(()=>token.current,logout))
  useEffect(()=>{
    const deny=()=>navigate('/403')
    window.addEventListener('firstgear:forbidden',deny)
    return ()=>window.removeEventListener('firstgear:forbidden',deny)
  },[navigate])
  function login(id){choose(id);navigate(home(id),{replace:true})}
  async function authenticate(phone,password,expectedRole){
    const session=await api.post('/auth/login',{phone:phone.trim(),password})
    if(!session?.token)throw Error('Sign in failed.')
    token.current=session.token
    try{
      const account=await api.get('/auth/me')
      if(!Object.hasOwn(roles,account.role))throw Error('Unknown account role.')
      if(expectedRole&&account.role!==expectedRole)throw Error('Select the role assigned to this account.')
      setUser(account)
      login(account.role)
    }catch(error){token.current=null;throw error}
  }
  return <Auth.Provider value={{role,login,logout,api,user,authenticate}}>{children}</Auth.Provider>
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

