import express from 'express';
import { context, createServer, getServerPort, reddit, redis, settings } from '@devvit/web/server';
import type { OnCommentCreateRequest, OnPostCreateRequest, OnModActionRequest, OnCommentReportRequest, OnCommentDeleteRequest, OnPostDeleteRequest } from '@devvit/web/shared';
import { processEvent, loadCatalog, requestPattern, eligible, testDryRun, type Config, type Event, type Store } from './core.ts';
const app=express();
app.use(express.json({limit:'256kb'}));
const store:Store={
 get:async k=>await redis.get(k),
 reserve:async(k,ttl)=>await redis.set(k,'1',{nx:true,expiration:new Date(Date.now()+ttl*1000)})==='OK',
 put:async(k,v,ttl)=>{await redis.set(k,v,ttl?{expiration:new Date(Date.now()+ttl*1000)}:undefined);}
};
const exception=(code:string)=>console.error('[OLI EXCEPTION] '+code);
const fullId=(value:string,prefix:'t1'|'t3')=>value.startsWith(prefix+'_')?value:prefix+'_'+value;
const millis=(v:number)=>v<1e12?v*1000:v;
async function configuration(){return settings.getAll<Config>();}
async function pauseIfOwn(id:string){
 if(await store.get('reply:'+id)){await store.put('paused','1');exception('moderator-removal-or-report-paused');}
}
function route<T>(path:string,fn:(body:T)=>Promise<void>){
 app.post(path,async(req,res)=>{
   try{await fn(req.body as T);res.status(200).json({});}
   catch{exception('trigger-failed');res.status(200).json({});}
 });
}
async function handle(b:OnCommentCreateRequest|OnPostCreateRequest){
 const cfg=await configuration();
 const name=context.subredditName;
 if(!eligible(cfg,name)&&!testDryRun(name))return;
 const post=b.post,comment=b.type==='CommentCreate'?b.comment:undefined;
 if(!post||!b.subreddit||b.subreddit.name.toLowerCase()!==name.toLowerCase()||!b.author||b.author.spam||b.author.banned||b.author.suspended)return;
 if(b.author.name.toLowerCase()===context.appSlug.toLowerCase()||b.author.name.toLowerCase()==='automoderator'||b.author.name==='[deleted]')return;
 const thread=fullId(post.id,'t3') as `t3_${string}`;
 const id=comment?fullId(comment.id,'t1') as `t1_${string}`:thread;
 const text=comment?comment.body:post.title+'\n'+post.selftext;
 const e:Event={id,thread,subreddit:name,text,created:millis(comment?.createdAt??post.createdAt),
 safe:!b.subreddit.nsfw&&!b.subreddit.quarantined&&!post.nsfw&&!post.isLocked&&!post.isArchived&&!post.spam&&!post.deleted&&!post.isPromoted&&!post.numReports&&!comment?.numReports&&!comment?.spam&&!comment?.deleted&&!comment?.collapsedBecauseCrowdControl};
 // Use only the public OLI catalog. Never transmit text, usernames or Reddit IDs to our website.
 const result=await processEvent(e,cfg,{
   store,now:Date.now,exception,
   catalog:async()=>{
     const cached=await redis.get('catalog');
     if(cached){try{return JSON.parse(cached)}catch{/* refetch */}}
     const entries=await loadCatalog();
     // Cache compact reference data only; no Reddit data.
     const compact=entries.map(({title,url,type})=>({title,url,type}));
     if(JSON.stringify(compact).length<400000)await store.put('catalog',JSON.stringify(compact),900);
     return compact;
   },
   verify:async url=>{const r=await fetch(url,{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(6000)});return r.status===200;},
   recheck:async()=>{
     const cfg=await configuration();
     if(!eligible(cfg,name)||cfg.liveReplies!==true||cfg.localReplies!==true)return false;
     const p=await reddit.getPostById(thread);
     if(p.removed||p.spam||p.locked||p.archived||p.nsfw||p.subredditName.toLowerCase()!==name.toLowerCase())return false;
     if(comment){
       const c=await reddit.getCommentById(id as `t1_${string}`);
       return !c.removed&&!c.spam&&!c.locked&&c.body===text&&requestPattern.test(c.body);
     }
     const current=p.title+'\n'+(p.body??'');
     return current===text&&requestPattern.test(current);
   },
   submit:async(id,body)=>(await reddit.submitComment({id:id as `t1_${string}`|`t3_${string}`,text:body,runAs:'APP'})).id
 });
 if(testDryRun(name))console.info('[OLI TEST] '+result);
 if(result==='dry-run-match') {
   // Aggregate only; no user content, IDs, or author data in dry-run.
   const day=new Date().toISOString().slice(0,10);
   await redis.incrBy('dry:'+day,1);
   await redis.expire('dry:'+day,7*86400);
 }
}
route<OnPostCreateRequest>('/internal/post',handle);
route<OnCommentCreateRequest>('/internal/comment',handle);
route<OnModActionRequest>('/internal/mod-action',async b=>{
 if(b.targetComment&&['removecomment','spamcomment'].includes(b.action??'')) await pauseIfOwn(fullId(b.targetComment.id,'t1'));
});
route<OnCommentReportRequest>('/internal/comment-report',async b=>{if(b.comment)await pauseIfOwn(fullId(b.comment.id,'t1'));});
route<OnPostDeleteRequest>('/internal/post-delete',async b=>{if(b.postId)await redis.del('thread:'+fullId(b.postId,'t3'));});
route<OnCommentDeleteRequest>('/internal/comment-delete',async b=>{if(b.commentId){const id=fullId(b.commentId,'t1');await pauseIfOwn(id);await redis.del('reply:'+id);}});
route<unknown>('/internal/health',async()=>{
 const cfg=await configuration();
 if(!eligible(cfg,context.subredditName))return;
 try{
   if(!(await loadCatalog()).length)throw Error('empty');
   if(await store.get('paused'))exception('installation-paused');
 }catch{exception('catalogue-health-failed');}
});
createServer(app).listen(getServerPort());
