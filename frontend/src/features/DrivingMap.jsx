export default function DrivingMap(){
  return <svg aria-hidden="true" viewBox="0 0 490 240" className="mapArt">
    <defs>
      <pattern id="streets" width="106" height="86" patternUnits="userSpaceOnUse" patternTransform="rotate(-27)">
        <rect width="102" height="82" rx="10" fill="#ffffff06" stroke="#85c2a445"/>
        <path d="M42 0V82M0 28H102M68 28V82M0 54H42" stroke="#85c2a432" fill="none"/>
      </pattern>
      <linearGradient id="shade"><stop stopColor="white" stopOpacity="0"/><stop offset=".4" stopColor="white"/></linearGradient>
      <mask id="roadmask"><rect width="490" height="240" fill="url(#shade)"/></mask>
    </defs>
    <g mask="url(#roadmask)">
      <rect width="490" height="240" fill="url(#streets)"/>
      <path d="M-20 200Q150 40 240 115T530 90" stroke="#28615b" strokeWidth="31" fill="none"/>
      <path d="M-10 260L192 157Q211 147 201 127L183 91Q176 77 193 68L355 -14" stroke="#a1ead422" strokeWidth="12" fill="none"/>
      <path id="coursepath" d="M113 197L191 157Q211 147 201 127L183 91Q176 77 193 68L259 35Q274 28 282 43L324 126Q332 142 348 134L418 98" stroke="#94f9c3" strokeWidth="4" fill="none"/>
      <use href="#coursepath" strokeDasharray="3 23" strokeLinecap="round" className="drive"/>
      <circle cx="113" cy="197" r="8" fill="#123932" stroke="#a3f8c9" strokeWidth="4"/>
      <circle cx="418" cy="98" r="25" fill="#a3ffca33"/>
      <path d="M418 98Q384 63 418 57Q452 63 418 98" fill="#acfac9"/><circle cx="418" cy="73" r="7" fill="#173f35"/>
      <g transform="translate(307 93) rotate(-27)">
        <rect x="-14" y="-28" width="34" height="63" rx="10" fill="#10201f" opacity=".65"/>
        <rect x="-15" y="-31" width="30" height="61" rx="10" fill="#e6f0e9" stroke="#20483d" strokeWidth="2"/>
        <path d="M-12 -17Q0 -22 12 -17V17Q0 22 -12 17Z" fill="#224743"/>
        <rect x="-10" y="-10" width="20" height="22" rx="4" fill="#fafdfa"/>
        <path d="M-11 25h7M4 25h7" stroke="#e88156" strokeWidth="3"/>
      </g>
    </g>
  </svg>
}
