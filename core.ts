export const ORIGIN = 'https://openlawindia.org';
export const CATALOG = ORIGIN + '/catalog.json';
export type Entry = { title: string; url: string; type: 'Law' | 'Bill' | 'Proposal'; summary?: string; event?: string };
export type Config = { redditApproval?: boolean; communities?: string; liveReplies?: boolean; moderatorConsent?: boolean; localReplies?: boolean };
export type Event = { id: string; thread: string; subreddit: string; text: string; created: number; safe: boolean };
export type Store = { get(key:string):Promise<string|undefined>; reserve(key:string,ttl:number):Promise<boolean>; put(key:string,value:string,ttl?:number):Promise<void> };
export type Services = { store: Store; catalog:()=>Promise<Entry[]>; verify:(url:string)=>Promise<boolean>; recheck:()=>Promise<boolean>; submit:(id:string,body:string)=>Promise<string>; now:()=>number; exception:(code:string)=>void };
const DAY=86400;
const aliases: Record<string,string[]> = {
  '/proposals/software-security-user-protection/':['software security and user protection','software security bill'],
  '/proposals/public-services-delivery/':['public services delivery act','right to public services','public service delivery deadlines'],
  '/proposals/honour-crimes-prevention/':['honour crimes bill','honor crimes bill'],
  '/laws/central/acts/consumer-protection-act-2019/':['consumer protection act 2019','consumer protection act'],
  '/laws/central/acts/right-to-information-act-2005/':['right to information act 2005','right to information act'],
  '/laws/central/acts/information-technology-act-2000/':['information technology act 2000','information technology act']
};
const normalize=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function eligible(config:Config,subreddit:string) {
  if(config.redditApproval!==true || config.moderatorConsent!==true || typeof config.communities!=='string') return false;
  const communities=[...new Set(config.communities.toLowerCase().split(',').map(x=>x.trim()).filter(Boolean))];
  return communities.length>0 && communities.length<=5 && communities.every(x=>/^[a-z0-9_]{2,21}$/.test(x)) && communities.includes(subreddit.toLowerCase());
}
export function testDryRun(subreddit:string){return subreddit.toLowerCase()==='oli_reference_dev';}
export function parseCatalog(input:unknown):Entry[] {
  if(!Array.isArray(input)||input.length===0||input.length>50000)throw Error('invalid-catalog');
  return input.filter((r):r is Entry=>r && typeof r.title==='string' && r.title.length>0 && r.title.length<=250 &&
    typeof r.url==='string' && /^\/(laws|bills|proposals)\/[a-z0-9][a-z0-9/_-]*\/$/.test(r.url) && !r.url.includes('//') &&
    ['Law','Bill','Proposal'].includes(r.type) &&
    ((r.type==='Proposal'&&r.url.startsWith('/proposals/'))||(r.type==='Law'&&r.url.startsWith('/laws/'))||(r.type==='Bill'&&r.url.startsWith('/bills/'))));
}
export function match(text:string,entries:Entry[]):Entry|undefined {
  const q=' '+normalize(text)+' ';
  const matches=new Map<string,Entry>();
  for(const e of entries){
    const exact=normalize(e.title).replace(/^the /,'');
    const phrases=[...(aliases[e.url]??[]),...(exact.split(' ').length>=3&&/\d{4}/.test(exact)?[exact]:[])];
    if(phrases.some(p=>q.includes(' '+p+' ')))matches.set(e.url,e);
  }
  return matches.size===1 ? [...matches.values()][0] : undefined;
}
function escaped(s:string){return s.replace(/[\r\n]+/g,' ').replace(/[\\`*_{}\[\]()<>#!|]/g,'\\$&');}
export function format(e:Entry){
  const kind=e.type==='Proposal'?'This is a citizen draft for public discussion. It has no legal force.':e.type==='Bill'?'This is a legislative bill record. Check its recorded stage and the official sources before relying on it as law.':'This is a legal archive reference. Check the official text, amendments, applicability and current status before relying on it.';
  return 'Requested legal reference: ['+escaped(e.title)+']('+ORIGIN+e.url+').\n\n'+kind+'\n\n*Automated reference bot operated by Open Law India, an independent citizen initiative. General information only, not legal advice.*';
}
export const requestPattern=/(?:^|\n)\s*!openlaw\s+\S/i;
export async function processEvent(e:Event,c:Config,s:Services):Promise<string>{
  if((!eligible(c,e.subreddit)&&!testDryRun(e.subreddit))||!e.safe||!/^t[13]_[a-z0-9]+$/.test(e.id)||!/^t3_[a-z0-9]+$/.test(e.thread)||!Number.isFinite(e.created)||e.created<s.now()-600000||e.created>s.now()+60000||e.text.length>10000) return 'skipped';
  if(await s.store.get('paused'))return 'paused';
  // Avoid case-specific diagnoses, sensitive disclosures and previously published links.
  if(/\b(?:suicide|self.harm|rape|abuse|assault|arrested|emergency|threatened|my case|my lawyer)\b|https?:\/\/|\[deleted\]|\[removed\]/i.test(e.text))return 'skipped';
  const entry=match(e.text,await s.catalog());
  if(!entry)return 'no-match';
  if(testDryRun(e.subreddit)||c.liveReplies!==true||c.localReplies!==true||!requestPattern.test(e.text))return 'dry-run-match';
  if(!await s.verify(ORIGIN+entry.url)){s.exception('reference-unavailable');return 'reference-unavailable';}
  if(!await s.recheck())return 'stale';
  if(await s.store.get('paused'))return 'paused';
  // Reserve before submitting; ambiguous failures are never retried.
  if(!await s.store.reserve('thread:'+e.thread,30*DAY))return 'duplicate';
  if(!await s.store.reserve('daily',DAY))return 'rate-limit';
  if(!await s.store.reserve('reference:'+entry.url,7*DAY))return 'reference-cooldown';
  try{
    const replyId=await s.submit(e.id,format(entry));
    await s.store.put('reply:'+replyId,e.thread,30*DAY);
    return 'posted';
  }catch{
    await s.store.put('paused','1');
    s.exception('posting-uncertain-paused');
    return 'paused';
  }
}
export async function loadCatalog(fetcher=fetch):Promise<Entry[]> {
  const response=await fetcher(CATALOG,{redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error('catalog-http');
  const body=await response.text();
  if(body.length>5_000_000)throw Error('catalog-size');
  return parseCatalog(JSON.parse(body));
}
