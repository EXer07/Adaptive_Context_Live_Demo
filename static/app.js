'use strict';
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pct=n=>(100*n).toFixed(0)+'%';
const num=n=>Number(n).toLocaleString('en-US');
const state={cases:[],case:null,plan:null,steps:[],at:0,answer:null,reference:null,playing:false,busy:false,version:0,filter:'ranked',status:null,completed:new Set(),runningStep:null,runVersion:0,playback:0};
const methodNames={verified:'Adaptive + Verification',adaptive:'Adaptive only',fixed60:'Fixed 60%',fixed80:'Fixed 80%',full:'Full context',manual:'Manual level'};
const stepNames={input:'Start with a question',ranking:'Find relevant text',controller:'Set a text budget',selection:'Select sentences',verify:'Check for missing details',expand:'Include more text',answer:'View the answer'};
async function api(path,body){
  const res=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  const obj=await res.json();if(!res.ok)throw new Error(obj.error||'Request failed');return obj;
}
function requestBody(){return{id:$('question').value,method:$('method').value,manual_level:Number($('manual').value),mode:$('mode').value};}
function error(message){$('error').textContent=message||'';$('error').hidden=!message;}
function stop(){state.playing=false;state.playback++;$('autoplay').textContent='Play automatically';$('step-counter').textContent=state.plan&&stepComplete()?'Step complete · continue when ready':'Press Start to begin this step';}
function stage(){return state.steps[state.at];}
function selection(){const s=stage();return s?.round!==undefined?state.plan.rounds[s.round].selection:(s?.kind==='answer'?state.plan.rounds.at(-1).selection:null);}
function buildSteps(p){
  const steps=[{kind:'input',group:0},{kind:'ranking',group:1},{kind:'controller',group:2}];
  p.rounds.forEach((round,i)=>{
    steps.push({kind:'selection',group:2,round:i});
    if(p.method==='verified'||p.method==='manual')steps.push({kind:'verify',group:3,round:i});
    if(i<p.rounds.length-1)steps.push({kind:'expand',group:3,round:i});
  });
  steps.push({kind:'answer',group:4});return steps;
}
function populateQuestions(){
  const search=$('search').value.trim().toLowerCase();
  const current=$('question').value;
  const choices=state.cases.filter(c=>(c.question+' '+c.tag).toLowerCase().includes(search));
  $('question').innerHTML=choices.map(c=>`<option value="${esc(c.id)}">${esc(c.tag.startsWith('★')?c.tag+' | ':'')}${esc(c.question)}</option>`).join('');
  if(choices.some(c=>c.id===current))$('question').value=current;
  $('question-count').textContent=`${choices.length} / ${state.cases.length} questions · ★ = suggested demo`;
  if(choices.length)loadPlan();else{stop();error('No questions found. Try another search.');for(const id of ['next','previous','autoplay','export'])$(id).disabled=true;}
}
async function loadPlan(){
  stop();error('');state.version++;const version=state.version;
  state.at=0;state.answer=null;state.reference=null;state.busy=false;state.completed.clear();state.runningStep=null;state.runVersion++;
  $('manual-wrap').hidden=$('method').value!=='manual';
  $('question-title').textContent='Preparing the text…';
  try{
    const obj=await api('/api/plan',requestBody());if(version!==state.version)return;
    state.plan=obj.plan;state.case=obj.case;state.steps=buildSteps(obj.plan);
    $('question-title').textContent=obj.case.question;$('case-tag').textContent=obj.case.tag;
    render();
  }catch(err){if(version===state.version)error(err.message);}
}
function modeNote(){
  const live=$('mode').value==='live';
  $('mode-note').textContent=live?'Live: Qwen creates a new answer at the final step. Each answer uses one API call and is billed to your account.':'Replay: Show an answer saved from the original experiment. No API call or internet connection needed.';
  $('api-status').textContent=state.status?(state.status.api_configured?'API configured · '+state.status.model:'No API key set · Recorded answers are available'):'Checking the connection…';
  $('run-mode').textContent=live?'Live Qwen · uses API':'Recorded answer · no API call';
}
function simpleHTML(s){
  const p=state.plan,o=p.observation,sel=selection(),r=p.rounds[s.round??0],v=r.verification;
  const sentence=i=>`<blockquote><p>${esc(state.case.units[i].text)}</p><cite>${esc(state.case.units[i].title)}</cite></blockquote>`;
  let result='',why='',example='';
  if(s.kind==='input'){
    result=`Start with ${o.passage_count} source passages and ${o.sentence_count} sentences`;
    why='Some of this text helps answer the question. Some does not. First, the system looks at what is available.';
    example=`<div class="evidence"><p class="example-label">A look at the original text</p>${sentence(0)}</div>`;
  }else if(s.kind==='ranking'){
    result='Put the most relevant sentences first';
    why='Compare each sentence with the question, then bring the closest matches to the top. A close match is a useful clue, not a confirmed answer.';
    example=`<div class="evidence"><p class="example-label">The two closest matches</p>${state.case.ranking.slice(0,2).map(sentence).join('')}</div>`;
  }else if(s.kind==='controller'){
    const adaptive=['verified','adaptive'].includes(p.method),rule=p.rules.find(x=>x.chosen);
    const reasons={1:'The source text is relatively short, so the system keeps a larger share.',2:'Relevant information is spread across several passages, so the system allows more space.',3:'Information spans several sources, or the question involves a comparison, so the system starts with a medium budget.',4:'The text is long and relevant information is concentrated, so the system starts with a smaller budget.'};
    result=`Start by keeping ${pct(p.initial_level)} of the text`;
    why=adaptive?reasons[rule.rule]:'Use the proportion specified in Demo settings.';
    example='<p class="plain-note">This is how much text to keep, not how confident the AI is.</p>';
  }else if(s.kind==='selection'){
    result=`Keep ${sel.sentence_count} of ${o.sentence_count} sentences`;
    why='Keep the highest-ranked sentences that fit, then put them back in source order. Whole sentences stay intact.';
    example=`<div class="selection-summary"><span>Original <strong>${num(o.full_tokens)}</strong></span><span aria-hidden="true">→</span><span>Selected <strong>${num(sel.tokens)}</strong></span></div><p class="hint">Measured in tokens: small units of text, not words.</p>${sel.selected.length?`<div class="evidence selection-evidence"><p class="example-label">One sentence we kept</p>${sentence(state.case.ranking.find(i=>sel.selected.includes(i)))}</div>`:'<p class="plain-note">No complete sentence fits this budget yet.</p>'}`;
  }else if(s.kind==='verify'){
    result=v.fallback?'All source text is now included':v.passed?'The selected text passes the checks':'Some important details may be missing';
    why=v.fallback?'There is no more text to add. The system will use the full source, but the answer may still be wrong.':'Before answering, check for key words, relevant sources, and numbers that may have been left out. The reference answer stays hidden.';
    example=missingHTML(v)+'<p class="plain-note">These checks can catch missing clues. Passing does not guarantee a correct answer.</p>'+(p.method==='manual'?'<p class="plain-note">Manual mode: this result will not change your chosen budget.</p>':'');
  }else if(s.kind==='expand'){
    result=`Increase the budget from ${pct(sel.level)} to ${pct(p.rounds[s.round+1].selection.level)}`;
    why='A check found something missing. Add the next sentences in the ranking, then check the larger selection again.';
    example=missingHTML(v)+'<p class="plain-note">This happens before Qwen answers. The system is reviewing its text selection.</p>';
  }else{
    result=state.busy?'Qwen is preparing an answer…':state.answer?(state.answer.response_status==='provider_blocked'?'The provider blocked this request':state.answer.available?'Here is the answer':'An answer is unavailable for this selection'):$('mode').value==='live'?'Ready for Qwen to answer':'Ready to reveal the recorded answer';
    why=state.answer?(!state.answer.available?'Try another text selection or use a live answer. See the details below.':$('mode').value==='live'?'Qwen was called using the question and final selected text. Check the result below.':'This result was saved from the original experiment using this exact text selection.'):$('mode').value==='live'?'Send the question and selected text to Qwen. One API call, billed to your account.':'Reveal an answer from the original experiment using this exact selection. No new API call.';
    example=`<p class="plain-note">Final input: ${num(p.rounds.at(-1).selection.tokens)} of ${num(o.full_tokens)} tokens · ${(p.savings*100).toFixed(1)}% less text to read</p>`;
  }
  return `<section class="step-explanation"><h4>${esc(result)}</h4><p class="step-why">${esc(why)}</p>${example}</section>`;
}
function missingHTML(v){
  return [['Missing question words or numbers',v.missing_anchors],['Passages missing their strongest sentence',v.missing_passages],['Missing key numbers',v.missing_numbers]].filter(([,items])=>items.length).map(([label,items])=>`<p class="missing-note"><strong>${label}:</strong> ${items.map(esc).join(', ')}</p>`).join('')+(v.empty?'<p class="missing-note">No sentences were selected. A larger text budget is needed.</p>':'');
}
const startNames={input:'Start reading',ranking:'Start ranking',controller:'Start budget selection',selection:'Start sentence selection',verify:'Start checks',expand:'Start expansion',answer:'Start answer'};
const stepIntros={
  input:['Bring the question and source text together.','See the passages available before anything is removed.'],
  ranking:['Find the closest matches.','Compare sentences with the question and put the most relevant ones first.'],
  controller:['Decide how much to keep.','Use the selection method to choose a starting text budget.'],
  selection:['Pick the sentences that fit.','Keep whole sentences in relevance order, within the chosen budget.'],
  verify:['Look for missing clues.','Check the selection before asking the AI to answer.'],
  expand:['Make room for more information.','Keep the previous selection and add sentences from the next budget level.'],
  answer:['Let the selected text become an answer.','Start to reveal a recorded answer or make one live request to Qwen.']
};
function stepComplete(){return Boolean(stage())&&(stage().kind==='answer'?Boolean(state.answer):state.completed.has(state.at));}
function visualizationHTML(s,phase){
  const p=state.plan,o=p.observation,done=phase==='complete',r=p.rounds[s.round??0],sel=r.selection;
  const documentNode=(title,detail)=>`<div class="flow-document"><span class="document-glyph" aria-hidden="true"><i></i><i></i><i></i></span><strong>${esc(title)}</strong><span>${esc(detail)}</span></div>`;
  const arrow='<span class="flow-arrow" aria-hidden="true">→</span>';
  const flow=(left,right)=>`<div class="visual-flow">${left}${arrow}${right}</div>`;
  let content='',caption='';
  if(s.kind==='input'){
    content=`<div class="question-chip"><span>QUESTION</span><p>${esc(state.case.question)}</p></div><div class="flow-down" aria-hidden="true">↓</div><div class="passage-deck">${state.case.titles.map((title,i)=>`<div class="passage-sheet viz-item" title="${esc(title)}"><span class="sheet-number">${String(i+1).padStart(2,'0')}</span><span class="sheet-lines" aria-hidden="true"><i></i><i></i><i></i></span><span>${esc(title)}</span></div>`).join('')}</div><div class="visual-outcome">${done?`${o.passage_count} passages · ${o.sentence_count} sentences ready`:'Question + original source passages'}</div>`;
    caption='Each document is one source passage from this question.';
  }else if(s.kind==='ranking'){
    const top=state.case.ranking.slice(0,4),max=Math.max(...top.map(i=>Math.max(0,state.case.units[i].score)),.001);
    content=`<div class="viz-caption">Question-to-sentence match</div><div class="rank-list">${top.map((index,i)=>{const u=state.case.units[index];return `<div class="rank-item viz-item"><span class="rank-number">${done?i+1:'·'}</span><div><strong>${done?esc(u.title):`Sentence ${index+1}`}</strong><div class="rank-track"><i class="rank-fill" data-ratio="${done?Math.max(0,u.score)/max:0}"></i></div></div><span class="rank-score">${done?u.score.toFixed(3):'—'}</span></div>`;}).join('')}</div><div class="visual-outcome">${done?'Closest matches move to the top':'Ready to compare sentence meanings'}</div>`;
    caption='Bars are relative to the top match. Similarity scores are not probabilities.';
  }else if(s.kind==='controller'){
    content=`<div class="signal-inputs"><span>Text length <strong>${num(o.full_tokens)} tokens</strong></span><span>Top matches span <strong>${o.spread} passages</strong></span></div><div class="flow-down" aria-hidden="true">↓</div><div class="budget-columns">${[.4,.6,.8,1].map(level=>`<div class="budget-column ${done&&level===p.initial_level?'picked':''}"><div class="budget-track"><i data-ratio="${level}"></i></div><strong>${pct(level)}</strong><span>${done&&level===p.initial_level?'Selected':'Text budget'}</span></div>`).join('')}</div><div class="visual-outcome">${done?`${pct(p.initial_level)} is the starting budget`:'Four possible text budgets'}</div>`;
    caption=['verified','adaptive'].includes(p.method)?'The controller uses the first matching rule.':'This method uses the budget chosen in Demo settings.';
  }else if(s.kind==='selection'){
    const kept=new Set(sel.selected);
    content=`<div class="map-heading"><strong>One tile = one sentence</strong><span>${o.sentence_count} in total</span></div><div class="sentence-map">${state.case.units.map((u,i)=>`<span aria-hidden="true" title="${esc(u.title)} · ${done?(kept.has(i)?'Kept':'Left out'):'Not selected yet'}" class="sentence-tile viz-item ${done?(kept.has(i)?'kept':'left-out'):''}">${i+1}</span>`).join('')}</div><div class="map-legend"><span><i class="kept-key"></i>${done?`${sel.sentence_count} kept`:'Keep'}</span><span><i class="dropped-key"></i>${done?`${o.sentence_count-sel.sentence_count} left out`:'Leave out'}</span></div><div class="visual-outcome">${done?`${num(o.full_tokens)} → ${num(sel.tokens)} tokens`:'Sentences will be selected within the budget'}</div>`;
    caption='Kept sentences return to their original source order before answering.';
  }else if(s.kind==='verify'){
    const labels={anchors:'Question words',mass:'Relevant sentences',passages:'Relevant sources',numbers:'Numbers & dates'};
    content=`<div class="viz-caption">Selected text · ${num(sel.tokens)} tokens</div><div class="visual-checks">${r.verification.checks.map(c=>`<div class="visual-check viz-item ${done?(c.passed?'checked':'flagged'):''}"><span class="visual-check-icon">${done?(c.value==='N/A'?'−':c.passed?'✓':'!'):'·'}</span><strong>${labels[c.key]}</strong><span>${done?(c.value==='N/A'?'Not needed':c.passed?'Pass':'Missing'):'Waiting'}</span></div>`).join('')}</div><div class="visual-outcome ${done&&!r.verification.passed?'needs-review':''}">${done?(r.verification.fallback?'All text included · stop expanding':r.verification.passed?'Ready to answer':'Missing clues · add more text'):'Four checks before answering'}</div>`;
    caption='Checks use the question and source text, never the reference answer.';
  }else if(s.kind==='expand'){
    const next=p.rounds[s.round+1].selection,added=next.sentence_count-sel.sentence_count;
    content=flow(documentNode(pct(sel.level),`${sel.sentence_count} sentences`),documentNode(done?pct(next.level):'More text',done?`${next.sentence_count} sentences`:'Next budget level'))+`<div class="added-sentences">${Array.from({length:added},(_,i)=>`<span class="added-tile viz-item" aria-hidden="true">+</span>`).join('')}</div><div class="visual-outcome">${done?`Add ${added} sentences · keep all previous ones`:'Expand the selection, then check again'}</div>`;
    caption='A larger budget adds text. It does not replace the earlier selection.';
  }else{
    const final=p.rounds.at(-1).selection,live=$('mode').value==='live',a=state.answer;
    content=flow(documentNode('Selected text',`${num(final.tokens)} tokens`),`<div class="model-node"><span class="model-symbol" aria-hidden="true">Q</span><strong>${live?'Qwen':'Recorded answer'}</strong><span>${live?(state.busy?'Waiting for response':'One live request'):'No API call'}</span></div>`)+`<div class="answer-output"><span>${done?'OUTPUT':'ANSWER'}</span><strong>${done?esc(a.available?(a.prediction||(a.response_status==='provider_blocked'?'Provider blocked':'Empty answer')):'Unavailable'):state.busy?'Waiting for Qwen…':'Ready when you are'}</strong></div>`;
    caption=live?'Start sends the question and final text to Qwen. API charges apply.':'Start reveals a saved result for this exact text selection.';
  }
  return `<figure class="visualization is-${phase}" aria-label="${esc(stepNames[s.kind])} visualization"><div class="visual-canvas">${content}</div><figcaption>${caption}</figcaption></figure>`;
}
function workspaceHTML(s){
  const done=stepComplete(),running=s.kind==='answer'?state.busy:state.runningStep===state.at,phase=running?'running':done?'complete':'ready';
  const [title,description]=stepIntros[s.kind];
  const label=s.kind==='answer'?($('mode').value==='live'?'Start Qwen answer':'Start recorded answer'):startNames[s.kind];
  return `<div class="stage-workspace"><section class="visual-workspace"><div class="visual-toolbar"><span>Visual walkthrough</span><span class="playback-state ${phase}"><i aria-hidden="true"></i>${running?(s.kind==='answer'?'Request in progress':'Playing the walkthrough'):done?'Complete':'Ready to start'}</span></div><div class="visual-controls"><button id="start-step" class="${done&&s.kind!=='answer'?'quiet':'primary'}" ${running?'disabled':''}>${running?'In progress…':done&&s.kind!=='answer'?'↻ Replay visualization':done&&s.kind==='answer'?'Try answer again':`▶ ${label}`}</button><p>${s.kind==='answer'?'':done?'Replay the picture or continue to the next step.':'Press Start to see this step, then continue.'}</p></div>${visualizationHTML(s,phase)}${s.kind!=='answer'?'<p class="visual-disclosure">Visual playback of this question’s computed trace. No answer API call.</p>':''}</section><div class="step-story">${done||s.kind==='answer'?simpleHTML(s)+(s.kind==='answer'?answerHTML():''):`<section class="step-explanation step-intro"><span class="intro-step">${running?'Watch the visualization':'Your turn'}</span><h4>${esc(title)}</h4><p class="step-why">${esc(description)}</p><div class="waiting-result"><span aria-hidden="true">${running?'◌':'↳'}</span><p>${running?'The result will appear here after the visual walkthrough.':'Start this step to reveal its result.'}</p></div></section>`}</div></div>`;
}
async function startStep(){
  if(!state.plan||state.busy||state.runningStep!==null)return;
  if(stage().kind==='answer')return generate();
  const at=state.at,version=state.version,run=++state.runVersion;
  state.completed.delete(at);state.runningStep=at;render();
  const reduced=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  await new Promise(resolve=>setTimeout(resolve,reduced?0:1200));
  if(version!==state.version||run!==state.runVersion||at!==state.at)return;
  state.completed.add(at);state.runningStep=null;render();
  if(!state.playing)$('next').focus({preventScroll:true});
}
function goToStep(at){state.runVersion++;state.runningStep=null;state.at=at;render();}
function metric(label,value,sub){return`<div class="metric"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${sub}</div></div>`;}
function render(){
  if(!state.plan)return;
  const p=state.plan,s=stage(),sel=selection(),o=p.observation;
  const token=sel?num(sel.tokens):'—';
  $('metrics').innerHTML=metric('Original context',num(o.full_tokens),'Qwen tokenizer · context only')+metric('Retention target',sel?pct(sel.level):s.kind==='controller'?pct(p.initial_level):'—',sel?`${sel.sentence_count} / ${o.sentence_count} complete sentences`:'40% · 60% · 80% · fallback 100%')+metric('Selected context',token,sel?`actual retention ${(100*sel.tokens/o.full_tokens).toFixed(1)}%`:'whole-sentence prefix selection')+metric('Context saved',sel?((1-sel.tokens/o.full_tokens)*100).toFixed(1)+'%':'—','not a provider billing estimate');
  const groups=['Read','Rank','Select','Check','Answer'];
  $('progress').innerHTML=groups.map((name,i)=>{
    const available=state.steps.some(step=>step.group===i);
    const complete=available&&state.steps.every((step,at)=>step.group!==i||(step.kind==='answer'?Boolean(state.answer):state.completed.has(at)));
    return `<button data-group="${i}" ${i===s.group?'aria-current="step"':''} class="${i===s.group?'current':complete?'complete':''}" ${state.busy||!available?'disabled':''} aria-label="${name}${available?'':' (skipped by this method)'}"><span class="step-number" aria-hidden="true">${complete?'✓':i===s.group?'•':''}</span><b>${name}</b></button>`;
  }).join('');
  document.querySelectorAll('[data-group]').forEach(button=>button.onclick=()=>{stop();const at=state.steps.findIndex(step=>step.group===Number(button.dataset.group));if(at>=0)goToStep(at);});
  $('step-counter').textContent=state.playing?'Playing automatically':stepComplete()?'Step complete · continue when ready':'Press Start to begin this step';
  $('previous').disabled=state.at===0||state.busy;
  $('next').disabled=state.at===state.steps.length-1||state.busy||!stepComplete();
  $('next').textContent=stepComplete()&&s.kind==='verify'&&p.rounds[s.round+1]?'Add more text →':'Next →';
  $('next').hidden=s.kind==='answer';
  $('autoplay').disabled=state.busy||state.runningStep!==null;
  $('export').disabled=state.busy;
  for(const id of ['question','method','manual','mode','search','reset'])$(id).disabled=state.busy;
  $('stage-badge').className='stage-badge';
  let html='';
  if(s.kind==='input')html=inputHTML();
  if(s.kind==='ranking')html=rankingHTML();
  if(s.kind==='controller')html=controllerHTML();
  if(s.kind==='selection')html=selectionHTML(sel,s.round);
  if(s.kind==='verify'){
    const v=p.rounds[s.round].verification;
    $('stage-badge').textContent=v.fallback?'FULL FALLBACK':v.passed?'PASS':'RECONSIDER';
    if(!v.passed)$('stage-badge').classList.add('warn');
    html=verificationHTML(s.round);
  }
  if(s.kind==='expand'){
    const next=p.rounds[s.round+1].selection.level;
    $('stage-badge').classList.add('warn');
    html=`<div class="panel"><h4>Coverage failed at ${pct(sel.level)}</h4>${levelsHTML(s.round)}<div class="callout warn"><strong>${esc(p.rounds[s.round].verification.decision)}</strong><p>Increase the budget from ${pct(sel.level)} to ${pct(next)}, then check again.</p></div><p>This is <strong>reconsideration</strong>: review the initial selection and increase the text budget when important signals are missing.</p><p class="hint">Selections are nested: 40% ⊆ 60% ⊆ 80% ⊆ 100%. Expansion does not use the model answer.</p></div>`;
  }
  $('stage-eyebrow').textContent=`Step ${state.at+1} of ${state.steps.length}`;
  $('stage-title').textContent=stepNames[s.kind]+(s.round!==undefined?` · Round ${s.round+1}`:'');
  $('stage-description').textContent='';
  $('stage-badge').textContent=s.kind==='answer'?($('mode').value==='live'?'New answer via API':'Recorded answer'):s.kind==='verify'?(p.rounds[s.round].verification.fallback?'All text included':p.rounds[s.round].verification.passed?'Checks passed':'Review needed'):'No answer request yet';
  if(!stepComplete()&&s.kind!=='answer'){
    $('stage-badge').textContent=state.runningStep===state.at?'Visual playback':'Ready to start';
    $('stage-badge').className='stage-badge';
  }
  $('simple-content').innerHTML=workspaceHTML(s);
  $('stage-content').innerHTML=s.kind==='answer'?contextInspector(sel):html;
  bindContent();
}
function sourceHTML(indices,selected=null,missing=[]){
  const set=selected?new Set(selected):null;
  return indices.map(i=>{
    const u=state.case.units[i],kept=set?.has(i);
    const containsMissing=missing.some(a=>new RegExp('\\b'+a.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\b','i').test(u.text));
    const c=containsMissing&&!kept?'anchor-missing':set?(kept?'retained':'dropped'):'';
    return`<div class="sentence ${c}"><div class="meta"><span>#${state.case.ranking.indexOf(i)+1}</span><strong>${esc(u.title)} [${u.sentence_id}]</strong><span>cos ${u.score.toFixed(3)}</span>${set?`<span class="pill ${kept?'pass':'fail'}">${kept?'KEEP':'DROP'}</span>`:''}</div><p>${esc(u.text)}</p>${containsMissing&&!kept?'<span class="pill fail">Contains missing question anchor</span>':''}</div>`;
  }).join('');
}
function inputHTML(){
  const o=state.plan.observation;
  return`<div class="two-col"><div class="panel"><h4>Input prompt</h4><div class="question-box">${esc(state.case.question)}</div><div class="callout"><strong>HotpotQA distractor validation</strong><p>${o.passage_count} passages · ${o.sentence_count} sentences · ${num(o.full_tokens)} context tokens</p></div><p class="hint">Source titles and sentence IDs are preserved so each selection can be traced back.</p><details><summary>View the prompt template sent to Qwen</summary><pre>Answer the question using the context. Give only the short answer.\nContext:\n{selected_context}\nQuestion: ${esc(state.case.question)}\nAnswer:</pre></details></div><div class="panel"><h4>Original source · preview</h4><div class="source-list">${sourceHTML(state.case.units.map((_,i)=>i))}</div></div></div>`;
}
function rankingHTML(){
  const o=state.plan.observation;
  return`<div class="panel"><div class="toolbar"><h4>Question-to-sentence similarity · Top 12</h4><span class="pill">384 dimensions</span></div><p class="mono">scoreᵢ = E(question)ᵀ E(titleᵢ + sentenceᵢ)</p><div class="callout"><strong>Top 6 sentences span ${o.spread} passages → D = ${o.spread}</strong><p>Comparison cue: ${o.comparison_cue?'Pattern found':'Not found'} · D helps the controller choose a text budget</p></div><div class="source-list">${sourceHTML(state.case.ranking.slice(0,12))}</div></div>`;
}
function controllerHTML(){
  const p=state.plan,adaptive=['verified','adaptive'].includes(p.method);
  return`<div class="panel"><div class="table-wrap"><table class="rules"><thead><tr><th>Priority</th><th>Condition · first match wins</th><th>Keep</th><th>Decision</th></tr></thead><tbody>${p.rules.map(r=>`<tr class="${r.chosen&&adaptive?'chosen':''}"><td>${r.rule}</td><td>${esc(r.condition)}</td><td><strong>${pct(r.level)}</strong></td><td><span class="pill ${r.chosen&&adaptive?'pass':''}">${!adaptive?'BYPASSED':r.chosen?'SELECTED':r.evaluated?'NO MATCH':'NOT REACHED'}</span></td></tr>`).join('')}</tbody></table></div><div class="callout"><strong>${methodNames[p.method]} → initial retention ${pct(p.initial_level)}</strong><p>${adaptive?'Use the first matching rule, then select sentences within its budget.':'This method uses a preset budget. The rules are shown for comparison and do not determine the level.'}</p></div><p class="hint">1,202 tokens is the integer 25th percentile of 40 calibration contexts, separate from the 200 evaluation questions. D and other thresholds are heuristic constants.</p></div>`;
}
function levelsHTML(round){return`<div class="flow-levels">${[.4,.6,.8,1].map((level,i)=>`${i?'<span class="muted">→</span>':''}<span class="level ${level===state.plan.rounds[round].selection.level?'active':state.plan.rounds.slice(0,round).some(r=>r.selection.level===level)?'past':''}">${pct(level)}</span>`).join('')}</div>`;}
function selectionHTML(sel,round){
  const p=state.plan,stop=sel.stopped_before,unit=stop===null?null:state.case.units[stop];
  return`<div class="panel"><h4>Budget = floor(${num(p.observation.full_tokens)} × ${pct(sel.level)}) = ${num(sel.budget)} tokens</h4>${levelsHTML(round)}<div class="callout"><strong>Selected ${sel.sentence_count} sentences totaling ${num(sel.tokens)} tokens</strong><p>${unit?`Stopped before rank #${state.case.ranking.indexOf(stop)+1}: ${esc(unit.title)} [${unit.sentence_id}] because the next prefix exceeds the budget`:'All source text is included.'}</p></div><p class="hint">Actual retention may be below the target because only complete sentences are kept. The system does not skip ahead to fit shorter, lower-ranked sentences. Token counts include passage titles and sentence IDs.</p></div>${contextInspector(sel)}`;
}
function contextInspector(sel,missing=[]){
  const filter=state.filter;
  const indices=filter==='selected'?sel.selected:filter==='dropped'?state.case.units.map((_,i)=>i).filter(i=>!sel.selected.includes(i)):filter==='source'?state.case.units.map((_,i)=>i):state.case.ranking.slice(0,12);
  return`<div class="panel"><div class="toolbar"><h4>Sentence inspector</h4><select id="sentence-filter" aria-label="Sentence view"><option value="ranked" ${filter==='ranked'?'selected':''}>Top 12 by similarity</option><option value="source" ${filter==='source'?'selected':''}>All · source order</option><option value="selected" ${filter==='selected'?'selected':''}>Retained only</option><option value="dropped" ${filter==='dropped'?'selected':''}>Dropped only</option></select></div><div class="source-list">${sourceHTML(indices,sel.selected,missing)||'<p class="hint">No sentences in this group.</p>'}</div><details><summary>Exact serialized context · ${num(sel.tokens)} tokens</summary><pre>${esc(sel.context)}</pre></details></div>`;
}
function verificationHTML(round){
  const r=state.plan.rounds[round],v=r.verification;
  return`<div class="two-col"><div class="panel"><h4>Verification at ${pct(r.selection.level)} retention</h4>${v.checks.map(c=>`<div class="check-row"><div class="check-head"><strong>${esc(c.name)}</strong><span>${esc(c.value)}</span><span class="pill ${c.passed?'pass':'fail'}">${c.passed?'PASS':'FAIL'}</span></div><p>${esc(c.detail)}</p></div>`).join('')}<div class="mass-track"><div id="mass-bar" class="mass-fill"></div></div><div class="callout ${!v.passed?'warn':''}"><strong>${esc(v.decision)}</strong><p>${v.fallback?'100% is the stopping condition, not a guarantee of a correct answer.':state.plan.method==='manual'?'Manual mode: diagnostics only; no automatic expansion.':v.passed?'Use this text as the final input.':'Move to the next level, select again, and recheck.'}</p></div>${v.empty?'<p class="hint">Empty selection: no complete sentence fits this budget.</p>':''}<p class="hint">Anchors: ${esc(state.plan.observation.anchors.join(', ')||'(none)')} · Uses regex word and number matching, rather than NER or an LLM judge.</p></div><div>${contextInspector(r.selection,v.missing_anchors)}</div></div>`;
}
function answerHTML(){
  const p=state.plan,a=state.answer;
  let content='';
  if(state.busy)content='<div class="answer-placeholder waiting">Waiting for Qwen…<br><span class="small">One request using only the final selected text.</span></div>';
  else if(!a)content='';
  else if(!a.available)content=`<div class="callout warn">${esc(a.message)}</div>`;
  else content=`<div class="eyebrow">${esc(a.source)}</div><details class="evaluation-details"><summary>View scores and answer details</summary><div class="answer-metrics"><div><strong>${pct(a.evaluation.em)}</strong><span>Exact match</span></div><div><strong>${(a.evaluation.f1*100).toFixed(2)}</strong><span>Answer F1 (%)</span></div><div><strong>${(a.evaluation.evidence_recall*100).toFixed(1)}%</strong><span>Gold evidence retained</span></div></div><p class="hint">${esc(a.response_status)} · ${a.seconds.toFixed(2)} s ${$('mode').value==='replay'?'recorded API time':'API round trip'}${a.recorded_method?' · recorded context from '+esc(methodNames[a.recorded_method]):''}</p>${a.usage?`<p class="hint">Provider usage: ${num(a.usage.prompt_tokens)} input / ${num(a.usage.completion_tokens)} output tokens</p>`:'<p class="hint">Provider usage was not returned; it remains unavailable.</p>'}<div class="callout"><strong>Evaluation only</strong><p>EM, F1, and evidence recall are calculated after answering. Reference labels are not used to select a budget or check coverage.</p></div></details>`;
  const evalBox=state.reference?`<div class="callout"><strong>Reference: ${esc(state.reference.answer)}</strong><p>Gold supporting facts: ${state.reference.supporting_facts.map(x=>esc(x[0])+' ['+x[1]+']').join(' · ')}</p></div>`:`<button id="reference" class="quiet">Reveal the reference answer</button>`;
  return`<div class="answer-panel"><h4>Answer · ${esc($('method').selectedOptions[0].textContent)}</h4>${content}<hr>${evalBox}<details><summary>Compare recorded answers from each method</summary><div id="compare-records"><button id="compare" class="quiet">Load saved comparisons</button></div><p class="hint">Each method used a separate request in the original experiment. The model is not called in each verification round.</p></details></div>`;
}
function bindContent(){
  if($('start-step'))$('start-step').onclick=()=>{stop();startStep();};
  document.querySelectorAll('[data-ratio]').forEach(el=>el.style.setProperty('--ratio',Number(el.dataset.ratio)));
  if($('sentence-filter'))$('sentence-filter').onchange=event=>{state.filter=event.target.value;render();};
  if($('mass-bar'))$('mass-bar').style.width=Math.max(0,Math.min(100,state.plan.rounds[stage().round].verification.mass*100))+'%';
  if($('reference'))$('reference').onclick=async()=>{try{state.reference=await api('/api/reference',{id:state.case.id});render();}catch(err){error(err.message);}};
  if($('compare'))$('compare').onclick=compare;
}
async function compare(){
  const id=state.case.id,version=state.version;
  $('compare').disabled=true;$('compare').textContent='Loading…';
  try{
    const rows=[];
    for(const method of ['full','fixed60','adaptive','verified','fixed80']){
      const a=await api('/api/answer',{id,method,mode:'replay'});if(version!==state.version)return;
      rows.push(`<tr><td>${esc(methodNames[method])}</td><td>${esc(a.prediction||(a.response_status==='provider_blocked'?'[provider blocked]':'[empty]'))}</td><td>${(a.evaluation.f1*100).toFixed(2)}</td></tr>`);
    }
    $('compare-records').innerHTML=`<div class="table-wrap"><table><thead><tr><th>Recorded policy</th><th>Answer</th><th>F1</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }catch(err){error(err.message);}
}
async function generate(){
  if(state.busy||!state.plan)return;
  state.busy=true;error('');render();const version=state.version,body=requestBody();
  try{const a=await api('/api/answer',body);if(version!==state.version)return;state.answer=a;}
  catch(err){if(version===state.version)error(err.message);}
  finally{if(version===state.version){state.busy=false;render();}}
}
function next(){if(state.busy||!stepComplete())return;if(state.at<state.steps.length-1)goToStep(state.at+1);}
async function autoplay(){
  if(state.playing){stop();return;}
  state.playing=true;$('autoplay').textContent='Ⅱ Pause here';
  const version=state.version,playback=++state.playback;
  while(state.playing&&version===state.version&&playback===state.playback){
    if(!stepComplete())await startStep();
    if(!state.playing||version!==state.version||playback!==state.playback)return;
    if(stage().kind==='answer'||!stepComplete()){stop();render();return;}
    await new Promise(resolve=>setTimeout(resolve,4000));
    if(!state.playing||version!==state.version||playback!==state.playback)return;
    next();
  }
}
async function results(){
  stop();$('demo-view').hidden=true;$('results-view').hidden=false;$('tab-demo').classList.remove('active');$('tab-results').classList.add('active');
  try{
    const d=await api('/api/summary'),rows=d.rows;
    const f=x=>Number(x).toFixed(2);
    $('results-view').innerHTML=`<div class="eyebrow">RECORDED BENCHMARK · SAME 200 QUESTIONS</div><h2>Experiment results</h2><p class="muted">Qwen qwen3.8-27b · HotpotQA distractor validation · temperature 0 · thinking off</p><div class="panel"><div class="table-wrap"><table class="comparison"><thead><tr><th>Policy</th><th>EM (%)</th><th>Answer F1 (%)</th><th>Evidence recall (%)</th><th>Context saved (%)</th><th>Blocked</th></tr></thead><tbody>${rows.map(r=>`<tr class="${r.method==='verified'?'result-highlight':''}"><td>${esc(methodNames[r.method])}</td><td>${f(r.answer_em_pct)}</td><td>${f(r.answer_f1_pct)}</td><td>${f(r.supporting_fact_recall_pct)}</td><td>${f(r.context_saved_pct)}</td><td>${r.provider_blocked}</td></tr>`).join('')}</tbody></table></div></div><div class="two-col"><div class="panel"><h4>Answer F1 (%)</h4>${rows.map(r=>`<div class="bar-row"><span>${esc(methodNames[r.method])}</span><div class="bar"><i id="f1-${r.method}" class="${r.method}"></i></div><strong>${f(r.answer_f1_pct)}</strong></div>`).join('')}</div><div class="panel"><h4>Context tokens saved (%)</h4>${rows.map(r=>`<div class="bar-row"><span>${esc(methodNames[r.method])}</span><div class="bar"><i id="saved-${r.method}" class="${r.method}"></i></div><strong>${f(r.context_saved_pct)}</strong></div>`).join('')}</div></div><div class="panel"><h4>What the evidence supports</h4><div class="callout"><strong>Verified saves 31.74% of context tokens, with lower F1 than Full.</strong><p>Text was expanded for 5 questions, retaining more evidence in 4 and recovering the exact answer in 2. F1 is 0.55 points above Adaptive, but the confidence interval still includes zero.</p></div>${d.notes.map(x=>`<p class="hint">• ${esc(x)}</p>`).join('')}<p class="hint">Rule calibration uses 40 disjoint inputs. These are recorded aggregate results, not a new benchmark from the current demo.</p></div>`;
    for(const r of rows){$('f1-'+r.method).style.width=r.answer_f1_pct+'%';$('saved-'+r.method).style.width=r.context_saved_pct+'%';}
  }catch(err){error(err.message);}
}
function exportRun(){
  const payload={question_id:state.case.id,execution_mode:$('mode').value,feature_mode:state.plan.feature_mode,plan:state.plan,answer:state.answer,reference:state.reference};
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=`context-demo-${state.case.id}.json`;a.click();URL.revokeObjectURL(url);
}
$('question').onchange=loadPlan;$('method').onchange=loadPlan;$('manual').onchange=loadPlan;
$('mode').onchange=()=>{modeNote();loadPlan();};
let searchTimer;$('search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(populateQuestions,200);};
$('next').onclick=()=>{stop();next();};$('previous').onclick=()=>{stop();if(state.at>0)goToStep(state.at-1);};
$('autoplay').onclick=autoplay;$('reset').onclick=loadPlan;$('export').onclick=exportRun;
$('presenter').onclick=()=>{document.body.classList.toggle('presenter');$('presenter').textContent=document.body.classList.contains('presenter')?'Exit presentation view':'Presentation view';};
$('tab-results').onclick=results;$('tab-demo').onclick=()=>{$('demo-view').hidden=false;$('results-view').hidden=true;$('tab-demo').classList.add('active');$('tab-results').classList.remove('active');};
document.addEventListener('keydown',event=>{if(['INPUT','SELECT','TEXTAREA','BUTTON'].includes(document.activeElement.tagName)||state.busy||$('demo-view').hidden)return;if(event.key==='n'||event.key==='ArrowRight'){event.preventDefault();stop();next();}if(event.key==='p'||event.key==='ArrowLeft'){event.preventDefault();stop();if(state.at>0)goToStep(state.at-1);}});
(async()=>{try{const [data,status]=await Promise.all([api('/api/cases'),api('/api/status')]);state.cases=data.cases;state.status=status;modeNote();populateQuestions();}catch(err){error('Open this page through the Python server as described in the README: '+err.message);}})();
