import axios from 'axios'

export class ApiError extends Error {
  constructor(status,{message='Request failed',code='NETWORK_ERROR',details}={}){
    super(message)
    Object.assign(this,{status,code,details})
  }
}
export const withIdempotency=(key=crypto.randomUUID())=>({headers:{'Idempotency-Key':key}})

export function createClient(getSession,logout){
  const client=axios.create({baseURL:import.meta.env.VITE_API_BASE_URL||'/api/v1',timeout:12000})
  client.interceptors.request.use(config=>{
    const id=getSession()
    if(id&&!config.headers.has('X-FirstGear-Session'))config.headers.set('X-FirstGear-Session',id)
    return config
  })
  client.interceptors.response.use(r=>r.data.data,error=>{
    const status=error.response?.status
    if(status===401&&getSession()&&error.config?.headers?.get('X-FirstGear-Session')===getSession())logout()
    const problem=error.response?.data?.error
    throw new ApiError(status,problem?{...problem,details:problem.details??problem}:{message:status===403?'Access denied.':'School services are unavailable. Please retry.'})
  })
  return client
}
