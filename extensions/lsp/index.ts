import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';
import {Type} from 'typebox';
import {strictCall,strictWorker} from '../shared/strict-control.ts';
import {readPolicy} from '../shared/read-policy.ts';
import {sourceSnapshot} from './snapshot.ts';
import {tr} from '../shared/words.ts';
import {holdSessionsToTheVerifiedStore} from '../shared/verified-store.ts';
export default function(pi:ExtensionAPI){
 holdSessionsToTheVerifiedStore(pi);
 pi.registerTool({name:'lsp',label:tr("lsp.label"),description:tr("lsp.description"),
  parameters:Type.Object({action:Type.Union(['definition','references','hover','symbols','diagnostics'].map(v=>Type.Literal(v))),path:Type.String(),line:Type.Optional(Type.Integer({minimum:0})),character:Type.Optional(Type.Integer({minimum:0}))}),
  annotations:{readOnlyHint:true,openWorldHint:false},
  async execute(_id,params,signal,_update,ctx){
   try{
    if(!strictWorker()||ctx.cwd!=='/project')throw new Error('SEPIA_LSP_REFUSED');
    const snapshot=sourceSnapshot('/project',params.path,readPolicy(ctx));if(signal?.aborted)throw new Error('SEPIA_LSP_REFUSED');
    const result=await strictCall('language',{request:{query:{...params,path:snapshot.path},sources:snapshot.sources}},'/run/model.sock',{signal,requestBytes:2<<20});
    snapshot.verify(readPolicy(ctx));if(signal?.aborted)throw new Error('SEPIA_LSP_REFUSED');
    return {content:[{type:'text',text:JSON.stringify({...result,omitted:snapshot.omitted})}],details:{action:params.action,files:snapshot.sources.length}};
   }catch{return {content:[{type:'text',text:tr("lsp.refused")}],isError:true,details:{action:params.action,files:0}};}
  }
 });
}
