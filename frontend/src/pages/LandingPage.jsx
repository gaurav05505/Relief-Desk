import { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowRight, Menu, X } from 'lucide-react';
import { getStoredToken } from '../services/apiClient';
import { getVolunteerToken } from '../services/volunteerApi';

const incidents = [
  ['CRITICAL', 'People stranded · Sector 4', '20 reports', 'Mira S. · 1.2 km', 'critical'],
  ['HIGH', 'Water entering ground floors', '8 reports', 'Dev K. · 2.4 km', 'high'],
  ['MEDIUM', 'Road blocked near market', '4 reports', 'Asha R. · 3.1 km', 'medium'],
  ['LOW', 'Power outage · Riverside', '2 reports', 'Review queue', 'low'],
];
const stages = [
  ['01', 'Report', 'A person sends a message through the emergency portal.', '“Paani ghar ke andar aa raha hai. 4 log hain.”'],
  ['02', 'Extract', 'AI structures the message into fields for coordinator review.', 'CATEGORY  FLOOD   ·   PEOPLE  4   ·   LANGUAGE  HINDI'],
  ['03', 'Identify', 'Nearby reports are checked for possible duplicates.', '8 REPORTS  →  1 POSSIBLE INCIDENT'],
  ['04', 'Match', 'Eligible volunteers are ranked against incident needs.', 'MIRA S.  ·  BOAT + FIRST AID  ·  1.2 KM'],
  ['05', 'Approve', 'A coordinator reviews the incident and proposed assignment.', 'HUMAN REVIEW  [ APPROVE ]  [ REJECT ]'],
  ['06', 'Track', 'Assignment and incident status updates are shared.', 'PENDING  →  ACCEPTED  →  IN PROGRESS'],
];
const samples = [
  'Water is up to the stairs at Block 4. Three people need a boat.',
  'Sector 4 mein paani bhar gaya hai, do bacche upar fase hain.',
  'सेक्टर चार में पानी घर के अंदर आ गया है, चार लोग हैं।',
  'We are near the old bridge and the water is rising fast.',
];

function Mark({ urgency, x, y, onClick, active }) {
  return <button aria-label={`${urgency} simulated incident`} onClick={onClick} className={`map-mark ${urgency} ${active ? 'selected' : ''}`} style={{ left: `${x}%`, top: `${y}%` }}><i /></button>;
}

export default function LandingPage({ onNavigate }) {
  const [selected, setSelected] = useState(0);
  const [tab, setTab] = useState('Map');
  const [stage, setStage] = useState(0);
  const [sample, setSample] = useState(0);
  const [merged, setMerged] = useState(false);
  const [running, setRunning] = useState(true);
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [step, setStep] = useState(0);
  const [decision, setDecision] = useState('');
  const [volunteer, setVolunteer] = useState('');
  const [activeSection, setActiveSection] = useState('platform');
  const [message, setMessage] = useState('');
  const [reply, setReply] = useState(false);
  const [simRunning, setSimRunning] = useState(false);
  const [simSpeed, setSimSpeed] = useState(1);
  const [editedSample, setEditedSample] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState('All urgencies');
  const [sortOrder, setSortOrder] = useState('Newest');

  useEffect(() => {
    const scroll = () => setScrolled(window.scrollY > 40);
    scroll(); window.addEventListener('scroll', scroll);
    const observer = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) setActiveSection(e.target.id); }), { rootMargin: '-35% 0px -55% 0px' });
    document.querySelectorAll('[data-nav-section]').forEach((el) => observer.observe(el));
    return () => { window.removeEventListener('scroll', scroll); observer.disconnect(); };
  }, []);
  useEffect(() => {
    if (!running) return undefined;
    const id = window.setInterval(() => setSelected((v) => (v + 1) % incidents.length), 2600);
    return () => window.clearInterval(id);
  }, [running]);
  useEffect(() => {
    if (!simRunning) return undefined;
    const id = window.setInterval(() => setStep((value) => {
      if (value >= 8) { setSimRunning(false); return 8; }
      return value + 1;
    }), 4500 / simSpeed);
    return () => window.clearInterval(id);
  }, [simRunning, simSpeed]);
  useEffect(() => {
    if (!menu) return undefined;
    const close = (e) => { if (e.key === 'Escape') setMenu(false); };
    window.addEventListener('keydown', close);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', close); document.body.style.overflow = ''; };
  }, [menu]);

  const demoCount = useMemo(() => step < 3 ? 47 : 4, [step]);
  const hasCoordinatorSession = Boolean(getStoredToken());
  const hasVolunteerSession = Boolean(getVolunteerToken());
  const coordinatorPath = '/coordinator';
  const volunteerPath = hasVolunteerSession ? '/volunteer/dashboard' : '/volunteer/login';
  const coordinatorCtaLabel = hasCoordinatorSession ? 'Coordinator dashboard' : 'Coordinator login';
  const volunteerCtaLabel = hasVolunteerSession ? 'Volunteer dashboard' : 'Volunteer login';
  const go = (path) => { setMenu(false); onNavigate(path); };
  const openRoute = (event, path) => { event.preventDefault(); go(path); };
  const navLinks = [['Platform', '#platform'], ['How it works', '#how'], ['For organizations', '#organizations'], ['Volunteers', '#volunteers'], ['Live demo', '#live-demo']];
  const moveStage = (n) => setStage((n + stages.length) % stages.length);

  return <div className="relief-site">
    <a className="skip-link" href="#main">Skip to content</a>
    <header className={`rd-header ${scrolled ? 'is-scrolled' : ''}`}>
      <a className="rd-wordmark" href="#top"><span>／</span> RELIEF DESK</a>
      <nav className="desktop-nav" aria-label="Main navigation">{navLinks.map(([label, href]) => <a className={activeSection === href.slice(1) ? 'active' : ''} href={href} key={label}>{label}</a>)}</nav>
      <button className="emergency-link" onClick={() => go('/') }><b /> Emergency help</button>
      <button className="menu-toggle" aria-label={menu ? 'Close menu' : 'Open menu'} aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X /> : <Menu />}</button>
    </header>
    {menu && <div className="mobile-menu"><button className="emergency-link" onClick={() => go('/')}><b /> Emergency help</button>{navLinks.map(([label, href]) => <a href={href} onClick={() => setMenu(false)} key={label}>{label}</a>)}<button onClick={() => go(coordinatorPath)}>{coordinatorCtaLabel} <ArrowRight /></button><button onClick={() => go(volunteerPath)}>{volunteerCtaLabel} <ArrowRight /></button></div>}
    <main id="main">
      <section className="hero-section" id="top" data-nav-section="">
        <div className="hero-meta mono"><span>FIELD SYSTEMS / 01</span><span>DEMO ZONE · NORTH BANK</span><span>28°36′ N / 77°12′ E</span></div>
        <h1>WHEN EVERY SECOND<br />MATTERS, COORDINATION<br /><em>MATTERS MORE.</em></h1>
        <div className="hero-bottom"><div><p className="hero-copy">Relief Desk turns emergency reports into verified incidents and approved dispatches, connecting people in need, volunteers and response teams.</p><div className="hero-actions"><a className="button button-dark" href={coordinatorPath} onClick={(e) => openRoute(e, coordinatorPath)}>{coordinatorCtaLabel} <ArrowRight /></a><a className="button button-outline blue-outline" href={volunteerPath} onClick={(e) => openRoute(e, volunteerPath)}>{volunteerCtaLabel} <ArrowRight /></a></div><a className="portal-link" href="/" onClick={(e) => openRoute(e, '/')}>Need emergency help? Open the response portal <ArrowRight /></a></div>
          <div className="hero-console"><div className="console-head mono"><span>FIG. 01 / RESPONSE OVERVIEW</span><span className="demo-tag">DEMO</span></div><div className="mini-console"><div className="mini-map" aria-label="Illustrative map showing simulated incidents">
              <div className="map-grid" />{[[17,25],[44,20],[73,27],[28,59],[62,48],[82,70],[47,76],[12,81],[91,43],[67,89],[36,39],[54,60]].map(([x,y],i)=><Mark key={i} urgency={incidents[i%4][4]} x={x} y={y} active={selected===i%4} onClick={()=>setSelected(i%4)} />)}<span className="vol-dot" style={{left:'53%',top:'31%'}} /><span className="vol-dot" style={{left:'77%',top:'54%'}} /><span className="map-label mono">DEMO ZONE</span><span className="map-scale mono">500 M</span>
            </div><div className="incident-feed"><div className="feed-title mono"><span>LIVE FEED</span><span className="live-dot" /></div>{incidents.map(([urgency,title,count,who],i)=><button key={title} className={`feed-row ${selected===i?'feed-selected':''}`} onMouseEnter={()=>setSelected(i)} onFocus={()=>setSelected(i)} onClick={()=>setSelected(i)}><span className={`urgency-tag ${urgency.toLowerCase()}`}>{urgency}</span><strong>{title}</strong><small>{count} <span>·</span> {who}</small></button>)}<button className="pause-demo" onClick={()=>setRunning(!running)}>{running?'Ⅱ Pause simulation':'▶ Resume simulation'}</button></div></div><div className="console-detail"><span><small>SELECTED INCIDENT</small><b>#{String(selected+41).padStart(4,'0')} · {incidents[selected][0]}</b></span><span><small>REVIEW STATUS</small><b className="lime-text">COORDINATOR REVIEW</b></span><span><small>SUGGESTED VOLUNTEER</small><b className="blue-text">{incidents[selected][3]}</b></span></div></div>
        </div><div className="scroll-note mono"><span>SCROLL TO EXPLORE</span><ArrowDownRight /></div>
      </section>

      <section className="statement-section" id="platform" data-nav-section="platform"><div className="statement-intro"><span className="eyebrow mono">01 / THE PROBLEM</span><h2>An emergency is one problem.<br /><em>Coordinating</em> the response<br />is another.</h2><p>Reports arrive fragmented. Teams see partial pictures. A human coordinator has to bring the response together.</p></div><div className="statement-list"><article><span className="fragment-art">{['help pls','पानी','need a boat','SOS','estamos aquí'].map((x,i)=><i key={x} style={{'--i':i}}>{x}</i>)}</span><span className="eyebrow mono">01 / FRAGMENTED REPORTS</span><h3>Information arrives<br /><em>fragmented.</em></h3></article><article><span className="pin-art"><i /><i /><i /><i /><i /></span><span className="eyebrow mono">02 / DUPLICATE SIGNALS</span><h3>Response teams lack<br /><em>one picture.</em></h3></article><article><span className="vol-art"><i /><i /><i /><i /><i /><i /></span><span className="eyebrow mono">03 / VOLUNTEER MATCHING</span><h3>Volunteers need the<br /><em>right assignment.</em></h3></article></div></section>

      <section className="workflow-section" id="how" data-nav-section="how"><div className="section-top"><span className="eyebrow mono">02 / A HUMAN-LED WORKFLOW</span><h2>From first message<br />to <em>coordinated action.</em></h2></div><div className="workflow-layout"><div className="stage-rail" role="tablist" aria-label="Workflow stages">{stages.map(([num,name],i)=><button role="tab" aria-selected={stage===i} className={stage===i?'current':''} key={num} onClick={()=>moveStage(i)}><span>{num}</span>{name}</button>)}</div><div className="stage-content" tabIndex="0" onKeyDown={(e)=>{if(e.key==='ArrowRight')moveStage(stage+1);if(e.key==='ArrowLeft')moveStage(stage-1);}}><div className="stage-count mono">STAGE {stages[stage][0]} / 06 <span>DEMO WALKTHROUGH</span></div><h3>{stages[stage][1]}</h3><p>{stages[stage][2]}</p><div className="stage-preview"><span className="stage-preview-label mono">INTERFACE PREVIEW / SIMULATED</span><b>{stages[stage][3]}</b></div><div className="stage-controls"><button onClick={()=>moveStage(stage-1)}>← Previous</button><button onClick={()=>moveStage(stage+1)}>Next stage <ArrowRight /></button></div></div></div></section>

      <section className="intelligence-section"><div className="section-top"><span className="eyebrow mono">03 / MESSAGE → STRUCTURE</span><h2>Turn a message into<br /><em>a clearer picture.</em></h2><p>Precomputed samples illustrate how report details can be organized for review.</p></div><div className="extractor"><div className="message-pane"><div className="pane-label mono">PRECOMPUTED SAMPLES <span>SIMULATION ONLY</span></div><div className="sample-buttons">{samples.map((s,i)=><button className={sample===i?'selected':''} key={s} onClick={()=>{setSample(i);setEditedSample('');}}>SAMPLE 0{i+1}</button>)}</div><label htmlFor="sample-message">MESSAGE TEXT</label><textarea id="sample-message" value={sample===0&&editedSample!==''?editedSample:samples[sample]} onChange={(e)=>{setSample(0);setEditedSample(e.target.value);}} /><div className="message-language mono">LANGUAGE: {sample===2?'HINDI':sample===1?'HINGLISH':sample===3?'ENGLISH · VAGUE LOCATION':'ENGLISH'}</div></div><div className="structured-pane"><div className="pane-label mono">STRUCTURED FIELDS <span className="lime-text">REVIEW REQUIRED</span></div><div className="field-grid">{[['CATEGORY','FLOOD'],['URGENCY','HIGH'],['PEOPLE','4'],['NEEDS','BOAT'],['LOCATION','SECTOR 4'],['CONFIDENCE','0.84']].map(([k,v])=><div key={k}><small>{k}</small><b>{v}</b></div>)}</div><p className="truth-note">Extraction and location confidence depend on the incoming report and available location signals.</p></div><div className="merge-strip"><span className="mono">{merged?'20 REPORTS  →  1 VERIFIED INCIDENT':'20 REPORTS  →  20 REPORTS'}</span><button onClick={()=>setMerged(!merged)}>{merged?'Reset pins':'Merge duplicates'} <ArrowRight /></button><div className={`merge-pins ${merged?'pins-merged':''}`}><i /><i /><i /><i /><i /><i /><i /></div></div></div><div className="capability-line mono">CAPABILITIES SHOWN: AI-ASSISTED EXTRACTION · LOCATION RESOLUTION · 600 M DUPLICATE TRIAGE · COORDINATOR REVIEW</div></section>

      <section className="command-section" id="live-demo" data-nav-section="live-demo"><div className="command-kicker mono"><span>04 / COMMAND CENTER</span><span>SIMULATED ENVIRONMENT</span></div><h2>One view for<br /><em>the whole response.</em></h2><div className="command-frame"><div className="command-tabs" role="tablist" aria-label="Command center views">{['Map','Incidents','Volunteers','Assignments','Resources','Activity'].map(x=><button role="tab" aria-selected={tab===x} className={tab===x?'on':''} key={x} onClick={()=>setTab(x)}>{x}</button>)}</div><div className="command-body"><div className="command-main"><div className="callout mono">{tab==='Map'?'PIN SELECTED · CLICK TO INSPECT':`${tab.toUpperCase()} · DEMO DATA`}</div>{tab==='Map'?<div className="command-map"><div className="map-grid" />{[[19,22],[47,36],[70,23],[34,70],[80,67],[59,80]].map(([x,y],i)=><Mark key={i} urgency={incidents[i%4][4]} x={x} y={y} active={selected===i%4} onClick={()=>setSelected(i%4)} />)}</div>:tab==='Incidents'?<><div className="filter-row"><label>Urgency <select id="urgency-filter" value={urgencyFilter} onChange={(e)=>setUrgencyFilter(e.target.value)}><option>All urgencies</option><option>Critical</option><option>High</option><option>Medium</option><option>Low</option></select></label><label>Sort <select value={sortOrder} onChange={(e)=>setSortOrder(e.target.value)}><option>Newest</option><option>Urgency</option></select></label></div>{incidents.map((x,i)=>({x,i})).filter(({x})=>urgencyFilter==='All urgencies'||x[0].toLowerCase()===urgencyFilter.toLowerCase()).sort((a,b)=>sortOrder==='Urgency'?['critical','high','medium','low'].indexOf(a.x[4])-['critical','high','medium','low'].indexOf(b.x[4]):a.i-b.i).map(({x,i})=><button className="command-list-row" key={x[1]} onClick={()=>setSelected(i)}><span className={`urgency-tag ${x[4]}`}>{x[0]}</span><b>{x[1]}</b><small>{x[2]}</small></button>)}</>:<div className="command-list">{(tab==='Volunteers'?['Mira S. · Available · Boat + first aid','Dev K. · Available · Transport','Asha R. · Assigned · Medical']:tab==='Assignments'?['#0412 · Pending coordinator approval','#0410 · In progress','#0408 · Accepted']:tab==='Resources'?['Boats · 2 reported needed','Drinking water · 14 units estimated','First aid · 3 kits']:['Message processed · 14:32','Possible duplicate flagged · 14:31','Volunteer status updated · 14:29']).map(row=><div key={row}>↳ {row}<span className="demo-tag">DEMO</span></div>)}</div>}</div><aside className="command-aside"><div className="pane-label mono">INCIDENT #0412 <span className="demo-tag">DEMO</span></div><h3>{incidents[selected][1]}</h3><p>CRITICAL · FLOOD · 20 MERGED REPORTS</p><p>Suggested: Mira S. · 1.2 km<br />Equipment match: boat · first aid</p><div className="approval-card"><span className="mono">HUMAN REVIEW REQUIRED</span><div>{decision||'Dispatch proposal pending'}</div><div className="approval-actions"><button onClick={()=>setDecision('Approved in simulation')}>Approve</button><button onClick={()=>setDecision('Rejected in simulation')}>Reject</button></div></div><div className="approval-card volunteer-card"><span className="mono">VOLUNTEER ALERT · DEMO</span><div>{volunteer||'Task offer · 1.2 km'}</div><div className="approval-actions"><button onClick={()=>setVolunteer('Accepted in simulation')}>Accept</button><button onClick={()=>setVolunteer('Declined in simulation')}>Decline</button></div></div></aside></div></div><p className="command-caption mono">SCRIPTED DATA ONLY · ACTIONS DO NOT CONTACT VOLUNTEERS OR DISPATCH SERVICES</p></section>

      <section className="audience-section" id="organizations" data-nav-section="organizations"><div className="audience-heading"><span className="eyebrow mono">05 / WHO IT’S FOR</span><h2>One response system.<br /><em>Three perspectives.</em></h2></div><div className="audience-grid"><article className="audience-org"><span className="eyebrow mono">FOR ORGANIZATIONS / COORDINATORS</span><h3>See the picture.<br />Make the call.</h3><p>Review incoming incidents, examine suggested matches and coordinate through a human-led workflow.</p><a href={coordinatorPath} onClick={(e) => openRoute(e, coordinatorPath)}>{coordinatorCtaLabel} <ArrowRight /></a><div className="table-mock mono"><span>INCIDENT</span><span>URGENCY</span><span>REVIEW</span><b>#0412</b><b className="critical-text">CRITICAL</b><b>PENDING</b><b>#0410</b><b>HIGH</b><b>APPROVED</b></div></article><article className="audience-vol" id="volunteers" data-nav-section="volunteers"><span className="eyebrow mono">FOR VOLUNTEERS</span><h3>Your skills.<br />Where they’re needed.</h3><p>Eligible volunteers can receive an assignment offer with a task summary and distance.</p><div className="volunteer-alert"><span className="mono">TASK OFFER · DEMO</span><b>Flood response support</b><span>1.2 km · Boat + first aid requested</span><div><button onClick={()=>setVolunteer('Accepted in simulation')}>Accept</button><button onClick={()=>setVolunteer('Declined in simulation')}>Decline</button></div>{volunteer&&<small>{volunteer}</small>}</div><a href={volunteerPath} onClick={(e) => openRoute(e, volunteerPath)}>{hasVolunteerSession ? 'Open volunteer dashboard' : 'Volunteer login / register'} <ArrowRight /></a></article><article className="audience-need"><span className="eyebrow mono">FOR PEOPLE WHO NEED HELP</span><h3>Tell us what’s<br />happening.</h3><p>Send a message to the response portal. A coordinator reviews each request.</p><form onSubmit={(e)=>{e.preventDefault();setReply(true);}}><label className="sr-only" htmlFor="help-message">Describe what is happening</label><input id="help-message" value={message} onChange={(e)=>setMessage(e.target.value)} placeholder="Write a message…" required /><button type="submit">Send message <ArrowRight /></button></form>{reply&&<div className="mini-reply" role="status">Message received. Help request is being reviewed.</div>}<a href="/" onClick={(e) => openRoute(e, '/')}>Need emergency help? Open response portal <ArrowRight /></a></article></div></section>

      <section className="simulation-section"><div><span className="eyebrow mono">06 / JUDGE-READY DEMO</span><h2>A flood scenario.<br /><em>Fully simulated.</em></h2><p>A client-side walkthrough with fictional incidents, volunteers and messages. It never calls dispatch, notification or volunteer APIs.</p></div><div className="sim-board"><div className="sim-title mono"><span>DEMO ZONE / NORTH BANK</span><span>SIMULATION · {demoCount} MESSAGES</span></div><div className="sim-sequence"><span className={step>0?'done':''}>01 RAW MESSAGES</span><span className={step>1?'done':''}>02 EXTRACT</span><span className={step>2?'done':''}>03 MERGE</span><span className={step>3?'done':''}>04 REVIEW</span><span className={step>4?'done':''}>05 SUGGEST</span><span className={step>5?'done':''}>06 APPROVE</span></div><div className="sim-status"><b>{step===0?'47 messages received':step<3?'Extracting report fields':step===3?'4 verified incidents · review required':step<6?'Volunteer suggestion ready':decision||'Help is on the way.'}</b><span className="demo-tag">DEMO</span></div><div className="sim-controls"><button onClick={()=>{setSimRunning(true);if(step===0)setStep(1);}}>{step===0?'▶ Start simulation':'▶ Continue'}</button><button onClick={()=>setSimRunning(!simRunning)}>{simRunning?'Ⅱ Pause':'▶ Resume'}</button><button onClick={()=>{setStep(0);setDecision('');setVolunteer('');setSimRunning(false);}}>↺ Reset</button><button onClick={()=>{setSimRunning(false);setStep((v)=>Math.min(v+1,8));}}>Next step →</button><label>Speed <select aria-label="Simulation speed" value={`${simSpeed}x`} onChange={(e)=>setSimSpeed(Number.parseInt(e.target.value,10))}><option>1x</option><option>2x</option></select></label></div>{step>=5&&<div className="sim-approval"><span>Critical incident · coordinator approval</span><button onClick={()=>setDecision('Dispatch approved · awaiting volunteer acceptance')}>Approve dispatch</button><button onClick={()=>setDecision('Dispatch rejected in simulation')}>Reject</button></div>}{step>=6&&<div className="sim-approval"><span>Volunteer phone · task offer</span><button onClick={()=>{setVolunteer('Accepted · Help is on the way.');setStep(8);}}>Accept</button><button onClick={()=>setVolunteer('Declined in simulation')}>Decline</button></div>}</div></section>
    </main>
    <footer className="rd-footer"><div className="footer-top"><a className="rd-wordmark" href="#top"><span>／</span> RELIEF DESK</a><span className="mono">BUILT AT HACKATHON BY TEAM CODEAG</span><span className="mono">SIMULATED ENVIRONMENT · NO REAL DISPATCH</span></div><div className="footer-bottom"><span>AI-assisted incident coordination with a human coordinator approving every dispatch.</span><div><a href={coordinatorPath} onClick={(e) => openRoute(e, coordinatorPath)}>{coordinatorCtaLabel}</a><a href={volunteerPath} onClick={(e) => openRoute(e, volunteerPath)}>{volunteerCtaLabel}</a><a href="/" onClick={(e) => openRoute(e, '/')}>Emergency help →</a></div></div></footer>
  </div>;
}
