// Only bounded coordinate strokes are accepted as a handwritten answer.
const ALPHABET="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export function isHandwrittenAnswer(value){
  if(typeof value!=="string"||!value.startsWith("ink:v1:")||value.length>10000)return false;
  const payload=value.slice(7);
  if(!payload||!/^[A-Za-z0-9_.-]+$/.test(payload))return false;
  for(const stroke of payload.split(".")){
    if(!stroke.length||stroke.length%4)return false;
    for(let i=0;i<stroke.length;i+=4){
      const x=ALPHABET.indexOf(stroke[i])*64+ALPHABET.indexOf(stroke[i+1]);
      const y=ALPHABET.indexOf(stroke[i+2])*64+ALPHABET.indexOf(stroke[i+3]);
      if(x<0||x>1000||y<0||y>600)return false;
    }
  }
  return true;
}
