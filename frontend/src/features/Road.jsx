// Layered poster illustration for the role selector.
export default function Road(){
  return <svg className="road" aria-hidden="true" viewBox="0 0 720 920" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="sky" x2="0" y2="1"><stop stopColor="#0a3c3c"/><stop offset=".39" stopColor="#77bda8"/><stop offset=".56" stopColor="#f4d59a"/></linearGradient>
      <linearGradient id="sun" x2="0" y2="1"><stop stopColor="#fff4c2"/><stop offset="1" stopColor="#ffab55"/></linearGradient>
      <linearGradient id="paint" x2=".12" y2="1"><stop stopColor="#fff9de"/><stop offset=".37" stopColor="#e9e8cb"/><stop offset=".58" stopColor="#b5cbbb"/><stop offset="1" stopColor="#4e7772"/></linearGradient>
      <linearGradient id="glass" x2="0" y2="1"><stop stopColor="#63847e"/><stop offset=".78" stopColor="#102f31"/></linearGradient>
      <linearGradient id="asphalt" x2=".1" y2="1"><stop stopColor="#6a8981"/><stop offset="1" stopColor="#102d32"/></linearGradient>
      <filter id="paper"><feTurbulence type="fractalNoise" baseFrequency=".68" numOctaves="3" stitchTiles="stitch"/></filter>
      <path id="fir" d="M0 0l-4 -80 -32 8 15 -13 -19 3 23 -22 -14 3 19 -24 -13 2 15 -22 -9 3 14 -24 -6 1L0 -202 10 -164 6 -166 19 -143 12 -146 25 -123 14 -125 32 -101 19 -104 41 -82 22 -85 36 -72 4 -80 2 0Z"/>
      <g id="grove">{Array.from({length:34},(_,i)=><use key={i} href="#fir" transform={'translate('+i*22+' '+(i%3*6)+') scale('+(0.3+0.31*Math.pow(Math.sin(i*7.4),2))+')'}/>)}</g>
    </defs>
    <rect width="720" height="920" fill="url(#sky)"/>
    <circle cx="447" cy="379" r="119" fill="url(#sun)"/>
    <g fill="#ffedbf" opacity=".48" className="cloud">
      <path d="M120 353l125 -9 83 5 88 4zM315 376l180 -6 146 7zM470 310l105 -7 155 7z"/>
    </g>
    <path fill="#66948a" d="M0 393L96 357 226 399 326 369 388 410 475 382 514 393 592 329 720 393V623H0Z"/>
    <path fill="#397771" d="M0 288L129 363 215 373 342 456 450 432 572 395 720 419V635H0Z"/>
    <path fill="#235e58" d="M0 480L144 421 270 455 353 490 472 462 592 373 720 307V670H0Z"/>
    <use href="#grove" fill="#255d55" transform="translate(0 555) scale(1 .66)"/>
    <path fill="#194c47" d="M0 360Q212 490 334 512T720 398V730H0Z"/>
    <use href="#grove" fill="#194c47" transform="translate(5 396) rotate(22)"/>
    <use href="#grove" fill="#194c47" transform="translate(352 580) rotate(-18)"/>
    <path fill="#0a3635" d="M0 457L194 532 343 554 720 481V920H0Z"/>
    <use href="#grove" fill="#0a3635" transform="translate(-160 503) rotate(17) scale(1.4)"/>
    <use href="#grove" fill="#0a3635" transform="translate(473 608) rotate(-17) scale(1.5)"/>
    <g fill="#052a2a">
      {[[-3,695,2.6],[78,695,1.8],[126,688,1.25],[166,668,.93],[714,754,3],[638,686,1.69],[580,683,1.17]].map(([x,y,s])=><use key={x} href="#fir" transform={'translate('+x+' '+y+') scale('+s+')'}/>)}
    </g>
    <path fill="#48745d" d="M0 610Q190 589 312 553Q392 546 720 627V920H0Z"/>
    <path d="M0 651L300 568 720 657V920H0Z" fill="#173e35"/>
    <path fill="url(#asphalt)" d="M306 550C645 535 148 577 394 602Q621 629 720 744V920H0V818Q48 729 330 670C480 637 136 613 288 576Q324 566 391 557Q435 548 306 550"/>
    <path fill="#f2e8c0" d="M0 820Q58 721 330 670C478 637 136 613 288 576Q324 566 391 557Q435 548 306 550C471 545 351 559 289 578C150 615 493 636 334 674Q55 741 0 859Z"/>
    <path fill="#f1e8cc" d="M419 606Q620 627 720 745V768Q618 634 419 606"/>
    <path fill="#f2c568" d="M145 920L202 853 236 853 193 920ZM276 806L318 779 339 778 306 806ZM366 751L392 736 408 736 385 751ZM429 710L447 695 457 695 443 710ZM459 676L454 666 462 666 468 676ZM439 650L416 640 422 640 446 650ZM383 627L355 620 360 620 389 627Z"/>
    <g fill="#e9e5bf">{[[50,736,1],[200,685,.53],[289,662,.32],[653,656,.65],[570,623,.31]].map(([x,y,z])=><g key={x} transform={'translate('+x+' '+y+') scale('+z+')'}><rect width="10" height="60" rx="3"/><path fill="#e68348" d="M0 7h10v15H0z"/></g>)}</g>
    <g className="roadCar" transform="translate(498 755) rotate(-3) scale(.86)">
      <ellipse cy="59" rx="159" ry="20" fill="#021617" opacity=".55"/>
      <g className="ride">
        <rect x="-125" y="10" width="33" height="53" rx="7" fill="#081e20"/><rect x="92" y="10" width="33" height="53" rx="7" fill="#081e20"/>
        <path d="M-102 -37L-131 -44Q-149 -43 -144 -32L-111 -26H111L144 -32Q149 -43 131 -44L102 -37Z" fill="#183938"/>
        <path d="M-130 27L-128 -21L-110 -46L-80 -87Q-75 -98 0 -98T80 -87L110 -46L128 -21L130 27L120 44H-120Z" fill="url(#paint)" stroke="#102b2d" strokeWidth="3"/>
        <path d="M-99 -42L-72 -85Q0 -94 72 -85L99 -42Q0 -31 -99 -42" fill="url(#glass)"/>
        <path d="M-96 -47L-69 -82L-10 -87L-57 -48Z" fill="#cdebd6" opacity=".2"/>
        <path d="M-121 -18H121L114 9H-114Z" fill="#123437"/>
        {[-1,1].map(d=><g key={d} transform={'scale('+d+' 1)'}><path d="M58 -14H116V1H67Z" fill="#ff633b"/><path d="M68 -10H111" stroke="#ffdaa3" strokeWidth="4"/></g>)}
        <path d="M-128 26H128L119 48H-119Z" fill="#112c2d"/><path d="M-127 22H127" stroke="#e6eed4" strokeWidth="4"/>
        <rect x="-33" y="3" width="66" height="20" rx="3" fill="#fff3d6"/><text y="17" fontSize="12" fontWeight="700" textAnchor="middle" letterSpacing="2">FG 01</text>
        <rect x="-21" y="-116" width="42" height="17" rx="3" fill="#ffeacf"/><text y="-103" textAnchor="middle" fontSize="14" fontWeight="700" fill="#c3391d">L</text>
      </g>
    </g>
    <rect width="720" height="920" filter="url(#paper)" opacity=".09" style={{mixBlendMode:'soft-light'}}/>
  </svg>
}
