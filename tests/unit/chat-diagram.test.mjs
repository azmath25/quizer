import test from "node:test";
import assert from "node:assert/strict";
import {parseDiagram} from "../../js/components/chat-diagram.js";
const shape=["circle",400,250,150];
const sample=(shapes,caption="Radius OA")=>JSON.stringify({schema:"quizer.diagram.v1",caption,shapes});
test("visual replies accept bounded geometry and plain labels only",()=>{
  const example=sample([shape,["line",400,250,550,250],["label",380,260,"O"]]);
  assert.deepEqual(parseDiagram(example),JSON.parse(example));
  for(const bad of [[],[["label",0,0,"O"]],[["line",1,1,1,1]],[["line",0,0,801,500]],
    [["circle",1,1,2]],[["path",1,1,"M 0 0"]],[shape,["label",2,3,"<img>"]],Array(101).fill(shape)])
    assert.equal(parseDiagram(sample(bad)),null);
  assert.equal(parseDiagram(sample([shape],"<script>")),null);
  assert.equal(parseDiagram("An ordinary answer."),null);
});
import {drawingRequest} from "../../js/components/chat-diagram.js";
test("recognize descriptions without intercepting quiz lookup, solving or explanation",()=>{
  for(const prompt of ["ABC üçbucağını çək","İki çevrə çək","bu təsvirə uyğun şəkil yarat","draw a square","/draw ABC","TikZ ilə prizma qur"])
    assert.equal(drawingRequest(prompt),true,prompt);
  for(const prompt of ["general functions problem 5","bu şəklə uyğun sual yarat","explain how to draw a circle","şəkil çəkmə","çevrə nədir?"])
    assert.equal(drawingRequest(prompt),false,prompt);
});
