const quotes = {
  capacity:'“An open slot is a lesson waiting to happen.”',
  conversion:'“The next enrolment may be one call away.”',
  leakage:'“Every lesson taught deserves a line on the bill.”',
  fleet:'“Compare cars by the hour they teach.”',
  hiring:'“A full waiting list is only half the hiring decision.”',
  skills:'“Give the hardest skill the most practice.”',
  pricing:'“A new price changes the number of seats you need to fill.”',
  workload:'“A small shift can make room for both instructors.”',
}

export default function Scanning({model}){
  return <div className="scanning" role="status">
    <svg className="growthArrow" viewBox="0 0 84 52" fill="none" stroke="currentColor"
      strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path className="growthLine" pathLength="100" d="M5 45 30 20 45 35 77 3"/>
      <path className="growthTip" d="M59 3H77V21"/>
    </svg>
    <div className="scanLabel">Analysing scenario</div>
    <blockquote>{quotes[model]}</blockquote>
  </div>
}
