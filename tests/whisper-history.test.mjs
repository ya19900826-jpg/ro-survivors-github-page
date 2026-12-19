import test from "node:test";
import assert from "node:assert/strict";
import {mergeWhispers,whisperScope} from "../ro-survivors-frontend-2026-12-02/standalone-whisper-history.js";

const line=(messageId,mine=false)=>({messageId,mine,text:"一起出發",at:"2026-12-19T01:00:00Z"});

test("the two entry points prove their own relationship, not a client-selected account",()=>{
  assert.deepEqual(whisperScope("lease",{request_id:"friends",whisper_id:"pair"}),
    {p_lease:"lease",p_request:"friends",p_sender:null,p_target:null});
  assert.deepEqual(whisperScope("lease",{member_id:"them",whisper_id:"pair"},"me"),
    {p_lease:"lease",p_request:null,p_sender:"me",p_target:"them"});
});

test("history and realtime overlap without duplicates or replacing pending bubbles",()=>{
  const pending={...line("1",true),pending:true};
  const arriving=line("2");
  const history=mergeWhispers([line("1"),line("1",true),line("2")],[pending,arriving],"小波利");
  assert.equal(history.length,3);
  assert.equal(history[0].sender,"小波利");
  assert.ok(history[0].at instanceof Date);
  assert.equal(history[1],pending);
  assert.equal(history[2],arriving);
});

test("expired cached messages do not displace new ones during reconnection",()=>{
  const stored=Array.from({length:100},(_,i)=>line(String(i+1)));
  const old={...line("0"),synced:true};
  const incoming=line("101");
  const history=mergeWhispers(stored,[old,incoming],"小波利",new Set([old]));
  assert.equal(history.length,100);
  assert.equal(history[0].messageId,"2");
  assert.equal(history.at(-1),incoming);
  const pending={...line("102",true),pending:true};
  assert.equal(mergeWhispers(stored,[pending],"小波利").length,101);
});
