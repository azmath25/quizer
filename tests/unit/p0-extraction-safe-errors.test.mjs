import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {safeMimoRunDiagnostic,SAFE_RUN_CODES} from "../../functions/src/mimo/run-diagnostics.js";

const read=path=>readFileSync(new URL("../../"+path,import.meta.url),"utf8");

test("only allowlisted upstream HTTP status is exposed",()=>{
  const raw={
    error_code:"provider_rate_limited",
    upstream_http_status:429,
    error:"API secret ABC; private document",
    request_headers:{"Authorization":"Bearer TOPSECRET"},
  };
  assert.deepEqual(safeMimoRunDiagnostic(raw),{
    diagnosticCode:"provider_rate_limited",
    diagnosticHttpStatus:429,
  });
  assert.equal(JSON.stringify(safeMimoRunDiagnostic(raw)).includes("TOPSECRET"),false);
  assert.ok(Object.hasOwn(SAFE_RUN_CODES,"provider_rate_limited"));
});

test("malicious or unexpected error body is suppressed",()=>{
  for(const bad of ["__proto__","constructor","invalid","MIMO_UPSTREAM_UNKNOWN"]){
    assert.deepEqual(safeMimoRunDiagnostic({
      error_code:bad,upstream_http_status:400,raw:"private PDF text",
    }),{});
  }
  assert.deepEqual(safeMimoRunDiagnostic({error_code:"provider_invalid_request",
    upstream_http_status:200}),{diagnosticCode:"provider_invalid_request"});
  assert.deepEqual(safeMimoRunDiagnostic(null),{});
});

test("both Quizer extraction status paths expose only sanitized diagnosis",()=>{
  const single=read("functions/src/mimo/extraction.js");
  const batch=read("functions/src/mimo/batch.js");
  const frontend=read("js/pages/ai-studio.js");
  const desk=read("js/pages/documents.js");
  const client=read("js/services/mimo-extraction.js");
  assert.match(single,/safeMimoRunDiagnostic\(run\.output\)/);
  assert.match(batch,/safeMimoRunDiagnostic\(run\.output\)/);
  assert.match(batch,/diagnosticCode:p\.diagnosticCode/);
  assert.match(frontend,/describeExtractionFailure\(result\)/);
  assert.match(frontend,/describeExtractionFailure\(page\)/);
  assert.match(frontend,/page\.state==="failed"\|\|page\.state==="attention"/);
  assert.match(desk,/status\.state==="failed"\|\|status\.state==="attention"/);
  assert.match(desk,/describeExtractionFailure\(status\)/);
  assert.match(client,/MIMO_RUN_FAILED is fallback only|MIMO_RUN_FAILED as fallback only/);
});

test("failed pages prefer allowlisted diagnostic plus HTTP; MIMO_RUN_FAILED is fallback only",()=>{
  const client=read("js/services/mimo-extraction.js");
  const start=client.indexOf("export function describeMimoRunFailure");
  const fallback=client.indexOf("export function describeExtractionFailure");
  const fn=client.slice(start,fallback+900);
  assert.match(fn,/diagnosticCode/);
  assert.match(fn,/diagnosticHttpStatus/);
  assert.match(fn,/HTTP /);
  assert.match(fn,/error\|\|""\)==="MIMO_RUN_FAILED"/);
  assert.match(fn,/do not automatically retry/);
  assert.doesNotMatch(fn,/postgres:\/\//);
  assert.doesNotMatch(fn,/Bearer /);
  const frontend=read("js/pages/ai-studio.js");
  assert.match(frontend,/describeExtractionFailure\(result\)/);
  assert.match(frontend,/page\.state==="failed"\|\|page\.state==="attention"/);
  assert.doesNotMatch(frontend,/Attention: "\+result\.error[\s\S]{0,80}describeExtractionFailure/);
});
