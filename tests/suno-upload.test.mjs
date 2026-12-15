import assert from 'node:assert/strict';
import test from 'node:test';
import * as plugin from '../plugins/tasks/sunoapi/1.1.3/plugin.js';

const {meta, native} = plugin;
const providerId = '1339676091271094273';
const gatewayId = 'task_fixture';
const clip = {id:'2132796434884378625', clipId:'4cd8ce62-e488-417a-937e-46cab5f6b0e1', duration:30};
const source = {url:'https://media.example.test/reference.mp3', name:'Reference', timeout:90};
const decode = (value, action) => ({params:{action}, body:{kind:'json', value}});
const context = {baseUrl:'https://upstream.example', apiKey:'fixture-key', requestHeaders:{}};

test('imports by URL as a retained asynchronous task and returns the gateway ID', () => {
  const route = meta.routes.find(r => r.method === 'POST' && r.path === '/suno/uploads/audio');
  const intent = native[route.decode](decode(source));
  assert.deepEqual(intent,{kind:'submit',model:'suno_uploads',action:'UPLOAD',requestBody:source});
  const ctx = {...context,...intent};
  assert.deepEqual(plugin.buildSubmitRequest(ctx),{url:'https://upstream.example/suno/uploads/audio',method:'POST',headers:{Authorization:'Bearer fixture-key','Content-Type':'application/json'},body:source,action:'UPLOAD'});
  for (const url of ['file:///etc/passwd','https://127.0.0.1/a','https://user@media.example.test/a','https://metadata.google.internal/a','https://media.example.test\\@bad.test/a']) {
      assert.throws(() => native[route.decode](decode({...source,url})), /HTTPS/);
  }
  assert.throws(() => native[route.decode](decode({...source,timeout:0})), /timeout/);
  const submitted = plugin.parseSubmitResponse(ctx,{body:{code:'success',message:'',data:providerId}});
  assert.equal(submitted.taskId,providerId);
  assert.equal(submitted.immediate,undefined);
  assert.deepEqual(native[route.render]({}, {task_id:gatewayId, data:submitted.taskData}),{code:'success',message:'',data:gatewayId});
  assert.throws(() => plugin.parseSubmitResponse(ctx,{body:{code:'success',data:{id:providerId}}}), /task_id/);
});

test('batch polling preserves the completed clip and meters one audio import rather than song clips', () => {
  const upload = {taskId:providerId,model:'suno_uploads',action:'UPLOAD'};
  const music = {taskId:'music-upstream',model:'suno_music',action:'MUSIC'};
  const poll = plugin.buildBatchQueryRequest(context,[upload,music]);
  assert.deepEqual(poll.body,{ids:[providerId,'music-upstream']});
  const [item, other] = plugin.parseBatchResult({...context,tasks:[upload,music]},{code:'success',data:[
    {task_id:providerId,action:'MUSIC',status:'SUCCESS',progress:'100%',data:[clip]},
    {task_id:'music-upstream',action:'MUSIC',status:'FAILURE',fail_reason:'upstream rejected'},
  ]});
  assert.equal(item.status,'SUCCESS');
  assert.equal(item.progress,'100%');
  assert.equal(other.reason,'upstream rejected');
  assert.deepEqual(native.renderTask({}, {task_id:gatewayId,status:item.status,data:item.data}).data.data,[clip]);
  assert.deepEqual(plugin.extractUsage(upload),{uploads:1});
  assert.deepEqual(plugin.extractUsageOnComplete(upload,item,item.data),{uploads:1});
  assert.deepEqual(plugin.extractUsageOnComplete(upload,{status:'IN_PROGRESS'},[clip]),{});
  assert.deepEqual(plugin.extractUsage(music),{clips:2,action:'music'});
  assert.deepEqual(plugin.extractUsageOnComplete(music,{status:'SUCCESS'},[{audio_url:'https://media.example.com/song.mp3'}]),{clips:1,action:'music'});
});

test('continues a completed owned upload using the resolved clip, not the numeric provider task ID', () => {
  const input = {task:'upload_extend',continue_from_task_id:gatewayId,continue_at:18,mv:'chirp-v6',prompt:'[Instrumental]'};
  const intent = native.decodeSubmit(decode(input,'music'));
  assert.deepEqual(intent.originTaskIds,[gatewayId]);
  const origin = {taskId:gatewayId,upstreamTaskId:providerId,action:'UPLOAD',status:'SUCCESS',data:[clip]};
  const build = origins => plugin.buildSubmitRequest({...context,...intent,originTasks:origins});
  const req = build([origin]);
  assert.equal(req.url,'https://upstream.example/suno/submit/MUSIC');
  assert.equal(req.body.continue_clip_id,clip.clipId);
  assert.equal(req.body.continue_from_task_id,undefined);
  assert.equal(req.body.continue_at,18);
  assert.throws(() => build([]), /completed Suno audio import/);
  assert.throws(() => build([{...origin,status:'IN_PROGRESS'}]), /completed Suno audio import/);
  assert.throws(() => build([{...origin,data:[{id:clip.id}]}]), /clipId/);
  assert.throws(() => native.decodeSubmit(decode({...input,continue_clip_id:clip.clipId},'music')), /continue_clip_id/);
});

test('exposes a successful uploaded clip in the existing native fetch response', () => {
  const result = native.renderTask({}, {task_id:gatewayId,status:'SUCCESS',data:[clip]});
  assert.deepEqual(result,{code:'success',message:'',data:{created_at:0,updated_at:0,task_id:gatewayId,platform:'sunoapi',status:'SUCCESS',fail_reason:'',submit_time:0,finish_time:0,progress:'',data:[clip]}});
});
