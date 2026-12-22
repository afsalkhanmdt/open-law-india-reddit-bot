import test from 'node:test';
import assert from 'node:assert/strict';
import {eligible,match,parseCatalog,format,processEvent,loadCatalog} from './core.ts';
const law={title:'The Consumer Protection Act, 2019',url:'/laws/central/acts/consumer-protection-act-2019/',type:'Law'};
const proposal={title:'Software Security and User Protection Bill',url:'/proposals/software-security-user-protection/',type:'Proposal'};
const records=[law,proposal];
const approval={redditApproval:true,communities:'TestCommunity',moderatorConsent:true,liveReplies:true,localReplies:true};
function setup(){
 let clock=Date.now();
 const state=new Map(),sent=[],errors=[];
 const services={
  store:{get:async k=>state.get(k),reserve:async k=>{if(state.has(k))return false;state.set(k,'1');return true;},put:async(k,v)=>{state.set(k,v);}},
  catalog:async()=>records,verify:async()=>true,recheck:async()=>true,
  submit:async(id,body)=>{sent.push({id,body});return 't1_reply';},now:()=>clock,exception:c=>errors.push(c)
 };
 const e={id:'t1_test',thread:'t3_parent',subreddit:'TestCommunity',text:'!openlaw Consumer Protection Act',created:clock,safe:true};
 return {services,state,e,sent,errors};
}
test('both explicit approvals, maximum five communities and fail closed',()=>{
 assert.equal(eligible({},'TestCommunity'),false);
 assert.equal(eligible({...approval,moderatorConsent:false},'TestCommunity'),false);
 assert.equal(eligible({...approval,communities:'a1,b2,c3,d4,e5,TestCommunity'},'TestCommunity'),false);
 assert.equal(eligible(approval,'other'),false);
 assert.equal(eligible(approval,'testcommunity'),true);
});
test('match exact catalogue URLs, skip broad or ambiguous requests',()=>{
 assert.equal(match('consumer protection act',records),law);
 assert.equal(match('consumer bill refund',records),undefined);
 assert.equal(match('consumer protection act or software security bill',records),undefined);
 assert.equal(match('software security bill',records),proposal);
});
test('catalog rejects external and mismatched URLs',()=>{
 assert.deepEqual(parseCatalog([law,{...law,url:'//evil.test/x/'},{...law,url:'/proposals/x/'},{...law,url:'/laws/../redirect/'}]),[law]);
 assert.throws(()=>parseCatalog({}));
});
test('proposal clearly has no legal force and author disclosure',()=>{
 const reply=format(proposal);
 assert.match(reply,/citizen draft/); assert.match(reply,/no legal force/);assert.match(reply,/Automated reference bot/);
 assert.match(reply,/https:\/\/openlawindia.org\/proposals\/software-security-user-protection\//);
 assert.doesNotMatch(format(law),/citizen draft/);
});
test('no approval means no Reddit-derived request or catalogue fetch',async()=>{
 const {e,services,sent}=setup(); services.catalog=()=>{throw Error('must not access');};
 assert.equal(await processEvent(e,{},services),'skipped');assert.equal(sent.length,0);
});
test('dry run, unrequested match, opt-in only',async()=>{
 const {e,services,sent}=setup();
 assert.equal(await processEvent(e,{...approval,liveReplies:false},services),'dry-run-match');
 assert.equal(await processEvent({...e,text:'Consumer Protection Act question'},approval,services),'dry-run-match');
 assert.equal(sent.length,0);
});
test('concurrent delivery cannot double-post; one per thread',async()=>{
 const {e,services,sent}=setup();
 const results=await Promise.all([processEvent(e,approval,services),processEvent({...e,id:'t1_other'},approval,services)]);
 assert.equal(results.filter(x=>x==='posted').length,1);assert.equal(sent.length,1);
});
test('rate cap applies to different threads too',async()=>{
 const {e,services,sent}=setup();await processEvent(e,approval,services);
 assert.equal(await processEvent({...e,thread:'t3_second',text:'!openlaw software security bill'},approval,services),'rate-limit');assert.equal(sent.length,1);
});
test('deleted, stale, unsafe, personal situations are skipped',async()=>{
 const {e,services,sent}=setup();
 for(const change of [{safe:false},{created:e.created-601000},{text:'!openlaw consumer protection act my case'},{text:'!openlaw consumer protection act https://example.org'}])assert.equal(await processEvent({...e,...change},approval,services),'skipped');
 assert.equal(sent.length,0);
});
test('missing reference and updated comment do not publish',async()=>{
 const {e,services,sent,errors}=setup();services.verify=async()=>false;
 assert.equal(await processEvent(e,approval,services),'reference-unavailable');assert.equal(errors.length,1);
 services.verify=async()=>true;services.recheck=async()=>false;
 assert.equal(await processEvent(e,approval,services),'stale');assert.equal(sent.length,0);
});
test('ambiguous posting failure pauses permanently and never retries',async()=>{
 const {e,services,state,errors}=setup();services.submit=async()=>{throw Error('uncertain');};
 assert.equal(await processEvent(e,approval,services),'paused');assert.equal(state.get('paused'),'1');assert.equal(errors.length,1);
 assert.equal(await processEvent({...e,thread:'t3_next'},approval,services),'paused');
});
test('fetch only public catalogue, reject HTTP failure',async()=>{
 const parsed=await loadCatalog(async url=>{assert.equal(url,'https://openlawindia.org/catalog.json');return Response.json(records)});
 assert.deepEqual(parsed,records);
 await assert.rejects(()=>loadCatalog(async()=>new Response('',{status:503})));
});

test('development subreddit always dry runs, even with live settings',async()=>{
 const {e,services,sent}=setup(); const dev={...e,subreddit:'oli_reference_dev'};
 assert.equal(await processEvent(dev,{},services),'dry-run-match');
 assert.equal(await processEvent(dev,{...approval,communities:'oli_reference_dev'},services),'dry-run-match');
 assert.equal(sent.length,0);
});
