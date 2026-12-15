import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
import {parseRoute} from "../../functions/src/mimo/route-turn.js";

const sha=value=>createHash("sha256").update(value).digest("hex");
const canonical=value=>Array.isArray(value)?value.map(canonical):
  value&&typeof value==="object"?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
export const digest=graph=>sha(JSON.stringify(canonical(graph)));
// Mimo WorkflowDefinition.model_dump(mode="json") for chat.route.v2.json.
const expected="43ef072f7d791a458e878708491c908d1a773a800ccd9346c96d880c3268365b";
const workflow="qnext_chat_route";

export async function checkRouter(client,keyHash){
  const params=[keyHash,workflow,2];
  const versions=await client.query(`
    SELECT v.graph_json FROM workflow_versions v
    JOIN workflows w ON w.id=v.workflow_id
    JOIN projects p ON p.owner_id=w.owner_id
    WHERE p.api_key_hash=$1 AND NOT p.revoked AND v.workflow_id=$2 AND v.version=$3
      AND EXISTS (SELECT 1 FROM project_permissions g WHERE g.project_id=p.id
        AND g.workflow_id=v.workflow_id AND g.version=v.version AND g.scope IN ('run','run_read'))
    LIMIT 2`,params);
  if(versions.rows.length!==1)return "missing version, unique publish or explicit grant";
  if(digest(versions.rows[0].graph_json)!==expected)return "unexpected published workflow";
  // Only inspect a bounded set of router replies for this project. Never log content.
  const runs=await client.query(`
    SELECT r.output_json->'exports'->>'reply' AS reply FROM runs r JOIN projects p ON p.id=r.project_id
    WHERE p.api_key_hash=$1 AND NOT p.revoked AND r.workflow_id=$2 AND r.version=$3
      AND r.status='completed' ORDER BY r.created_at DESC LIMIT 30`,params);
  for(const {reply} of runs.rows){
    try{
      const route=parseRoute(reply,()=>{throw Error()});
      if(route.action==="read"&&route.title.trim())return null;
    }catch{ /* Other routes are not evidence of a successful named read. */ }
  }
  return "missing successful named read in latest 30 completed Router v2 runs";
}

function gcloud(project,...args){
  return execFileSync("gcloud",[...args,"--project",project],{encoding:"utf8",timeout:30000,
    stdio:["ignore","pipe","pipe"],env:{...process.env,CLOUDSDK_CORE_PROJECT:project,
      CLOUDSDK_BILLING_QUOTA_PROJECT:project,GOOGLE_CLOUD_QUOTA_PROJECT:project}}).trim();
}

async function verify(){
  const project="mimo-backend-513412";
  const service=JSON.parse(gcloud(project,"run","services","describe","mimo-execution","--region","europe-west1","--format=json"));
  const ref=service.spec.template.spec.containers[0].env.find(x=>x.name==="DATABASE_URL")?.valueFrom?.secretKeyRef;
  if(!/^[\w-]+$/.test(ref?.name||"")||!/^(latest|\d+)$/.test(ref?.key||""))return "missing Mimo database secret binding";
  const secret=(project,name,version)=>gcloud(project,"secrets","versions","access",version,"--secret",name);
  const url=new URL(secret(project,ref.name,ref.key).replace(/^postgresql\+psycopg:/,"postgresql:"));
  if(url.protocol!=="postgresql:"||!url.hostname.endsWith(".neon.tech")||!url.password)return "unexpected database endpoint";
  const keyHash=sha(secret("sat-quiz-fd317","QUIZER_MIMO_PROJECT_KEY","latest"));
  const {Client}=createRequire(new URL("../../functions/package.json",import.meta.url))("pg");
  const client=new Client({host:url.hostname,port:Number(url.port||5432),user:decodeURIComponent(url.username),
    password:decodeURIComponent(url.password),database:decodeURIComponent(url.pathname.slice(1)),ssl:{rejectUnauthorized:true},
    connectionTimeoutMillis:15000,statement_timeout:10000,query_timeout:12000});
  try{
    await client.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    return await checkRouter(client,keyHash);
  }finally{await client.end();}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const issue=await verify().catch(()=>"could not verify Mimo configuration or database access");
  if(issue){console.error("STOP Router v2 — "+issue);process.exitCode=1;}
  else console.log("ROUTER_V2_PASS");
}
