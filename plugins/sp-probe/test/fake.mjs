// 시험용 가짜 SharePoint. 실제 회사 서버의 권한 정책까지 흉내 내지는 않는다.
export const MY = "https://contoso-my.sharepoint.com/personal/haneul_contoso_com", SITE = "https://contoso.sharepoint.com/sites/power";
const json = (value, status = 200) => new Response(status === 204 ? null : JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const refuse = (status, message, code = "-2147024891, System.UnauthorizedAccessException") => json({ "odata.error": { code, message: { value: message } } }, status);

export function fakeSharePoint({ override, siteDriveError } = {}) {
  const log = [], files = new Map(), folders = new Set(), lists = new Map(), uploads = new Map();
  const documents = "/personal/haneul_contoso_com/Documents";
  files.set(`${documents}/설계 검토.docx`, Buffer.alloc(2048, 1)); files.set(`${documents}/효율 측정.xlsx`, Buffer.alloc(4096, 2));
  async function handle(input, init = {}) {
    const url = new URL(input), path = decodeURIComponent(url.pathname), method = init.method ?? "GET", verb = init.headers?.["X-HTTP-Method"] ?? method;
    const body = init.body === undefined ? null : Buffer.from(init.body), data = () => JSON.parse(body.toString());
    log.push({ url: url.href, path, method, verb, cookie: init.headers?.Cookie, digest: init.headers?.["X-RequestDigest"] });
    const custom = override?.({ url, path, method, headers: init.headers ?? {} });
    if (custom) return custom;
    if (url.hostname === "media.example.net") return new Response("%PDF-1.7 fake");
    if (!init.headers?.Cookie?.includes("FedAuth=")) return new Response(null, { status: 302, headers: { location: "https://login.microsoftonline.com/x" } });
    const site = url.hostname === "contoso.sharepoint.com", api = path.slice(path.indexOf("/_api/") + 6);
    if (api === "contextinfo") return json({ FormDigestValue: `digest-${site ? "site" : "my"}`, FormDigestTimeoutSeconds: 1800 });
    if (method === "POST" && api !== "$batch" && init.headers["X-RequestDigest"] !== `digest-${site ? "site" : "my"}`) return refuse(403, "이 페이지의 보안 유효성 검사가 잘못되었습니다.");
    if (api === "$batch") return new Response("--r\r\nHTTP/1.1 200 OK\r\n\r\n{}\r\n--r\r\nHTTP/1.1 200 OK\r\n\r\n{}\r\n--r--", { headers: { "content-type": "multipart/mixed" } });
    const root = site ? path.split("/_api/")[0] + "/Shared Documents" : documents;
    const target = api.match(/^web\/Get(File|Folder)ByServerRelativePath\(decodedurl='((?:[^']|'')*)'\)(.*)$/);
    if (target) {
      const [, kind, raw, rest] = target, name = raw.replace(/''/g, "'");
      if (kind === "Folder") {
        if (!rest && name !== root) return folders.has(name) ? json({ ServerRelativeUrl: name }) : refuse(404, "폴더가 없습니다.");
        const add = rest.match(/^\/Files\/AddUsingPath\(decodedurl='(.*)',overwrite=true\)$/);
        if (add) { files.set(`${name}/${add[1]}`, body); return json({}); }
        if (rest === "/recycle()") { folders.delete(name); for (const key of files.keys()) if (key.startsWith(name + "/")) files.delete(key); return json({ value: "id" }); }
        return json({ Name: "Documents", Folders: [{ Name: "회의" }], Files: [{ Name: "설계 검토.docx" }] });
      }
      if (!files.has(name)) return refuse(404, "파일이 없습니다.", "-2130575338, Microsoft.SharePoint.SPException");
      if (rest === "/$value" && verb === "PUT") { files.set(name, body); return new Response(null, { status: 204 }); }
      if (rest === "/$value") return new Response(files.get(name));
      if (rest === "/Versions") return json({ value: [{}] });
      if (rest === "/ListItemAllFields") { if (verb === "MERGE") { files.title = data().Title; return new Response(null, { status: 204 }); } return json({ Title: files.title }); }
      if (/^\/StartUpload/.test(rest)) { uploads.set(name, [body]); return json({ value: String(body.length) }); }
      if (/^\/(Continue|Finish)Upload/.test(rest)) {
        const parts = uploads.get(name), have = parts.reduce((sum, part) => sum + part.length, 0);
        if (Number(rest.match(/fileOffset=(\d+)/)[1]) !== have) return refuse(400, "offset");
        parts.push(body); if (/Finish/.test(rest)) files.set(name, Buffer.concat(parts)); return json({});
      }
      const to = rest.match(/^\/(copyTo|moveTo)\(\w+='(.*)',/);
      if (to) { files.set(to[2], files.get(name)); if (to[1] === "moveTo") files.delete(name); return json({}); }
      return json({ Length: String(files.get(name).length) });
    }
    const folder = api.match(/^web\/Folders\/AddUsingPath\(decodedurl='(.*)'\)$/);
    if (folder) { folders.add(folder[1].replace(/''/g, "'")); return json({}); }
    if (api === "web") return json({ Title: site ? "전원 설계팀" : "김하늘", Url: site ? SITE : MY });
    if (api === "web/currentuser") return json({ Id: 7, Title: "김하늘", Email: "haneul@contoso.com" });
    if (api === "site/usage") return json({ Storage: "5368709120", StoragePercentageUsed: 0.005 });
    if (api === "web/RecycleBin") return json({ value: [] });
    if (api === "web/EffectiveBasePermissions") return json({ High: "176", Low: "138612833" });
    if (api === "web/siteusers") return json({ value: [{ Title: "김하늘" }, { Title: "이바다" }] });
    if (api === "web/lists" && method === "POST") { const id = `temp-${lists.size + 1}`; lists.set(id, { name: data().Title }); return json({ Id: id }, 201); }
    const title = api.match(/^web\/lists\/GetByTitle\('([^']+)'\)$/i);
    if (title) {
      for (const [Id, entry] of lists) if (entry.name === title[1]) return json({ Id, Title: entry.name });
      return refuse(404, "목록이 없습니다.");
    }
    if (api === "web/lists") return json({ value: url.search.includes("BaseType%20eq%201") ? [{ Id: "docs", Title: "문서", ItemCount: 2, RootFolder: { ServerRelativeUrl: root } }]
      : [{ Id: "issues", Title: "조치 목록", ItemCount: 12, RootFolder: { ServerRelativeUrl: "/x/Lists/List" } }] });
    const list = api.match(/^web\/lists\((?:guid)?'([^']+)'\)(.*)$/);
    if (list) {
      const [, id, rest] = list, kept = lists.get(id);
      if (rest === "/recycle()") { lists.delete(id); return json({ value: "id" }); }
      if (rest === "/items" && method === "POST") { kept.title = data().Title; return json({ Id: 1 }, 201); }
      if (rest === "/items(1)" && kept) { if (verb === "MERGE") { kept.title = data().Title; return new Response(null, { status: 204 }); } return json({ Title: kept.title }); }
      if (rest === "/items" && id === "docs") return json({ value: site ? [] : [...files].map(([key, value], index) => ({ Id: index + 1, FileLeafRef: key.split("/").at(-1), FileRef: key, FSObjType: 0, File: { Length: String(value.length) } })) });
      if (rest === "/items") return json({ value: [{ Id: 12, Title: "게이트 저항 확인" }, { Id: 11, Title: "열 시험" }] });
      if (rest === "/RenderListDataAsStream") return json({ Row: [{}, {}] });
      if (rest === "/subscriptions") return refuse(403, "액세스가 거부되었습니다.");
      return json({ value: [{ Title: "제목" }] });
    }
    if (/^v2\.0\/drive\/root:.*format=pdf/.test(api + url.search)) return new Response(null, { status: 302, headers: { location: "https://media.example.net/out.pdf?tempauth=x" } });
    if (site && siteDriveError && api === "v2.0/drive/root/children") return json({ error: { code: siteDriveError, message: "액세스가 거부되었습니다." } }, 403);
    if (api.startsWith("v2.0/")) return json({ value: [{ name: "설계 검토.docx" }] });
    if (api === "search/query") return json({ PrimaryQueryResult: { RelevantResults: { TotalRows: 1284, Table: { Rows: [{ Cells: [{ Key: "Title", Value: "전원 규격" }, { Key: "Filename", Value: "전원 규격.pdf" }, { Key: "PreferredName", Value: "이바다" }] }] } } } });
    if (api.endsWith("GetMyProperties")) return json({ DisplayName: "김하늘", ExtendedManagers: ["i:0#.f|membership|bada@contoso.com"], DirectReports: [], UserProfileProperties: [{}, {}] });
    if (api.includes("GetPropertiesFor")) return json({ DisplayName: "이바다", Title: "본부장" });
    if (api.endsWith("clientPeoplePickerSearchUser")) return json({ value: JSON.stringify([{ DisplayText: "김하늘" }]) });
    if (api.startsWith("social.following")) return json({ value: [{ Name: "전원 설계팀" }] });
    return refuse(404, "Cannot find resource for the request.", "-1, Microsoft.SharePoint.Client.ResourceNotFoundException");
  }
  return { log, files, folders, lists, fetch: handle };
}
