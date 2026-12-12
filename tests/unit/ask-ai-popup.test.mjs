import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
const source=read("js/components/assistant.js"), adapter=read("js/components/ask-ai-popup.js");
test("Ask AI and toolbar share the exact same module identity",()=>{
  assert.match(adapter,/export \{openContextAssistant as openAskAIPopup\} from "\.\/assistant\.js\?v=18"/);
  assert.match(read("js/components/shell.js"),/import\("\.\/assistant\.js\?v=18"\)/);
  assert.doesNotMatch(adapter,/createElement|qa-window|sendTeacherChatMessage/);
});
function fixture(){
 const start=source.indexOf("export function openContextAssistant("),end=source.indexOf("\nfunction drawFiles()",start);
 const code=source.slice(start,end).replace("export function","function");
 return new Function(`let state={context:"",messages:[{text:"old"}],threadId:"old"},root={},busy=false,pendingFiles=[1],input={value:"draft"},allowed=true,opened=0,rendered=0;
 const getSession=()=>({}),canUseMimoTeacherChat=()=>allowed,mountAssistant=()=>{},toast=()=>{},drawFiles=()=>{},refreshContext=()=>{},save=()=>{},render=()=>rendered++,openPanel=x=>opened+=x?1:0;
 ${code}
 return {open:openContextAssistant,get:()=>({state,opened,rendered,input,pendingFiles}),setBusy:x=>busy=x,setAllowed:x=>allowed=x};`)();
}
test("new problem opens same panel with isolated context, same problem retains conversation",()=>{
 const f=fixture();f.open({title:"Problem 1",context:"Solve x+1=2"});
 const s=f.get();assert.equal(s.opened,1);assert.equal(s.state.context,"Solve x+1=2");assert.equal(s.state.threadId,null);assert.deepEqual(s.state.messages,[]);assert.equal(s.input.value,"");
 s.state.threadId="saved";s.state.messages.push({text:"follow-up"});
 f.open({title:"Problem 1",context:"Solve x+1=2"});assert.equal(f.get().state.threadId,"saved");assert.equal(f.get().state.messages.length,1);
 f.open({title:"Problem 2",context:"Solve y=3"});assert.equal(f.get().state.threadId,null);assert.equal(f.get().state.context,"Solve y=3");
});
test("pending request cannot switch context and unauthorized caller cannot open",()=>{
 const f=fixture();f.setAllowed(false);f.open({context:"new"});assert.equal(f.get().opened,0);
 f.setAllowed(true);f.setBusy(true);f.open({context:"new"});assert.equal(f.get().state.context,"");assert.equal(f.get().state.threadId,"old");
});
test("context is included in the paid request and problem entry points omit answer keys",()=>{
 assert.match(source,/payload\.context=state\.context/);
 const problems=read("js/pages/problems.js"), results=read("js/pages/results.js");
 assert.match(problems,/canUseMimoTeacherChat\(session\)/);assert.match(results,/canUseMimoTeacherChat\(session\)/);
 const segment=results.split("const visible = [")[1].split("].filter(Boolean)")[0];
 assert.match(segment,/Statement:/);assert.doesNotMatch(segment,/item\.solution|item\.grade|item\.answer/);
});
