import {loadCatalog,match} from './core.ts';
const records=await loadCatalog();
const sample=match('!openlaw Software Security and User Protection Bill',records);
if(!sample||sample.type!=='Proposal')throw Error('Known proposal missing or ambiguous');
const result=await fetch('https://openlawindia.org'+sample.url,{method:'HEAD',redirect:'manual',signal:AbortSignal.timeout(8000)});
if(result.status!==200)throw Error('Known proposal URL unavailable: '+result.status);
console.log('Catalogue validated: '+records.length+' references; proposal URL returns 200.');
