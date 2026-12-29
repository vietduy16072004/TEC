import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

type Device = {id:string,name:string,origin:string,connected:boolean,paused:boolean,automation:boolean};
export const devices=(op="status",id?:string)=>invoke<Device[]>("browser_manage",{op,id});
export function BrowserSettings({vi}:{vi:boolean}){
 const [list,set]=useState<Device[]>([]),[code,show]=useState(""),[error,fail]=useState(false);
 const t=(a:string,b:string)=>vi?a:b;
 function refresh(op="status",id?:string){
   devices(op,id).then(rows=>{set(rows);fail(false)}).catch(()=>fail(true));
 }
 useEffect(()=>{refresh();const timer=setInterval(()=>refresh(),2000);return ()=>clearInterval(timer)},[]);
 useEffect(()=>{if(code){const timer=setTimeout(()=>show(""),120000);return ()=>clearTimeout(timer)}},[code]);
 useEffect(()=>{show("")},[list.length]);
 return <>
 <h3>{t("Trình duyệt","Browser")} · Chrome / Edge</h3>
 <section className="panel">
 <div style={{flexWrap:"wrap"}}><span>{t("Tiện ích Chrome","Chrome extensions")}<small>{t("Chọn tiện ích trong Chrome Web Store và kiểm tra quyền trước khi thêm.","Choose an extension in the Chrome Web Store and review permissions before adding it.")}</small></span>
 {["chrome_store","chrome_extensions"].map((target,i)=><button key={target} onClick={()=>invoke("launch_local",{target,query:""}).catch(()=>fail(true))}>{i?t("Quản lý","Manage"):t("Thêm tiện ích","Add extensions")}</button>)}</div>
 <div><span>TEC Browser<small>{t("Dán mã một lần vào tiện ích rồi cấp quyền cho từng trang HTTPS. Mã hết hạn sau 2 phút.","Paste the code once in the extension, then allow individual HTTPS sites. Code expires in 2 minutes.")}</small>
 {error&&<small>{t("Không kết nối được dịch vụ trình duyệt.","Browser service unavailable.")}</small>}
 {code&&<input style={{width:"100%"}} readOnly onFocus={e=>e.target.select()} value={code}/>}</span>
 <button onClick={()=>invoke<string>("browser_session").then(show).catch(()=>fail(true))}>{t("Tạo mã","Create code")}</button></div>
 {list.map(d=><div key={d.id} style={{flexWrap:"wrap"}}><span>{d.name} · {d.id.slice(0,5)}<small>{d.connected?d.origin||t("Đã kết nối","Connected"):d.paused?t("Đã tạm ngắt","Paused"):t("Ngoại tuyến","Offline")}</small></span>
 <button onClick={()=>refresh("pause",d.id)}>{d.paused?t("Kết nối lại","Resume"):t("Tạm ngắt","Pause")}</button>
 <label>{t("Điều khiển","Automation")} <input type="checkbox" checked={d.automation} onChange={()=>refresh("automation",d.id)}/></label>
 <button onClick={()=>refresh("forget",d.id)}>{t("Quên","Forget")}</button></div>)}
 </section></>
}
