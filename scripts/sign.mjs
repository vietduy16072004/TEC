import {generateKeyPairSync,createHash,sign,createPrivateKey,createPublicKey} from "node:crypto";
import {existsSync,mkdirSync,readFileSync,writeFileSync,copyFileSync} from "node:fs";
import {resolve} from "node:path";
const [channel="local",platform,artifact,version]=process.argv.slice(2);
if(!["local","production"].includes(channel))throw Error("Invalid channel");
const dir=resolve("infrastructure",channel);
mkdirSync(dir+"/updates",{recursive:true});
const path=channel==="local"?dir+"/sign.pem":process.env.TEC_SIGNING_KEY;
if(!path)throw Error("Supply TEC_SIGNING_KEY outside the repository");
if(channel==="local"&&!existsSync(path)){
 const key=generateKeyPairSync("ed25519").privateKey;
 writeFileSync(path,key.export({format:"pem",type:"pkcs8"}),{mode:0o600});
}
const key=createPrivateKey(readFileSync(path));
const pub=createPublicKey(key).export({format:"jwk"}).x;
if(!platform)console.log(pub);
else{
 if(!["windows","android"].includes(platform)||!version)throw Error("Specify platform, path and version");
 if(channel==="production"&&pub!==process.env.TEC_UPDATE_PUBLIC)throw Error("Unexpected production key");
 const data=readFileSync(artifact);
 const digest=createHash("sha256").update(data).digest("hex");
 const payload=JSON.stringify({channel,platform,version,digest,size:data.length});
 const signature=sign(null,Buffer.from(payload),key).toString("base64");
 copyFileSync(artifact,dir+"/updates/"+digest);
 writeFileSync(dir+"/updates/"+platform+".json",JSON.stringify({payload,signature}));
}
