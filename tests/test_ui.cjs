// Run: node tests/test_ui.cjs (Python 3 required; no server or live API calls).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const fixtures = JSON.parse(execFileSync('python3', ['-c', `
import json, server
from engine import plan
fixtures=[]
for case in list(server.CASES.values())[:4]:
    for method in ['verified','adaptive','fixed60','fixed80','full','manual']:
        p=plan(case,method,.4)
        fixtures.append(dict(case=case,plan=p,answer=server.answer_for(case,p,'replay')))
print(json.dumps(fixtures))
`], {cwd:root, maxBuffer:10*1024*1024}));
const elements = new Map();
function element(id) {
  if (!elements.has(id)) elements.set(id, {
    value:({method:'verified',mode:'replay',manual:'0.4'})[id] || '',
    innerHTML:'',textContent:'',hidden:false,disabled:false,style:{},
    selectedOptions:[{textContent:'Automatic selection + checks'}],
    focus(){},classList:{add(){},remove(){},toggle(){},contains(){return false;}}
  });
  return elements.get(id);
}
const document = {
  getElementById(id) {
    if (id === 'mass-bar' && !element('stage-content').innerHTML.includes('id="mass-bar"')) return null;
    return element(id);
  },
  querySelectorAll:()=>[],addEventListener(){},body:element('body')
};
const requests=[];
const context = vm.createContext({document,setTimeout:fn=>setTimeout(fn,0),clearTimeout,console,
  fetch:async (url,options)=>{
    requests.push({url,body:JSON.parse(options.body)});
    return {ok:true,json:async()=>context.fixture.answer};
  }
});
const source = fs.readFileSync(path.join(root,'static/app.js'),'utf8');
// Exercise the actual render functions with deterministic data, without page boot.
vm.runInContext(source.slice(0,source.lastIndexOf('(async()=>')),context);
async function run(){
  let count=0;
  for (const fixture of fixtures) {
    context.fixture=fixture;
    element('method').value=fixture.plan.method;
    vm.runInContext('state.case=fixture.case;state.plan=fixture.plan;state.steps=buildSteps(fixture.plan);state.answer=null;state.completed.clear();state.runningStep=null;',context);
    const length=vm.runInContext('state.steps.length',context);
    for (let i=0;i<length;i++) {
      vm.runInContext(`goToStep(${i})`,context);
      let html=element('simple-content').innerHTML;
      assert.match(html,/step-explanation/);
      assert.match(html,/visualization is-ready/);
      assert.match(html,/id="start-step"/);
      assert.doesNotMatch(html,/undefined|NaN/);
      assert.match(element('progress').innerHTML,/aria-current="step"/);
      assert.equal((element('progress').innerHTML.match(/<button /g)||[]).length,5);
      assert.equal(element('next').hidden,i===length-1);
      const before=requests.length;
      if (i<length-1) {
        assert.equal(element('stage-badge').textContent,'Ready to start','Checks do not reveal their result before Start');
        assert.equal(element('next').disabled,true,'Next waits for Start');
        vm.runInContext('next()',context);
        assert.equal(vm.runInContext('state.at',context),i,'Keyboard navigation cannot skip Start');
      } else assert.match(html,/Start recorded answer/);
      await vm.runInContext('startStep()',context);
      html=element('simple-content').innerHTML;
      assert.match(html,/visualization is-complete/);
      assert.doesNotMatch(html,/undefined|NaN/);
      if (i<length-1) {
        assert.equal(requests.length,before,'Visual steps make no answer API call');
        assert.equal(element('next').disabled,false,'Next is enabled after playback');
      } else {
        assert.equal(requests.length,before+1);
        assert.equal(requests.at(-1).body.mode,'replay');
        assert.match(html,fixture.answer.available?/View scores and answer details/:/Try answer again/);
      }
      count++;
    }
    element('mode').value='live';
    vm.runInContext('state.answer=null;render()',context);
    assert.match(element('simple-content').innerHTML,/Start Qwen answer/);
    const before=requests.length;
    await vm.runInContext('startStep()',context);
    assert.equal(requests.length,before+1,'Start answer sends exactly one request');
    assert.equal(requests.at(-1).body.mode,'live');
    element('mode').value='replay';
  }
  vm.runInContext('state.completed.clear();goToStep(0)',context);
  const playback=vm.runInContext('startStep()',context);
  vm.runInContext('goToStep(1)',context);
  await playback;
  assert.equal(vm.runInContext('state.completed.has(0)',context),false,'Navigating away cancels stale playback');
  assert.equal(vm.runInContext('state.runningStep',context),null);
  vm.runInContext('state.completed.clear();state.answer=null;goToStep(0)',context);
  const beforeAutoplay=requests.length;
  await vm.runInContext('autoplay()',context);
  assert.equal(requests.length,beforeAutoplay+1,'Autoplay requests an answer only at the final step');
  assert.equal(vm.runInContext('state.at',context),vm.runInContext('state.steps.length-1',context));
  vm.runInContext('state.completed.clear();state.answer=null;goToStep(0)',context);
  const paused=vm.runInContext('autoplay()',context);
  vm.runInContext('stop()',context);
  await paused;
  assert.equal(requests.length,beforeAutoplay+1,'Pausing playback prevents an answer request');
  console.log(`Passed ${count} Start-to-result flows across 6 methods, request counts, navigation gating and playback cancellation. All answer requests mocked.`);
}
run().catch(error=>{console.error(error);process.exitCode=1;});
