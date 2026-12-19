// Axonometric columns share a 0–100% scale. Only their heights animate.
export default function LoadChart({loads}) {
  return <svg viewBox="0 0 338 254" className="chart" aria-hidden="true">
    <defs>
      <pattern id="mesh" width="46" height="22" patternUnits="userSpaceOnUse">
        <path d="M0 0 46 22M0 22 46 0" stroke="#a3fad1" strokeWidth=".55" opacity=".26"/>
      </pattern>
      <radialGradient id="fade"><stop stopColor="white"/><stop offset="1" stopColor="white" stopOpacity="0"/></radialGradient>
      <mask id="ground"><ellipse cx="169" cy="180" rx="195" ry="80" fill="url(#fade)"/></mask>
      {['#9affc8','#95cfff'].map((c,i)=><g key={c}>
        <linearGradient id={'face'+i} x2="0" y2="1">
          <stop stopColor={c} stopOpacity=".97"/><stop offset="1" stopColor={c} stopOpacity=".12"/>
        </linearGradient>
        <linearGradient id={'top'+i} x2=".75" y2="1">
          <stop stopColor="#fff"/><stop offset="1" stopColor={c}/>
        </linearGradient>
      </g>)}
    </defs>
    <rect width="338" height="254" fill="url(#mesh)" mask="url(#ground)"/>
    {loads.map((value,i)=>{
      const h = Math.min(100,value??0)*1.53
      const color = i?'#93caff':'#98ffc1'
      return <g key={i} transform={'translate('+(99+i*132)+' 179)'}>
        <path d="M-60 0 0 29 60 0 0 -29Z" stroke={color} strokeOpacity=".6" fill={color} fillOpacity=".06"/>
        <g transform="matrix(1 .48 0 1 -49 0)">
          <rect className="column" width="49" height="1" fill={'url(#face'+i+')'} style={{transform:'scaleY('+(-h)+')'}}/>
        </g>
        <g transform="matrix(1 -.48 0 1 0 23.52)">
          <rect className="column" width="49" height="1" fill={'url(#face'+i+')'} opacity=".62" style={{transform:'scaleY('+(-h)+')'}}/>
        </g>
        <g transform="translate(0 23.52)">
          <g className="column" style={{transform:'translateY('+(-h)+'px)'}}>
            <path d="M-49 -23.52 0 0 49 -23.52 0 -47.04Z" fill={'url(#top'+i+')'} stroke="white" strokeOpacity=".85"/>
            <path d="M-34 -23.52 0 -7 34 -23.52 0 -40Z" fill="none" stroke="#fff" opacity=".55"/>
          </g>
        </g>
        {Array.from({length:Math.floor(h/9)},(_,j)=><path key={j} transform={'translate(0 '+(23-j*9)+')'} d="M-49 -23.52 0 0 49 -23.52" fill="none" stroke={color} opacity=".28" strokeWidth=".75"/>)}
        <text y="52" textAnchor="middle" fill={color} fontSize="13" fontWeight="600">{i?'KM':'AS'}</text>
      </g>
    })}
  </svg>
}
