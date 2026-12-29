import {useState} from "react";
import {Captions, Mail, Map as MapIcon, Search, CirclePlay, Clapperboard, Globe} from "lucide-react";
import logos from "./libraryLogos.json";

const aliases:Record<string,string>={
  vlc:"vlcmediaplayer",chrome:"googlechrome",edge:"microsoftedge",mozillafirefox:"firefox",
  chatgpt:"openai",claude:"anthropic",bing:"microsoftbing",excel:"microsoftexcel",
  word:"microsoftword",powerpoint:"microsoftpowerpoint",outlook:"microsoftoutlook",
  onedrive:"microsoftonedrive",onenote:"microsoftonenote",teams:"microsoftteams",
  vscode:"visualstudiocode",githubdesktop:"github",dockerdesktop:"docker",twitter:"x"
};
const domains: Record<string,string> = {
  "music.youtube.com":"youtubemusic","mail.google.com":"gmail","drive.google.com":"googledrive",
  "maps.google.com":"googlemaps","docs.google.com":"googledocs","meet.google.com":"googlemeet",
  "calendar.google.com":"googlecalendar","translate.google.com":"googletranslate","photos.google.com":"googlephotos",
  "gemini.google.com":"googlegemini","youtu.be":"youtube","t.me":"telegram","notion.so":"notion",
  "x.com":"x","github.com":"github","en.wikipedia.org":"wikipedia","vi.wikipedia.org":"wikipedia",
  "wikipedia.org":"wikipedia","telegram.org":"telegram","discord.gg":"discord","perplexity.ai":"perplexity",
  "zoom.us":"zoom","twitch.tv":"twitch","npmjs.com":"npm","zalo.me":"zalo","zalo.vn":"zalo",
  "vercel.com":"vercel","open.spotify.com":"spotify","web.whatsapp.com":"whatsapp",
  "play.google.com":"googleplay","web.telegram.org":"telegram","chat.zalo.me":"zalo","shopee.vn":"shopee"
};
const fallback = new Map([["livecaptions",Captions],["magnifier",Search],["mail",Mail],["maps",MapIcon],
  ["mediaplayer",CirclePlay],["microsoftclipchamp",Clapperboard]]);
export function LibraryIcon({name,icon}:{name:string;icon?:string}){
  const [failed,fail]=useState("");
  const site=name.startsWith("https://");
  let key=name.toLowerCase().replace(/[^a-z0-9]/g,"");
  let label=name;
  if(site){
    try {
      label=new URL(name).hostname.replace(/^www\./,"");
      key=domains[label]??label.match(/^([a-z0-9]+)\.com$/)?.[1]??"";
    } catch {key=""}
  }
  const slug=Object.hasOwn(aliases,key)?aliases[key]:key;
  const bundled=key==="apexboltcommunications" || key==="apexboltcommunication"?"/apps/apexbolt.png":logos.includes(slug)?"/apps/"+slug+".svg":"";
  // Windows can return a generic launcher icon for these shortcuts.
  const preferBundled=bundled==="/apps/apexbolt.png" || bundled==="/apps/discord.svg";
  const native=icon && !preferBundled?"data:image/png;base64,"+icon:"";
  const src=native && failed!=="native"?native:bundled;
  if(src && failed!=="bundle")return <img className={src===native?"native-icon":"brand-icon"} src={src}
    width={32} height={32} alt="" onError={()=>fail(src===native?"native":"bundle")}/>;
  const SymbolIcon=site?Globe:fallback.get(key);
  const hue=Array.from(label).reduce((h,c)=>(h*31+c.charCodeAt(0))%360,0);
  return <i className="library-badge" aria-hidden="true" style={{background:"linear-gradient(135deg,hsl("+hue+" 62% 46%),hsl("+(hue+35)+" 65% 32%))"}}>
    {SymbolIcon?<SymbolIcon size={19}/>:Array.from(label.trim())[0]?.toUpperCase()}
  </i>;
}
