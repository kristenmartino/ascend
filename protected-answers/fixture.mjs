// Fictional review authority and transaction for isolated tests only.
import {generateKeyPairSync,sign,verify} from 'node:crypto'
import assert from 'node:assert/strict'
import {protectedEditor} from './service.mjs'
import {digest,policy} from './policy.mjs'

export function fixture(){
  const job={id:'example-role',title:'Analyst',company:'Orchard',location:''}
  const session={actor:'owner',owner:'owner',sessionId:'example',generation:1}
  const {privateKey,publicKey}=generateKeyPairSync('ed25519')
  const signer={publicKey,sign:bytes=>sign(null,bytes,privateKey)}
  const source=(id,kind,body,use)=>({id,kind,body,owner:'owner',role:job.id,rev:1,
    policy,active:true,origin:'independent',parents:[],review:'reviewed',uses:[use],digest:digest(body)})
  const catalog=[source('R','role',structuredClone(job),'draft')]
  function variant(id,key,label,value){
    const fact=source('F'+id,'fact',{answers:[value]},'claim')
    const question={key,label,kind:'text',choices:[],limit:100}
    catalog.push(fact,source(id,'answer',{value,question,audience:'owner',scope:'role',
      fact:{id:fact.id,rev:1,digest:fact.digest}},'reuse'))
  }
  variant('A','project','Describe a project','Built a reporting dashboard.')
  variant('B','pay','Expected salary','75000')
  variant('C','project','Describe a project','Created a dashboard for three teams.')
  const state={owner:'owner',active:true,policy,epoch:1,revision:1,job,catalog,
    automatedSubmissionsPaused:true,receiptSyncPaused:true,preferences:[]}
  const audit=[],outside={archive:['Original wording'],confirmed:false,answerBook:['Shared value']}
  const controls={time:1}
  const repository={
    async transact(actor,jobId,decide,current){
      const prior=structuredClone(state)
      const {command,signature,result}=decide(structuredClone(prior))
      if(command){
        await controls.beforeCommit?.()
        current()
        assert.deepEqual(actor,session)
        assert.deepEqual(prior,state)
        assert.equal(command.stamp,digest([actor,jobId,state]))
        assert.equal(command.revision,state.revision)
        assert.equal(command.owner,state.owner)
        assert.equal(command.jobId,job.id)
        assert.ok(verify(null,Buffer.from(digest(command),'hex'),publicKey,signature))
        assert.ok(command.expires>controls.time && !audit.includes(command.token))
        const next=new Map(state.preferences.map(p=>[p.id,p]))
        for(const {previous,next:value} of command.delta){
          const id=(value??previous).id
          assert.deepEqual(next.get(id)??null,previous)
          if(value)next.set(id,structuredClone(value))
          else next.delete(id)
        }
        state.preferences=[...next.values()]
        state.revision++
        audit.push(command.token)
        if(controls.lostReply)throw Error('Response unavailable')
      }
      return controls.afterRead?controls.afterRead(result):result
    }
  }
  const open=()=>protectedEditor({jobId:job.id,session,authenticate:s=>s,repository,signer,now:()=>controls.time})
  return {open,session,controls,signer,variant,state,audit,outside}
}
