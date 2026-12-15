import {latexDiagnostics} from "../../shared/latex-quality.js";

const clean=x=>String(x??"").replace(/\s+/g," ").trim();
const options=q=>q.options.map(o=>[o.label,clean(o.latex)]);
const same=(a,b)=>JSON.stringify(options(a))===JSON.stringify(options(b));
const bad=q=>[q.statement_latex,...q.options.map(o=>o.latex),q.answer||""].some(x=>latexDiagnostics(x).length);

// Compare two independently produced candidates before accepting a correction.
export function compareCandidates(first,verified){
  const questions=verified.questions.map((q,i)=>{
    const prev=first.questions[i],reasons=[];
    if(prev.answer!==q.answer)reasons.push("Answer differs between extraction and verification.");
    if(prev.has_figure!==q.has_figure||clean(prev.figure_description)!==clean(q.figure_description))
      reasons.push("Diagram differs between extraction and verification.");
    if(!same(prev,q)||prev.question_type!==q.question_type)reasons.push("Check changed answer choices or question type.");
    if(clean(prev.statement_latex)!==clean(q.statement_latex))reasons.push("Check corrected question text and formulas against the source.");
    if(q.options.length!==new Set(options(q).map(x=>x[1])).size)reasons.push("Duplicate answer choices.");
    if(bad(q))reasons.push("Check LaTeX delimiters and commands.");
    const combined=[...new Set([...(prev.review_reasons||[]),...(q.review_reasons||[]),...reasons])];
    const spans=[...new Map([...(prev.uncertain_spans||[]),...(q.uncertain_spans||[])]
      .map(s=>[JSON.stringify([s.text,s.reason]),s])).values()];
    if(!combined.length&&!spans.length&&!prev.review_required&&!q.review_required)return q;
    if(!combined.length)combined.push("Unresolved source uncertainty. Compare this question with the original.");
    const base=(prev.has_figure&&!q.has_figure)||(bad(q)&&!bad(prev))?prev:q;
    return {...base,review_required:true,review_reasons:combined.slice(0,20),uncertain_spans:spans.slice(0,30)};
  });
  return {...verified,questions,...(first.quality_status==="review_required"||questions.some(q=>q.review_required)?{quality_status:"review_required"}:{})};
}

// Work on private copies only. Never infer a join from repeated numbers alone.
export function reconcile(rows,review){
  const copies=rows.map(row=>({...row,page:{...row.page,questions:[...row.page.questions]}}));
  for(let i=1;i<copies.length;i++){
    const left=copies[i-1].page,right=copies[i].page,a=left.questions.at(-1),b=right.questions[0];
    if(a?.continuation!=="continues_next_page")continue;
    if(!b||b.continuation!=="continued_from_previous_page"||b.printed_number!==a.printed_number||
       a.has_figure||b.has_figure||a.question_type!==b.question_type||!same(a,b)||
       left.source.document_id!==right.source.document_id||left.source.page_number+1!==right.source.page_number||
       (a.answer&&b.answer&&a.answer!==b.answer)||clean(a.statement_latex)===clean(b.statement_latex))review();
    left.questions[left.questions.length-1]={...a,statement_latex:a.statement_latex+"\n"+b.statement_latex,
      answer:a.answer??b.answer,continuation:"complete",review_required:true,
      review_reasons:["Joined pages "+left.source.page_number+" and "+right.source.page_number+". Check the boundary.",
        ...a.review_reasons,...b.review_reasons].slice(0,20),uncertain_spans:[...a.uncertain_spans,...b.uncertain_spans]};
    right.questions.shift();
    if(copies[i].figures)copies[i].figures=copies[i].figures.map(f=>({...f,question_index:f.question_index-1}));
  }
  return copies;
}
