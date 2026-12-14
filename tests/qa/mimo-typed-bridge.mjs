import {createMimoClient} from "../../functions/src/mimo/client.js";
import {MIMO_CHAT_CONFIG} from "../../functions/src/mimo/teacher-chat.js";
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {fileURLToPath} from "node:url";
const runner=fileURLToPath(new URL("./mimo-typed-bridge.py",import.meta.url));
const backend=process.argv[2];
if(!backend)throw Error("Pass the path to the Mimo backend directory");
let responses,calls=0;
const client=createMimoClient({...MIMO_CHAT_CONFIG,projectKey:'offline-fixture-without-key',useTypedChat:true,fetchImpl:async(url,opts)=>{
 calls++;
 if(opts.method==='POST'){
 const test=spawnSync("python",[runner,backend],{input:opts.body,encoding:'utf8'});
 if(test.status!==0)console.error(test.stderr);
 assert.equal(test.status,0);
 responses=JSON.parse(test.stdout);
 }
 return Response.json(responses.shift());
}});
const input='Hesabla: x² + 3 = 7';
const {runId}=await client.start({uid:"user",requestId:"sample_request_12345",input});
const result=await client.getRun({runId});
assert.equal(result.output.exports.reply,input);
assert.equal(calls,2,"one submit and one status including the verified output");
console.log('PASS Quizer > Mimo SQL workflow > Mimo worker > Quizer');
