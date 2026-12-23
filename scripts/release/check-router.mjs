import {execFileSync} from "node:child_process";
import {readFileSync,readdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
import {createMimoClient} from "../../functions/src/mimo/client.js";
import {parseRoute,routeTurn} from "../../functions/src/mimo/route-turn.js";

const sha=value=>createHash("sha256").update(value).digest("hex");
const canonical=value=>Array.isArray(value)?value.map(canonical):
  value&&typeof value==="object"?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
export const digest=graph=>sha(JSON.stringify(canonical(graph)));
// Mimo WorkflowDefinition.model_dump(mode="json") for chat.route.v2.json.
const original="43ef072f7d791a458e878708491c908d1a773a800ccd9346c96d880c3268365b";
const workflow="qnext_chat_route";
const pins=process.env.QUIZER_MIMO_REVIEWED==="true"?
  JSON.parse(readFileSync(new URL("./reviewed-pins.json",import.meta.url),"utf8")):{[workflow]:[2,original]};
const [version,expected]=pins[workflow];
const requestId="release_router_"+expected.slice(0,32);
const probeKey="quizer-"+sha(JSON.stringify(["release_test",requestId]));
const isProbeReply=route=>route.action==="read"&&route.number===17&&route.title==="Algebra Practice"&&!route.source;

export async function checkRouter(client,keyHash){
  for(const [id,[revision,hash]] of Object.entries(pins)){
    const params=[keyHash,id,revision];
    const versions=await client.query(`
      SELECT v.graph_json FROM workflow_versions v
      JOIN workflows w ON w.id=v.workflow_id
      JOIN projects p ON p.owner_id=w.owner_id
      WHERE p.api_key_hash=$1 AND NOT p.revoked AND v.workflow_id=$2 AND v.version=$3
        AND EXISTS (SELECT 1 FROM project_permissions g WHERE g.project_id=p.id
          AND g.workflow_id=v.workflow_id AND g.version=v.version AND g.scope IN ('run','run_read'))
      LIMIT 2`,params);
    if(versions.rows.length!==1)return "missing version, unique publish or explicit grant for "+id;
    if(digest(versions.rows[0].graph_json)!==hash)return "unexpected published workflow "+id;
  }
  const params=[keyHash,workflow,version];
  // Only inspect a bounded set of router replies for this project. Never log content.
  const runs=await client.query(`
    SELECT r.idempotency_key,r.output_json->'exports'->>'reply' AS reply FROM runs r JOIN projects p ON p.id=r.project_id
    WHERE p.api_key_hash=$1 AND NOT p.revoked AND r.workflow_id=$2 AND r.version=$3
      AND r.status='completed' ORDER BY r.created_at DESC LIMIT 30`,params);
  for(const {reply,idempotency_key} of runs.rows){
    try{
      const route=parseRoute(reply,()=>{throw Error()});
      if(idempotency_key===probeKey ? isProbeReply(route) : route.action==="read"&&route.title.trim())return null;
    }catch{ /* Other routes are not evidence of a successful named read. */ }
  }
  return "missing successful named read in latest 30 completed Router v"+version+" runs";
}

function gcloud(project,...args){
  return execFileSync("gcloud",[...args,"--project",project],{encoding:"utf8",timeout:30000,
    stdio:["ignore","pipe","pipe"],env:{...process.env,CLOUDSDK_CORE_PROJECT:project,
      CLOUDSDK_BILLING_QUOTA_PROJECT:project,GOOGLE_CLOUD_QUOTA_PROJECT:project}}).trim();
}

// The opt-in smoke uses a synthetic catalogue, a stable idempotency key and
// the same allowlist as the live callable. It does not read any user quiz.
export async function smokeRouter(projectKey,fetchImpl=globalThis.fetch){
  const client=createMimoClient({origin:"https://mimo-execution-993130348924.europe-west1.run.app",
    projectKey,workflowId:workflow,version,costLimitUsd:0.003,timeoutMs:95000,fetchImpl});
  const title="Algebra Practice";
  let called=false;
  const route=await routeTurn(null,{message:"In Algebra Practice, what does the seventeenth question say? Please show its wording only.",requestId},
    async({data})=>{
      called=true;
      const result=await client.start({uid:"release_test",requestId,background:false,
        input:JSON.stringify({message:data.message,recent_history:[],authorized_context:data.context})});
      if(result.version!==version||result.status!=="completed")throw Error("Incomplete router test");
      return {reply:result.output?.exports?.reply};
    },()=>{throw Error("Invalid router output")},async()=>({
      linked_quiz:null,related_quizzes:[],quiz_candidates:[{title,question_count:20}],catalogue_partial:false}));
  if(!called||!isProbeReply(route))
    throw Error("Wrong router response");
}

// Called only by the reviewed release after the compatible worker is serving.
export async function publishReviewed(client,keyHash,dir){
  if(version!==3||Object.keys(pins).length!==18)throw Error("Unexpected workflow set");
  const graphs=readdirSync(dir).filter(f=>f.endsWith(".json")).sort().map(f=>{
    const graph=JSON.parse(readFileSync(dir+"/"+f,"utf8"));
    graph.edges=graph.edges.map(e=>({source_port:"out",target_port:"in",...e}));
    const pin=pins[graph.workflow_id];
    if(!pin||pin[0]!==graph.version||pin[1]!==digest(graph))throw Error("Workflow digest mismatch");
    return graph;
  });
  if(graphs.length!==18||new Set(graphs.map(g=>g.workflow_id)).size!==18)throw Error("Incomplete workflow set");
  await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
  try{
    for(const graph of graphs){
      const args=[graph.workflow_id,graph.version,keyHash];
      const prior=await client.query(`
        SELECT p.id FROM projects p JOIN workflows w ON p.owner_id=w.owner_id
        JOIN project_permissions g ON g.project_id=p.id AND g.workflow_id=w.id
        WHERE w.id=$1 AND g.version=$2::integer-1 AND g.scope='run'
        AND p.api_key_hash=$3 AND NOT p.revoked AND p.id='chat_test'
        FOR UPDATE OF w`,args);
      if(prior.rows.length!==1)throw Error("Missing prior run permission");
      const latest=await client.query("SELECT version,graph_json FROM workflow_versions WHERE workflow_id=$1 ORDER BY version DESC LIMIT 1",[args[0]]);
      const row=latest.rows[0];
      if(row?.version===graph.version-1){
        await client.query("INSERT INTO workflow_versions(id,workflow_id,version,graph_json,created_at) VALUES(gen_random_uuid(),$1,$2,$3,now())",
          [args[0],args[1],JSON.stringify(graph)]);
      }else if(row?.version!==graph.version||digest(row.graph_json)!==digest(graph)){
        throw Error("Conflicting publication");
      }
      await client.query(`INSERT INTO project_permissions(id,project_id,workflow_id,version,scope)
        SELECT gen_random_uuid(),$1,$2,$3,'run' WHERE NOT EXISTS
        (SELECT 1 FROM project_permissions WHERE project_id=$1 AND workflow_id=$2 AND version=$3 AND scope IN ('run','run_read'))`,
        [prior.rows[0].id,args[0],args[1]]);
    }
    await client.query("COMMIT");
  }catch(error){
    await client.query("ROLLBACK");
    throw error;
  }
  console.log("REVIEWED_PUBLICATION_PASS 18");
}

// Explicit release only. Never replace a published graph or modify the existing
// quiz.audit chat binding, which remains pinned to v2.
export function checkQuizReviewPin(){
  const graph=JSON.parse(readFileSync(new URL("./quiz-review-v3.json",import.meta.url),"utf8"));
  const expected="bd75f551883b9a7cab60235f96e36b506b8a5df2e606a97494fe7185e222bcb4";
  if(digest(graph)!==expected)throw Error("Review graph changed");
  return graph;
}

export async function publishQuizReview(client,keyHash){
  const graph=checkQuizReviewPin();
  const expected=digest(graph);
  await client.query("BEGIN");
  try{
    const id=graph.workflow_id;
    const prior=await client.query(`
      SELECT v.graph_json FROM workflow_versions v JOIN workflows w ON w.id=v.workflow_id
      JOIN projects p ON p.owner_id=w.owner_id
      WHERE p.id='chat_test' AND p.api_key_hash=$1 AND NOT p.revoked AND w.id=$2 AND v.version=2
        AND EXISTS (SELECT 1 FROM project_permissions g WHERE g.project_id=p.id
          AND g.workflow_id=w.id AND g.version=2 AND g.scope IN ('run','run_read'))
        AND EXISTS (SELECT 1 FROM models WHERE id='gemini_test' AND enabled
          AND remote_model_id='gemini-3.8-flash' AND capabilities->>'image_understanding'='true')
      FOR UPDATE OF w`,[keyHash,id]);
    if(prior.rows.length!==1||digest(prior.rows[0].graph_json)!=="4a024cea6310f2aa850b054940b4bf0aac53d36fe5a4216b5f53278092613d6f")
      throw Error("Unexpected base graph, grant or model");
    const latest=await client.query("SELECT version,graph_json FROM workflow_versions WHERE workflow_id=$1 ORDER BY version DESC LIMIT 1",[id]);
    const row=latest.rows[0];
    if(row?.version===2){
      await client.query("INSERT INTO workflow_versions(id,workflow_id,version,graph_json,created_at) VALUES(gen_random_uuid(),$1,3,$2,now())",[id,JSON.stringify(graph)]);
    }else if(row?.version!==3||digest(row.graph_json)!==expected)throw Error("Conflicting publication");
    await client.query(`INSERT INTO project_permissions(id,project_id,workflow_id,version,scope)
      SELECT gen_random_uuid(),'chat_test',$1,3,'run' WHERE NOT EXISTS
        (SELECT 1 FROM project_permissions WHERE project_id='chat_test' AND workflow_id=$1 AND version=3 AND scope IN ('run','run_read'))`,[id]);
    await client.query("COMMIT");
    console.log("QUIZ_REVIEW_V3_PUBLISHED");
  }catch(error){
    await client.query("ROLLBACK");
    throw error;
  }
}

async function verify(){
  const project="mimo-backend-513412";
  const service=JSON.parse(gcloud(project,"run","services","describe","mimo-execution","--region","europe-west1","--format=json"));
  if(process.argv[2]==="--publish-reviewed"){
    const pin=process.env.REVIEWED_MIMO_SHA;
    if(!/^[0-9a-f]{40}$/.test(pin||"")||
       !service.spec.template.spec.containers[0].image.endsWith("/mimo-quizer-simple:"+pin.slice(0,12)))
      return "Mimo execution revision mismatch";
  }
  const ref=service.spec.template.spec.containers[0].env.find(x=>x.name==="DATABASE_URL")?.valueFrom?.secretKeyRef;
  if(!/^[\w-]+$/.test(ref?.name||"")||!/^(latest|\d+)$/.test(ref?.key||""))return "missing Mimo database secret binding";
  const secret=(project,name,version)=>gcloud(project,"secrets","versions","access",version,"--secret",name);
  const url=new URL(secret(project,ref.name,ref.key).replace(/^postgresql\+psycopg:/,"postgresql:"));
  if(url.protocol!=="postgresql:"||!url.hostname.endsWith(".neon.tech")||!url.password)return "unexpected database endpoint";
  const key=secret("sat-quiz-fd317","QUIZER_MIMO_PROJECT_KEY","latest");
  const keyHash=sha(key);
  const {Client}=createRequire(new URL("../../functions/package.json",import.meta.url))("pg");
  const client=new Client({host:url.hostname,port:Number(url.port||5432),user:decodeURIComponent(url.username),
    password:decodeURIComponent(url.password),database:decodeURIComponent(url.pathname.slice(1)),ssl:{rejectUnauthorized:true},
    connectionTimeoutMillis:15000,statement_timeout:10000,query_timeout:12000});
  try{
    await client.connect();
    if(process.argv[2]==="--publish-quiz-review"){
      await publishQuizReview(client,keyHash);
      return null;
    }
    if(process.argv[2]==="--publish-reviewed"){
      await publishReviewed(client,keyHash,"private/design/quizer_next/revisions/review-20261222");
      return null;
    }
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const issue=await checkRouter(client,keyHash);
    if(!issue?.startsWith("missing successful named read")||process.argv[2]!=="--smoke")return issue;
    await client.query("ROLLBACK");
    console.log("Testing Router v"+version+" once with synthetic input, hard cap USD 0.003");
    try{await smokeRouter(key);}
    catch(error){
      const label=/^MIMO_[A-Z_]+$/.test(error?.code||"")?error.code:"invalid or incomplete reply";
      return "Router test failed ("+label+"). Inspect the existing run before retrying.";
    }
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    return await checkRouter(client,keyHash);
  }finally{await client.end();}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const mode=process.argv[2];
  if(mode==="--check-quiz-review-pin"){
    // Offline release check. Live publication and grants are verified separately.
    const graph=checkQuizReviewPin();
    console.log("LOCAL_REVIEW_PIN_PASS",graph.workflow_id,graph.version);
  }else{
    const label=mode==="--publish-quiz-review"?"Quiz review v3 publication":"Router v"+version;
    const issue=await verify().catch(error=>{
      // Never print gcloud stderr, credential values, connection strings or queries.
      if(mode==="--publish-quiz-review"){
        if(["Review graph changed","Unexpected base graph, grant or model","Conflicting publication"].includes(error.message))
          return error.message;
        if(error.cmd?.startsWith("gcloud "))return "Cloud Run or Secret Manager lookup failed";
        if(/^(?:[0-9A-Z]{5}|E[A-Z_]{4,24})$/.test(error.code||""))return "database check failed ("+error.code+")";
      }
      return "could not verify Mimo configuration or database access";
    });
    if(issue){console.error("STOP "+label+" — "+issue);process.exitCode=1;}
    else if(!["--publish-reviewed","--publish-quiz-review"].includes(mode))console.log("ROUTER_V"+version+"_PASS");
  }
}
