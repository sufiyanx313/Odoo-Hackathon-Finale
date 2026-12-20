const steps = {
  capacity:'Matching instructor and vehicle availability',
  conversion:'Checking open enquiries against capacity',
  leakage:'Comparing billed balances and extra lessons',
  fleet:'Comparing costs per teaching hour',
  hiring:'Checking demand against staffing costs',
  skills:'Comparing skill gaps',
  pricing:'Checking the break-even enrolment count',
  workload:'Testing lesson transfers'
}

export default function Scanning({model}){
  return <div className="scanning" role="status">
    <div className="analysisDots" aria-hidden="true"><i/><i/><i/></div>
    <div className="scanLabel">Analysing scenario</div>
    <p>{steps[model]}</p>
  </div>
}
