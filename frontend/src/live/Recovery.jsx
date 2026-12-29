import {useLayoutEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowRight,MapPin} from 'lucide-react'
import {Brand,useAuth} from '../portal/Access'
import Road from '../features/Road'
import {SchoolFooter} from './SchoolFooter'

export default function Recovery({reset=false}){
  const {api}=useAuth()
  const [token]=useState(()=>reset?new URLSearchParams(window.location.hash.slice(1)).get('token'):null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const invalid=reset&&!/^[A-Za-z0-9_-]{43}$/.test(token??'')
  const title=reset?'Reset password':'Forgot password'

  useLayoutEffect(()=>{
    if(reset&&window.location.hash)history.replaceState(history.state,'',window.location.pathname)
  },[reset])

  async function submit(event){
    event.preventDefault()
    if(busy)return
    const data=new FormData(event.currentTarget)
    const password=data.get('password')
    setError('')
    if(reset){
      if(password!==data.get('confirm'))return setError('Passwords do not match.')
      if(new TextEncoder().encode(password).length>72)return setError('Use at most 72 UTF-8 bytes.')
    }
    setBusy(true)
    try{
      if(reset){
        await api.post('/auth/reset-password',{token,password})
        setMessage('Password changed. Sign in with your new password.')
      }else{
        const reply=await api.post('/auth/forgot-password',{email:data.get('email')})
        setMessage(reply.message)
      }
    }catch(err){
      setError(err.message)
    }finally{
      setBusy(false)
    }
  }

  return <main className="entryPage accountLogin">
    <div className="poster"><Road/><div className="posterTop"><Brand to="/"/><span><MapPin size={16}/>Pune</span></div></div>
    <div className="loginBox"><form onSubmit={submit}>
      <h1>{title}</h1>
      {message?<p className="success" role="status">{message}</p>:invalid?
        <p role="alert">This reset link is missing or invalid. <Link to="/forgot-password">Request a new link</Link>.</p>:
        <>
          {reset?<><label>New password<input type="password" name="password" autoComplete="new-password" minLength={10} required/></label>
            <label>Confirm password<input type="password" name="confirm" autoComplete="new-password" minLength={10} required/></label></>:
            <><p>Enter the email address verified by your school. Contact the school office if you need help.</p>
              <label>Email address<input name="email" type="email" autoComplete="email" maxLength={254} required/></label></>}
          {error&&<p className="fault" role="alert">{error} {reset&&<Link to="/forgot-password">Request a new link</Link>}</p>}
          <button className="primary" disabled={busy}>{busy?'Please wait…':reset?'Save new password':'Send reset link'}<ArrowRight size={18}/></button>
        </>}
      <Link className="link authToggle" to="/">Back to sign in</Link>
    </form><SchoolFooter compact/></div>
  </main>
}
