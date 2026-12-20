import {useState} from 'react'
import {Window} from './common'

const pages={
  'About FirstGear':[
    'FirstGear Driving School · Pune, Maharashtra',
    'The school office coordinates course enrolment, practical lessons, licence appointments and fee records. Instructors record practice time and feedback after each lesson.',
    'For help with an enrolment or an account, contact the school reception with your learner name and course.'
  ],
  'Privacy':[
    'The school uses contact details, enrolment documents and payment records to manage training and licence applications.',
    'Instructors and office staff can review learner progress. Linked parents can see lesson feedback and skill assessments.',
    'Display preferences are saved in this browser. Sign out on shared devices. Ask reception to correct personal details or review a linked account.'
  ],
  'Booking policy':[
    'Lesson times use Indian Standard Time. Choose an available instructor and vehicle when you book.',
    'You can move a lesson at least three hours before it starts. Cancelling less than three hours before the start uses one lesson credit.',
    'If a vehicle breaks down, the school checks for a replacement. Contact reception if you need to confirm your vehicle or pickup.'
  ]
}
export function SchoolFooter({compact=false}){
  const [page,open]=useState(null)
  return <>
    <footer className={compact?'schoolFooter compactFooter':'wrap schoolFooter'}>
      {!compact&&<div><strong>FirstGear Driving School</strong><small>© {new Date().getFullYear()} · Pune, Maharashtra</small></div>}
      <div className="footerLinks">{Object.keys(pages).map(name=>
        <button type="button" key={name} onClick={()=>open(name)}>{name}</button>)}</div>
    </footer>
    {page&&<div className="school live policy"><Window title={page} close={()=>open(null)}>
      {pages[page].map(text=><p key={text}>{text}</p>)}
    </Window></div>}
  </>
}
