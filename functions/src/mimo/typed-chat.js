import {MAX_REPLY_CHARS} from "./reply-limit.js";
/** Server-owned graph for one teacher turn. The browser never supplies a graph or grant. */
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const flow="quizer_teacher_turn";
const port=(block_id,port_id,direction)=>({
  schema:"mimo.port.v1",block_id,port_id,direction,types:["text"],cardinality:"one",required:true,
});

export function turnRequest(cfg,input){
  return {
    max_runs:1,per_run_microusd:Math.floor(cfg.costLimitUsd*1e6),
    items:[{group_id:"turn",values:{prompt:input}}],
    definition:{
      schema:"mimo.workflow.v2",workflow_id:flow,workflow_version:1,title:"Quizer teacher turn",
      execution_mode:"sequential",default_max_active:1,
      blocks:[
        {block_id:"source",display_name:"Authorized context",block_type:"input",config:{},
          ports:[port("source","prompt","output")]},
        {block_id:"chat",display_name:"Teacher assistant",block_type:"worker",
          config:{workflow_id:cfg.workflowId,version:cfg.version},
          ports:[port("chat","prompt","input"),port("chat","reply","output")]},
      ],
      connections:[{schema:"mimo.connection.v1",edge_id:"send",source_block_id:"source",
        source_port_id:"prompt",target_block_id:"chat",target_port_id:"prompt",
        delivery:"each",streaming:"item",on_error:"stop_dependents",max_active:1}],
      exports:[{name:"reply",source_block_id:"chat",source_port_id:"reply",delivery:"single_item"}],
    },
  };
}

export function typedChat(cfg,request,invalid){
  function receipt(job,id){
    if(typeof job?.job_id!=="string"||!uuid.test(job.job_id)||(id&&job.job_id!==id)||
       job.workflow_id!==flow||job.workflow_version!==1||job.max_runs!==1||
       job.per_run_microusd!==Math.floor(cfg.costLimitUsd*1e6)||
       !["queued","running","review","attention","completed","cancelled"].includes(job.status))invalid();
    return {runId:job.job_id,status:job.status==="review"?"waiting_for_review":job.status,
      output:null,version:cfg.version,transport:"typed-v2"};
  }
  const url=id=>"/v2/jobs/"+id;
  return {
    async start(input,idempotencyKey){
      const job=await request("POST","/v2/jobs",{body:turnRequest(cfg,input),idempotencyKey});
      return receipt(job);
    },
    async cancel(id){
      return receipt(await request("POST",url(id)+"/cancel"),id);
    },
    async read(id){
      const job=await request("GET",url(id));
      const result=receipt(job,id);
      if(result.status!=="completed")return result;
      const ref=job.exports?.reply;
      if(ref?.group_id!=="turn"||ref.port_id!=="reply"||ref.state!=="ready"||
         typeof ref.revision_id!=="string"||typeof ref.output_id!=="string"||
         !uuid.test(ref.revision_id)||!uuid.test(ref.output_id))invalid();
      const revision=Object.hasOwn(job,"inline_revision")?job.inline_revision:
        await request("GET",url(id)+"/revisions/"+ref.revision_id);
      const out=revision?.outputs?.reply;
      if(revision?.state!=="ready"||out?.schema!=="mimo.output.v1"||out.status!=="ready"||
         out.type!=="text"||out.producer?.block_id!=="chat"||out.producer.port_id!=="reply"||
         out.item?.group_id!=="turn"||out.execution?.batch_id!==id||
         out.execution?.task_id!==ref.revision_id||out.revision?.revision_id!==ref.revision_id||
         out.output_id!==ref.output_id||out.validation?.schema_valid!==true||
         out.quality?.needs_review!==false||typeof out.data?.text!=="string"||
         !out.data.text.trim()||out.data.text.length>MAX_REPLY_CHARS)invalid();
      const usageRunId=out.execution.run_id;
      return {...result,...(typeof usageRunId==="string"&&uuid.test(usageRunId)?{usageRunId}:{}),
        output:{exports:{reply:out.data.text}}};
    },
  };
}
