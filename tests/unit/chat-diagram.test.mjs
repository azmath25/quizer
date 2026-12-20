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
import {simpleDrawing,drawingFollowup,diagramReply} from "../../js/components/chat-diagram.js";
test("external tangency is exact for default and random radii",()=>{
  const prompt="iki toxunan çevrə çək";
  assert.equal(drawingFollowup("random",[{role:"user",content:prompt},{role:"assistant",content:"Which radii?"}]),prompt);
  assert.equal(drawingFollowup("random",[{role:"user",content:"hello"}]),"");
  for(const random of [false,true]){
    const d=simpleDrawing(prompt,random);
    const [a,b]=d.shapes;
    assert.equal(Math.hypot(a[1]-b[1],a[2]-b[2]),a[3]+b[3]);
    assert.deepEqual(diagramReply("Drawing:\n\x60\x60\x60json\n"+JSON.stringify(d)+"\n\x60\x60\x60"),d);
  }
  assert.equal(simpleDrawing("draw two tangent circles with radii 3 and 5"),null);
  assert.equal(simpleDrawing("iki daxildən toxunan çevrə çək"),null);
});
test("coordinate diagrams preserve radii, position, y orientation and separation",()=>{
  for(const prompt of ["mərkəzləri 1,1 və 5,6 olan və radiuskarl 2 və 3 olan iki çevrə çək",
    "mərkəzləri 1,1 və 5,6 olan radiusları isə 2 və 3 olan iki çevrə çək",
    "draw two circles with centers (1,1) and (5,6) and radii 2 and 3"]){
    const [a,b]=simpleDrawing(prompt).shapes;
    assert.equal(a[3]/b[3],2/3);
    assert.equal(b[1]-a[1],4*a[3]/2);
    assert.equal(a[2]-b[2],5*a[3]/2);
    assert.ok(Math.hypot(a[1]-b[1],a[2]-b[2])>a[3]+b[3]);
  }
  assert.equal(simpleDrawing("draw two circles with centers (1,1) and (5,6) and radii -2 and 3"),null);
});

test("Auto recognizes drawing requests across languages without overriding explicit commands",()=>{
  for(const prompt of ["ABCD düzbucaqlısını çək","Üçbucaq çəkə bilərsən?","iki paralel düz xətt çək",
    "Could you please plot y=x²?","Graph y=2x+1","/diagram ABC","iki cevre cek"])
    assert.ok(drawingRequest(prompt),prompt);
  for(const prompt of ["/chat draw a circle","/solve plot y=x","how can I draw a circle?",
    "do not draw a circle","ABCD düzbucaqlısına aid sual yarat","quiz 1 question 5"])
    assert.equal(drawingRequest(prompt),false,prompt);
  const prompt="Mərkəzləri (1,1) və (5,6), radiusları müvafiq olaraq 2 və 3 olan iki çevrə çək.";
  assert.ok(drawingRequest(prompt));
  assert.equal(simpleDrawing(prompt).shapes.filter(s=>s[0]==="circle").length,2);
});
