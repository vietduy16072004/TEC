import { useState, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { visibleInLibrary } from "./libraryVisibility";
import { Library } from "lucide-react";
type Row = {
  flows?: string[][];
  name: string;
  reuse: boolean;
  steps: Record<string, string>;
};
import { LibraryIcon } from "./LibraryIcon";

import {profileFor,aliasKey,aliasEnabled,customAliases,saveAlias,removeAlias} from "./transcript";

function Controls({row,vi,connected,run,installed,changed}:{installed:string[];changed:()=>void;row:Row;vi:boolean;connected:boolean;run:(line:string,edit:boolean)=>void}){
  const profile=profileFor(row.name);
  const [,refresh]=useState(0);
  const t=(a:string,b:string)=>vi?a:b;
  const mobile=/Android/i.test(navigator.userAgent);
  const actions:[string,string,boolean?][]=[];
  if(profile){
    const name=profile.names[0];
    const label=profile.names.find(n=>n.toLowerCase()===row.name.toLowerCase())??name;
    actions.push([t("Mở","Open"),t("Mở ","Open ")+label]);
    if(!mobile)actions.push([t("Đóng","Close"),t("Đóng ","Close ")+label]);
    if(name==="Apexbolt Communications")actions[0]=[t("Mở AB","Open AB"),t("Mở AB","Open AB")];
    if(name==="Spotify")actions.push(
      [t("Mở playlist…","Open playlist…"),t("Mở playlist ","Open playlist "),true],
      [t("Phát playlist","Play playlist"),t("Phát playlist","Play playlist")],
      [t("Phát tiếp","Play"),t("Phát nhạc trên Spotify","Play on Spotify")],
      [t("Tạm dừng","Stop / Pause"),t("Tạm dừng trên Spotify","Stop on Spotify")],
      [t("Bài tiếp","Next"),t("Chuyển bài trên Spotify","Next on Spotify")],
      [t("Bài trước","Previous"),t("Bài trước trên Spotify","Previous on Spotify")],
      [t("Tua 5 giây","Forward 5s"),t("Tua 5 giây trên Spotify","Forward 5s on Spotify")],
      [t("Lùi 5 giây","Back 5s"),t("Lùi 5 giây trên Spotify","Back 5s on Spotify")]
    );
    if(name==="Google Chrome" && !mobile)actions.push(
      [t("Quản lý tiện ích","Manage extensions"),"Open Chrome extensions"],
      [t("Thêm tiện ích","Add extensions"),"Add Chrome extensions"]
    );
  }
  const learned=Object.keys(row.steps);
  const [phrase,type]=useState(""), [error,report]=useState("");
  const custom=customAliases(row.name);
  const aliases=[...(profile?.aliases??[]),...custom];
  function add(){
    try{
      const reason=saveAlias(row.name,phrase,installed);
      if(reason)return report(reason==="invalid"?t("Nhập tên gọi ngắn, không kèm lệnh mở.","Enter a short name without the launch command."):t("Tên này đã được dùng.","This name is already in use."));
      type("");report("");changed();
    }catch{report(t("Không thể lưu tên gọi.","Could not save this name."))}
  }
  const shortcut=profile?.names[0]==="Apexbolt Communications";
  const enabled=aliases.filter(aliasEnabled).length;
  const stats=[shortcut?"AB":"",actions.length?t(actions.length+" lệnh có sẵn",actions.length+" built-in commands"):"",
    learned.length?t(learned.length+" đã học",learned.length+" learned"):"",
    row.flows?.length?t(row.flows.length+" quy trình",row.flows.length+" workflows"):"",
    aliases.length?t(enabled+"/"+aliases.length+" cách gọi",enabled+"/"+aliases.length+" aliases"):""].filter(Boolean);

  return <details className="app-controls">
    <summary>{stats.join(" · ")||t("Thêm cách gọi","Add voice alias")}</summary>
    {actions.length>0 && <div className="saved">{actions.map(([label,line,edit])=>
      <button type="button" key={label} disabled={connected} title={line} onClick={()=>run(line,!!edit)}>{label}</button>)}</div>}
    {connected && actions.length>0 && <small>{t("Chọn thiết bị này để chạy lệnh.","Select this device to run commands.")}</small>}
    {learned.length>0 && <small>{t("Đã học","Learned")} · {learned.map((key,i)=>key.startsWith("ui:")?t("Thao tác UI ","UI action ")+(i+1):key).join(", ")}</small>}
    {aliases.length>0 && <>
      <small>{t("Cách gọi bằng giọng nói · Nhấn để bật hoặc tắt","Voice aliases · Tap to enable or disable")}</small>
      <div className="saved">{aliases.map(alias=><button type="button" key={alias} aria-pressed={aliasEnabled(alias)}
        onClick={()=>{localStorage.setItem(aliasKey(alias),aliasEnabled(alias)?"1":"0");refresh(n=>n+1)}}>{aliasEnabled(alias)?"✓ ":""}{alias}</button>)}</div>
    </>}
    <form className="alias-editor" onSubmit={e=>{e.preventDefault();add()}}>
      <label>{t("Cách gọi riêng","Custom voice alias")}
        <input maxLength={64} value={phrase} placeholder={t("Ví dụ: tin nhắn","e.g. my messages")} onChange={e=>{type(e.target.value);report("")}}/>
      </label>
      <button type="submit" disabled={!phrase.trim()}>{t("Thêm","Add")}</button>
    </form>
    {error && <small role="alert">{error}</small>}
    {custom.map(a=><div className="saved" key={a}>
      <small>{t("Mở ","Open ")+a}</small>
      <button type="button" onClick={()=>{removeAlias(row.name,a);changed()}}>{t("Xóa","Remove")}</button>
    </div>)}
  </details>;
}


type Icons=Record<string,string>;
let cached:Icons={};
let loading:Promise<Icons>|undefined;
let updated=0;
function loadIcons(){
  if(Date.now()-updated<120000)return Promise.resolve(cached);
  return loading??=invoke<Icons>("app_icons").then(result=>{
    if(result){cached=result;updated=Date.now()}
    return cached;
  }).catch(()=>cached).finally(()=>{loading=undefined});
}

export function AppLibrary({
  vi,
  replay, run, connected,
}: {
  vi: boolean;
  run:(line:string,edit:boolean)=>void;
  connected:boolean;
  replay: (name: string, goals: string[]) => void;
}) {
  const [icons, setIcons]=useState(cached);
  const [rows, set] = useState<Row[]>([]),
    [error, warn] = useState(false),
    [busy, wait] = useState(false);
  const [installed, apps] = useState<string[]>([]),
    [filter, search] = useState("");
  useEffect(() => {
    void invoke<string[]>("installed")
      .then((a) => apps(Array.isArray(a) ? a : []))
      .catch(() => apps([]));
  }, []);
  const known = new Set(rows.map((r) => r.name.toLowerCase()));
  const all: Row[] = [
    ...rows,
    ...Array.from(new Set(installed))
      .filter((name) => !known.has(name.toLowerCase()))
      .map((name) => ({ name, steps: {}, reuse: true })),
  ].filter(row => visibleInLibrary(row.name));
  async function load(row?: Row) {
    wait(true);
    warn(false);
    try {
      set(
        await invoke<Row[]>("library", {
          name: row?.name ?? null,
          reuse: row ? !row.reuse : null,
        }),
      );
    } catch {
      warn(true);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void loadIcons().then(setIcons);
    void load();
  }, []);
  return (
    <div className="skills panel">
      <div className="library-count">
        <Library size={19} />
        {vi?"Tổng số mục":"Total entries"}
        <small>{all.length}</small>
      </div>
      <p>
        {vi
          ? "Bật để ưu tiên dùng lại thao tác. Khi tắt, TEC phân tích lại và vẫn cập nhật mẫu sau mỗi lần thành công."
          : "Enable reuse to try saved controls first. When off, TEC scans again and still updates successful actions."}
      </p>
      {error ? (
        <p role="alert">
          {vi
            ? "Không đọc hoặc lưu được thư viện."
            : "Unable to read or save the library."}
        </p>
      ) : !all.length && !busy ? (
        <p>
          {vi
            ? "Thử “Trên github.com, nhấn Issues” hoặc “Trong Notepad, nhấn File”."
            : "Try “On github.com, click Issues” or “In Notepad, click File”."}
        </p>
      ) : null}
      <input
        type="search"
        value={filter}
        placeholder={
          vi ? "Tìm ứng dụng hoặc tên miền" : "Search apps or domains"
        }
        onChange={(e) => search(e.target.value)}
      />
      {[true, false].map((site) => {
        const group = all.filter(
          (row) =>
            row.name.startsWith("https://") === site &&
            [row.name,...customAliases(row.name),...(profileFor(row.name)?.aliases??[]),...(profileFor(row.name)?.names[0]==="Apexbolt Communications"?["AB"]:[])].some(s=>s.toLowerCase().includes(filter.trim().toLowerCase())),
        );
        return (
          <section key={String(site)}>
            <h4>
              {site ? "Website" : vi ? "Ứng dụng" : "Apps"} · {group.length}
            </h4>
            {site && !group.length && (
              <p>{vi ? "Chưa có website phù hợp." : "No matching websites."}</p>
            )}
            {group.map((row) => {
              return (
                <div key={row.name}>
                  <LibraryIcon name={row.name} icon={Object.hasOwn(icons,row.name)?icons[row.name]:undefined}/>
                  <span>
                    {site ? row.name.slice(8) : row.name}
                    <Controls installed={installed} changed={()=>set(rows=>[...rows])} row={row} vi={vi} connected={connected} run={run}/>
                    {row.flows?.map((flow) => (
                      <div className="saved" key={JSON.stringify(flow)}>
                        <button
                          disabled={busy || !row.reuse}
                          onClick={() => replay(row.name, flow)}
                        >
                          {flow.join(" → ")}
                        </button>
                        <button
                          aria-label={vi ? "Quên quy trình" : "Forget workflow"}
                          disabled={busy}
                          onClick={async () => {
                            try {
                              await invoke("workflow", {
                                name: row.name,
                                steps: flow,
                                remove: true,
                              });
                              await load();
                            } catch {
                              warn(true);
                            }
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-label={row.name}
                    aria-checked={row.reuse}
                    disabled={busy}
                    className="toggle"
                    onClick={() => load(row)}
                  >
                    <i />
                  </button>
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
