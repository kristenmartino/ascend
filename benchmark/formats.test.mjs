import test from 'node:test'
import assert from 'node:assert/strict'
import {buildRequest, headers, parseResponse} from './formats.mjs'

const messages = [
  {role:'system', content:'Return JSON with sources.'},
  {role:'user', content:'{"question":"What did you verify?"}', ignored:'fixture-only'}
]
const openai = {provider:'openai', model:'gpt-6.3-astra', effort:'max'}
const anthropic = {provider:'anthropic', model:'claude-sonnet-5-5', effort:'xhigh'}
const google = {provider:'google', model:'gemini-4-neon', effort:'xhigh'}
const draft = {paragraphs:[{text:'I checked the joins.',source:'Résumé 1'}]}
const answer = JSON.stringify(draft)
const sample = {type:'text',text:answer}
const expected = {inputTokens:55,outputTokens:40,draft}
const completion = {
  model:openai.model,status:'completed',
  output:[{type:'reasoning'}, {type:'message',status:'completed',role:'assistant',
    content:[{type:'output_text',text:answer}]}],
  usage:{input_tokens:55,output_tokens:40,output_tokens_details:{reasoning_tokens:10},total_tokens:95}
}
const turn = {
  model:anthropic.model,role:'assistant',stop_reason:'end_turn',
  content:[{type:'thinking'}, sample],
  usage:{input_tokens:51,cache_read_input_tokens:4,cache_creation_input_tokens:0,
    output_tokens:40,output_tokens_details:{thinking_tokens:10}}
}
const interaction = {
  model:google.model,status:'completed',
  steps:[{type:'thought'}, {type:'model_output',content:[sample]}],
  usage:{total_input_tokens:55,total_output_tokens:30,total_thought_tokens:10,total_tokens:95}
}

test('fixed endpoints, explicit effort and output limits, no persistence or extra fields', () => {
  const {content:system} = messages[0], {content:input} = messages[1]
  assert.deepEqual(buildRequest(openai,messages,7000),{
    url:'https://api.openai.com/v1/responses',
    body:{model:openai.model,instructions:system,input,store:false,reasoning:{effort:'max'},
      text:{format:{type:'json_object'}},max_output_tokens:7000}
  })
  assert.deepEqual(buildRequest(anthropic,messages,5000),{
    url:'https://api.anthropic.com/v1/messages',
    body:{model:anthropic.model,system,messages:[{role:'user',content:input}],max_tokens:5000,
      thinking:{type:'adaptive'},output_config:{effort:'xhigh'}}
  })
  assert.deepEqual(buildRequest(google,messages,4000),{
    url:'https://generativelanguage.googleapis.com/v1beta/interactions',
    body:{model:google.model,system_instruction:system,input,store:false,
      generation_config:{thinking_level:'xhigh',max_output_tokens:4000},
      response_format:{type:'text',mime_type:'application/json'}}
  })
  for (const bad of [{provider:'other'},{model:'claude-opus-5-5'},{effort:'max'}])
    assert.throws(() => buildRequest({...google,...bad},messages,1000))
  assert.throws(() => buildRequest(google,messages.toReversed(),1000))
  assert.throws(() => buildRequest(openai,messages,0))
})

test('headers use provider-specific credentials and pinned versions', () => {
  const common = {'Content-Type':'application/json'}
  assert.deepEqual(headers('openai','fixture'),{...common, Authorization:'Bearer fixture'})
  assert.deepEqual(headers('anthropic','fixture'),{...common,'x-api-key':'fixture','anthropic-version':'2026-10-21'})
  assert.deepEqual(headers('google','fixture'),{...common,'x-goog-api-key':'fixture','Api-Revision':'2026-05-20'})
  assert.throws(() => headers('other','fixture'))
  for (const value of ['',null,'fixture\nheader']) assert.throws(() => headers('google',value))
})

test('counts thinking exactly once and charges cache reads conservatively', () => {
  for (const [config, raw] of [[openai,completion],[anthropic,turn],[google,interaction]])
    assert.deepEqual(parseResponse(config,raw),{...expected, model:config.model})
  const noThought = {...interaction,usage:{total_input_tokens:55,total_output_tokens:40,total_tokens:95}}
  assert.deepEqual(parseResponse(google,noThought),{...expected, model:google.model})
})

test('accepts and reports only exact OpenAI IDs and matching dated snapshots', () => {
  const model = openai.model + '-2026-12-10'
  assert.deepEqual(parseResponse(openai,{...completion,model}),{...expected,model})
  for (const suffix of ['-2026-02-30','-2026-12-10-other','-mini-2026-12-10','-latest'])
    assert.throws(() => parseResponse(openai,{...completion,model:openai.model + suffix}))
  assert.throws(() => parseResponse(anthropic,{...turn,model:anthropic.model+'-2026-12-10'}))
})

test('refusals, substituted models, unfinished answers, extra tools and unsafe usage fail closed', () => {
  for (const [config, raw] of [[openai,completion],[anthropic,turn],[google,interaction]]) {
    for (const bad of [{model:'different'},{error:'error'},{usage:null},{usage:{}}])
      assert.throws(() => parseResponse(config,{...raw,...bad}))
  }
  const badUsage = (config,raw,patch) =>
    assert.throws(() => parseResponse(config,{...raw,usage:{...raw.usage,...patch}}))
  for (const n of [NaN,-1,0,1.2,'4',Number.MAX_SAFE_INTEGER])
    badUsage(anthropic,turn,{output_tokens:n})
  badUsage(anthropic,turn,{cache_creation_input_tokens:1})
  badUsage(anthropic,turn,{cache_read_input_tokens:-1})
  badUsage(google,interaction,{total_thought_tokens:undefined})
  badUsage(google,interaction,{total_tokens:85})
  badUsage(google,interaction,{total_tool_use_tokens:1})
  badUsage(openai,completion,{total_tokens:96})
  assert.throws(() => parseResponse(openai,{...completion,status:'incomplete'}))
  assert.throws(() => parseResponse(openai,{...completion,output:[...completion.output,{type:'function_call'}]}))
  assert.throws(() => parseResponse(openai,{...completion,output:[
    {...completion.output[1],content:[{type:'refusal'}]}]}))
  assert.throws(() => parseResponse(anthropic,{...turn,stop_reason:'max_tokens'}))
  assert.throws(() => parseResponse(anthropic,{...turn,content:[sample,sample]}))
  assert.throws(() => parseResponse(google,{...interaction,status:'incomplete'}))
})

test('accepts complete fenced JSON and single gaps, rejects malformed or ambiguous drafts without echoing', () => {
  const parse = text => parseResponse(anthropic,{...turn,content:[{type:'text',text}]}).draft
  assert.deepEqual(parse('```json\n'+answer+'\n```'),draft)
  assert.deepEqual(parse('{"gap":"Which test?"}'),{gap:'Which test?'})
  for (const bad of ['DO-NOT-ECHO', 'prefix '+answer, answer+' extra', '```json\n'+answer,
    '{}','null','[]','{"gap":" "}','{"gap":"Which?","paragraphs":[]}','{"paragraphs":[]}',
    '{"paragraphs":[{"text":"x"}]}','{"paragraphs":[{"source":"x","text":"y","extra":true}]}'])
    assert.throws(() => parse(bad), /^Error: Invalid benchmark (JSON|request or response)$/)
})
