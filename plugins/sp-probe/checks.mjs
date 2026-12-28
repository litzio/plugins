// 확인할 항목. 같은 묶음 안에서는 위에서 아래로 실행하며 앞 항목이 찾은 값을 found로 넘겨받는다.
// unlisted: Microsoft 공식 문서에서 주소를 확인하지 못한 항목. 실패해도 주소가 다른 것일 수 있다.
import { randomUUID } from "node:crypto";
import { ProbeError } from "./client.mjs";

const quote = value => encodeURIComponent(String(value).replace(/'/g, "''"));
const at = path => `(decodedurl='${quote(path)}')`;
const pathOf = web => decodeURIComponent(new URL(web).pathname).replace(/\/$/, "");
const size = bytes => bytes < 1024 ? `${bytes}B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)}KB` : bytes < 1073741824 ? `${(bytes / 1048576).toFixed(1)}MB` : `${(bytes / 1073741824).toFixed(1)}GB`;
const values = data => Array.isArray(data) ? data : data?.value ?? [];
const names = (rows, key) => rows.slice(0, 3).map(row => row[key]).filter(Boolean).join(", ");
const listed = (rows, key, unit = "건") => rows.length ? `${rows.length}${unit}: ${names(rows, key)}${rows.length > 3 ? " …" : ""}` : `0${unit}`;
export class Skip extends Error {}
const need = (value, message) => { if (!value) throw new Skip(message); return value; };
const ticks = date => ((BigInt(date.getTime()) + 62135596800000n) * 10000n).toString();
const NOT_LISTS = /^(TaxonomyHiddenList|User Information List|Composed Looks|appdata|appfiles)$/i;
const NOT_LIBRARIES = /\/(SiteAssets|Style Library|FormServerTemplates|SitePages|Site Assets)$/i;

const changes = listId => ({ query: { Item: true, File: true, Folder: true, Add: true, Update: true, DeleteObject: true, Move: true, Rename: true, RecursiveAll: true,
  ChangeTokenStart: { StringValue: `1;3;${listId};${ticks(new Date(Date.now() - 7 * 86400000))};-1` } } });

/** 파일 보관함은 내 OneDrive와 팀 사이트가 같은 방식이라 항목을 함께 쓴다. */
const library = (prefix, group) => [
  { id: `${prefix}-libraries`, group, title: "문서함 찾기", async run({ web, get, found }) {
    const data = await get(`_api/web/lists?$filter=BaseType eq 1 and Hidden eq false&$select=Id,Title,ItemCount,RootFolder/ServerRelativeUrl&$expand=RootFolder`);
    const all = values(data).filter(list => !NOT_LIBRARIES.test(list.RootFolder?.ServerRelativeUrl ?? ""));
    found.library = all.find(list => /\/(Shared )?Documents$/i.test(list.RootFolder?.ServerRelativeUrl ?? "")) ?? all.sort((a, b) => b.ItemCount - a.ItemCount)[0];
    if (found.library) found.root = found.library.RootFolder.ServerRelativeUrl;
    return listed(all, "Title", "개");
  } },
  { id: `${prefix}-browse`, group, title: "폴더와 파일 목록 보기", async run({ get, found }) {
    const data = await get(`_api/web/GetFolderByServerRelativePath${at(need(found.root, "문서함을 찾지 못했습니다."))}?$select=Name&$expand=Folders,Files`);
    const folders = values(data.Folders), files = values(data.Files);
    return `폴더 ${folders.length}개, 파일 ${files.length}개${folders.length + files.length ? `: ${names([...folders, ...files], "Name")}` : ""}`;
  } },
  { id: `${prefix}-recent`, group, title: "하위 폴더까지 최근 추가된 파일 찾기", async run({ get, found }) {
    const id = need(found.library, "문서함을 찾지 못했습니다.").Id;
    const data = await get(`_api/web/lists(guid'${id}')/items?$orderby=Id desc&$top=100&$select=Id,FileLeafRef,FileRef,FSObjType,Modified,File/Length&$expand=File`);
    found.files = values(data).filter(item => item.File).map(item => ({ id: item.Id, name: item.FileLeafRef, path: item.FileRef, length: Number(item.File.Length) }));
    return listed(found.files, "name", "개");
  } },
  { id: `${prefix}-read`, group, title: "파일 내용 내려받기", async run({ request, found, web }) {
    const file = need(found.files?.find(item => item.length > 0 && item.length < 20 * 1048576), "내려받아 볼 20MB 이하 파일이 없습니다.");
    const { bytes } = await request(web, `_api/web/GetFileByServerRelativePath${at(file.path)}/$value`, { binary: true });
    if (bytes.length !== file.length) return `${file.name}: ${size(bytes.length)} 받음 (목록의 크기 ${size(file.length)}와 다름)`;
    return `${file.name}: ${size(bytes.length)} 전체를 받음`;
  } },
  { id: `${prefix}-versions`, group, title: "파일의 버전 기록", async run({ get, found }) {
    const file = need(found.files?.[0], "확인할 파일이 없습니다.");
    return `${file.name}: 이전 버전 ${values(await get(`_api/web/GetFileByServerRelativePath${at(file.path)}/Versions`)).length}개`;
  } },
  { id: `${prefix}-changes`, group, title: "최근 7일 변경 내역 받기", unlisted: true, async run({ post, found }) {
    const id = need(found.library, "문서함을 찾지 못했습니다.").Id;
    return `변경 ${values(await post(`_api/web/lists(guid'${id}')/GetChanges`, changes(id))).length}건`;
  } },
  { id: `${prefix}-drive`, group, title: "Graph와 닮은 v2.0 드라이브 주소", unlisted: prefix !== "my", async run({ get, found }) {
    const rows = values(await get("_api/v2.0/drive/root/children?$top=20", "application/json"));
    found.drive = true;
    return listed(rows, "name", "개");
  } },
  { id: `${prefix}-pdf`, group, title: "오피스 파일을 PDF로 변환해 받기", unlisted: true, async run({ request, found, web }) {
    const file = need(found.files?.find(item => /\.(docx|pptx|xlsx|doc|ppt|xls)$/i.test(item.name) && item.length > 0 && item.length < 2 * 1048576), "최근 파일 중 2MB 이하 오피스 파일이 없습니다.");
    const inside = file.path.slice(found.root.length + 1).split("/").map(encodeURIComponent).join("/");
    const { bytes } = await request(web, `_api/v2.0/drive/root:/${inside}:/content?format=pdf`, { redirect: true });
    if (bytes.subarray(0, 4).toString("latin1") !== "%PDF") throw new ProbeError("failed", "응답이 PDF가 아닙니다.", 200);
    return `${file.name}: PDF ${size(bytes.length)}`;
  } },
];

const search = (get, text, extra = "") => get(`_api/search/query?querytext='${quote(text)}'&rowlimit=5&trimduplicates=false&selectproperties='Title,Path,Filename,PreferredName'${extra}`);
function hits(data) {
  const result = data?.PrimaryQueryResult?.RelevantResults;
  const rows = values(result?.Table?.Rows).map(row => Object.fromEntries(values(row.Cells).map(cell => [cell.Key, cell.Value])));
  return { total: Number(result?.TotalRows ?? 0), rows };
}
const counted = ({ total, rows }, key) => `약 ${total.toLocaleString("ko")}건${rows.length ? `: ${rows.slice(0, 3).map(row => row[key] || row.Title).join(", ")}` : ""}`;

export const READ = [
  { id: "base-web", group: "기본", title: "내 OneDrive 사이트 열기", run: async ({ get }) => (await get("_api/web?$select=Title,Url,Created")).Title },
  { id: "base-me", group: "기본", title: "내 계정 확인", run: async ({ get }) => { const me = await get("_api/web/currentuser"); return `${me.Title} (${me.Email || me.LoginName})`; } },
  { id: "base-digest", group: "기본", title: "쓰기용 확인 값 받기", run: async ({ request, web }) => `유효 시간 ${(await request(web, "_api/contextinfo", { method: "POST", plain: true })).data.FormDigestTimeoutSeconds}초` },
  { id: "base-usage", group: "기본", title: "저장 용량", unlisted: true, run: async ({ get }) => { const usage = await get("_api/site/usage"); const used = usage.Usage ?? usage; return `${size(Number(used.Storage))} 사용 (${(Number(used.StoragePercentageUsed) * 100).toFixed(1)}%)`; } },
  { id: "base-recycle", group: "기본", title: "휴지통 보기", run: async ({ get }) => listed(values(await get("_api/web/RecycleBin?$top=20&$select=LeafName,DeletedDate")), "LeafName", "개") },
  { id: "base-batch", group: "기본", title: "여러 요청 한 번에 보내기", async run({ request, web }) {
    const mark = `batch_${randomUUID()}`;
    const part = path => [`--${mark}`, "Content-Type: application/http", "Content-Transfer-Encoding: binary", "", `GET ${web}/${path} HTTP/1.1`, "Accept: application/json;odata=nometadata", "", ""].join("\r\n");
    const { text } = await request(web, "_api/$batch", { method: "POST", type: `multipart/mixed; boundary=${mark}`, bytes: part("_api/web?$select=Title") + part("_api/web/currentuser?$select=Id") + `--${mark}--\r\n`, accept: "multipart/mixed" });
    const good = (text?.match(/HTTP\/1\.1 200/g) ?? []).length;
    if (good !== 2) throw new ProbeError("failed", `요청 2개 중 ${good}개만 성공했습니다.`, 200);
    return "요청 2개를 한 번에 처리";
  } },
  ...library("my", "내 OneDrive"),
  { id: "my-shared", group: "내 OneDrive", title: "나에게 공유된 파일", run: async ({ get }) => listed(values(await get("_api/v2.0/drive/oneDrive.sharedWithMe", "application/json")), "name", "개") },
  { id: "site-web", group: "팀 사이트", web: "site", title: "사이트 열기", run: async ({ get }) => (await get("_api/web?$select=Title,Url")).Title },
  { id: "site-rights", group: "팀 사이트", web: "site", title: "이 사이트에서 내 권한", async run({ get }) {
    const mask = await get("_api/web/EffectiveBasePermissions"), low = Number(mask.Low ?? mask.EffectiveBasePermissions?.Low);
    const has = kind => (BigInt(low) >> BigInt(kind - 1)) & 1n;
    return [[1, "보기"], [2, "추가"], [3, "수정"], [4, "삭제"], [12, "목록 만들기"], [26, "권한 관리"], [31, "사이트 관리"]].filter(([kind]) => has(kind)).map(([, name]) => name).join(", ") || "없음";
  } },
  ...library("site", "팀 사이트").map(check => ({ ...check, web: "site" })),
  { id: "site-pages", group: "팀 사이트", web: "site", title: "사이트 페이지 목록", unlisted: true, run: async ({ get }) => listed(values(await get("_api/sitepages/pages?$top=20&$select=Title")), "Title", "개") },
  { id: "site-users", group: "팀 사이트", web: "site", title: "사이트 사용자 목록", run: async ({ get }) => listed(values(await get("_api/web/siteusers?$top=50&$select=Title,Email")), "Title", "명") },
  { id: "list-find", group: "목록", web: "any", title: "목록 찾기", async run({ get, found }) {
    const all = values(await get("_api/web/lists?$filter=BaseType eq 0 and Hidden eq false&$select=Id,Title,ItemCount,RootFolder/ServerRelativeUrl&$expand=RootFolder")).filter(list => !NOT_LISTS.test(list.Title));
    found.list = all.sort((a, b) => b.ItemCount - a.ItemCount)[0];
    return listed(all, "Title", "개");
  } },
  { id: "list-items", group: "목록", web: "any", title: "항목 읽기", async run({ get, found }) {
    const list = need(found.list, "목록이 없습니다.");
    const rows = values(await get(`_api/web/lists(guid'${list.Id}')/items?$top=5&$orderby=Id desc`));
    found.item = rows[0]?.Id;
    return `‘${list.Title}’ ${list.ItemCount}건 중 ${rows.length}건 읽음`;
  } },
  { id: "list-fields", group: "목록", web: "any", title: "열 구성 읽기", run: async ({ get, found }) => listed(values(await get(`_api/web/lists(guid'${need(found.list, "목록이 없습니다.").Id}')/fields?$filter=Hidden eq false and ReadOnlyField eq false&$select=Title,TypeAsString`)), "Title", "개") },
  { id: "list-versions", group: "목록", web: "any", title: "항목의 수정 이력", unlisted: true, run: async ({ get, found }) => `#${need(found.item, "항목이 없습니다.")}: ${values(await get(`_api/web/lists(guid'${found.list.Id}')/items(${found.item})/versions`)).length}개 버전` },
  { id: "list-comments", group: "목록", web: "any", title: "항목의 댓글", unlisted: true, run: async ({ get, found }) => `#${need(found.item, "항목이 없습니다.")}: 댓글 ${values(await get(`_api/web/lists(guid'${found.list.Id}')/items(${found.item})/Comments`)).length}개` },
  { id: "list-attachments", group: "목록", web: "any", title: "항목의 첨부 파일", run: async ({ get, found }) => `#${need(found.item, "항목이 없습니다.")}: 첨부 ${values(await get(`_api/web/lists(guid'${found.list.Id}')/items(${found.item})/AttachmentFiles`)).length}개` },
  { id: "list-render", group: "목록", web: "any", title: "화면과 같은 모양으로 읽기", run: async ({ post, found }) => `${(await post(`_api/web/lists(guid'${need(found.list, "목록이 없습니다.").Id}')/RenderListDataAsStream`, { parameters: { RenderOptions: 2 } })).Row?.length ?? 0}건` },
  { id: "list-changes", group: "목록", web: "any", title: "최근 7일 변경 내역 받기", unlisted: true, run: async ({ post, found }) => `변경 ${values(await post(`_api/web/lists(guid'${need(found.list, "목록이 없습니다.").Id}')/GetChanges`, changes(found.list.Id))).length}건` },
  { id: "list-webhooks", group: "목록", web: "any", title: "변경 알림(웹훅) 구독 보기", run: async ({ get, found }) => `구독 ${values(await get(`_api/web/lists('${need(found.list, "목록이 없습니다.").Id}')/subscriptions`)).length}개` },
  { id: "search-files", group: "검색", title: "회사 전체 문서 검색", run: async ({ get }) => counted(hits(await search(get, "IsDocument:1")), "Filename") },
  { id: "search-mine", group: "검색", title: "내 OneDrive 안에서 검색", run: async ({ get, web }) => counted(hits(await search(get, `IsDocument:1 Path:"${decodeURI(web)}"`)), "Filename") },
  { id: "search-sites", group: "검색", title: "접근 가능한 사이트 찾기", run: async ({ get }) => counted(hits(await search(get, "contentclass:STS_Site")), "Title") },
  { id: "search-lists", group: "검색", title: "접근 가능한 목록 찾기", run: async ({ get }) => counted(hits(await search(get, "contentclass:STS_List_GenericList")), "Title") },
  { id: "search-people", group: "검색", title: "사람 검색", unlisted: true, run: async ({ get }) => counted(hits(await search(get, "*", "&sourceid='b09a7990-05ea-4af9-81ef-edfab16c4e31'")), "PreferredName") },
  { id: "people-me", group: "사람", title: "내 프로필과 조직", async run({ get, found }) {
    const me = await get("_api/SP.UserProfiles.PeopleManager/GetMyProperties");
    Object.assign(found, { name: me.DisplayName, manager: values(me.ExtendedManagers).at(-1) });
    return `${me.DisplayName}, 상위 조직장 ${values(me.ExtendedManagers).length}명, 직속 ${values(me.DirectReports).length}명, 속성 ${values(me.UserProfileProperties).length}개`;
  } },
  { id: "people-other", group: "사람", title: "다른 직원 프로필", run: async ({ get, found }) => {
    const other = await get(`_api/SP.UserProfiles.PeopleManager/GetPropertiesFor(@v)?@v='${quote(need(found.manager, "프로필에 조직장 정보가 없습니다."))}'`);
    return `${other.DisplayName}${other.Title ? `, ${other.Title}` : ""}`;
  } },
  { id: "people-picker", group: "사람", title: "이름으로 직원 찾기", unlisted: true, async run({ post, found }) {
    const data = await post("_api/SP.UI.ApplicationPages.ClientPeoplePickerWebServiceInterface.clientPeoplePickerSearchUser", { queryParams: { AllowEmailAddresses: true, AllowMultipleEntities: false, AllUrlZones: false, MaximumEntitySuggestions: 10, PrincipalSource: 15, PrincipalType: 1, QueryString: need(found.name, "내 이름을 읽지 못했습니다.") } });
    return listed(JSON.parse(data.value ?? "[]"), "DisplayText", "명");
  } },
  { id: "people-followed", group: "사람", title: "내가 팔로우한 사이트", run: async ({ get }) => listed(values(await get("_api/social.following/my/followed(types=4)")), "Name", "개") },
];

const text = "리치오 SharePoint API 확인용 임시 파일";
const file = found => `_api/web/GetFileByServerRelativePath${at(need(found.file, "파일을 올리지 못했습니다."))}`;
const item = found => `_api/web/lists(guid'${need(found.temp, "임시 목록을 만들지 못했습니다.")}')/items(${need(found.row, "항목을 만들지 못했습니다.")})`;
const merge = { "X-HTTP-Method": "MERGE", "IF-MATCH": "*" };

/** 임시 폴더와 임시 목록 안에서만 쓰고, 끝나면 휴지통으로 보낸다. */
export const WRITE = [
  { id: "write-folder", group: "파일 쓰기", title: "폴더 만들기", async run({ web, get, call, found, stamp }) {
    const lists = values(await get("_api/web/lists?$filter=BaseType eq 1 and Hidden eq false&$select=RootFolder/ServerRelativeUrl&$expand=RootFolder")).map(list => list.RootFolder?.ServerRelativeUrl);
    const base = pathOf(web).toLowerCase(), roots = [`${base}/documents`, `${base}/shared documents`];
    const root = need(lists.find(path => roots.includes(path?.toLowerCase())), "기본 문서함을 찾지 못했습니다.");
    const folder = `${root}/litzio-sp-probe-${stamp}`;
    try { await call(`_api/web/Folders/AddUsingPath${at(folder)}`); }
    catch (error) {
      if (error.uncertain || !(error instanceof ProbeError)) found.leftover = folder;
      throw error;
    }
    found.folder = found.leftover = folder;
    return folder.split("/").at(-1);
  } },
  { id: "write-upload", group: "파일 쓰기", title: "파일 올리기", unlisted: true, async run({ call, found }) {
    const folder = need(found.folder, "폴더를 만들지 못했습니다.");
    await call(`_api/web/GetFolderByServerRelativePath${at(folder)}/Files/AddUsingPath(decodedurl='${quote("시험 #1.txt")}',overwrite=true)`, { bytes: Buffer.from(text) });
    found.file = `${folder}/시험 #1.txt`;
    return "시험 #1.txt (한글과 # 포함)";
  } },
  { id: "write-check", group: "파일 쓰기", title: "올린 내용 다시 읽기", async run({ request, web, found }) {
    const { bytes } = await request(web, `${file(found)}/$value`, { binary: true });
    if (bytes.toString("utf8") !== text) throw new ProbeError("failed", "올린 내용과 읽은 내용이 다릅니다.", 200);
    return "올린 내용과 같음";
  } },
  { id: "write-update", group: "파일 쓰기", title: "내용 바꾸고 버전 확인", async run({ get, call, found }) {
    await call(`${file(found)}/$value`, { bytes: Buffer.from(`${text} (수정)`), headers: { "X-HTTP-Method": "PUT" } });
    return `이전 버전 ${values(await get(`${file(found)}/Versions`)).length}개`;
  } },
  { id: "write-field", group: "파일 쓰기", title: "파일 속성(제목) 바꾸기", async run({ get, call, found }) {
    await call(`${file(found)}/ListItemAllFields`, { json: { Title: "확인용 제목" }, headers: merge });
    const title = (await get(`${file(found)}/ListItemAllFields?$select=Title`)).Title;
    if (title !== "확인용 제목") throw new ProbeError("failed", "바꾼 제목이 저장되지 않았습니다.", 200);
    return title;
  } },
  { id: "write-large", group: "파일 쓰기", title: "큰 파일 나눠 올리기", async run({ get, call, found }) {
    const folder = need(found.folder, "폴더를 만들지 못했습니다."), path = `${folder}/large.bin`, id = randomUUID(), chunk = Buffer.alloc(1048576, 7);
    await call(`_api/web/GetFolderByServerRelativePath${at(folder)}/Files/AddUsingPath(decodedurl='large.bin',overwrite=true)`, { bytes: Buffer.alloc(0) });
    const target = `_api/web/GetFileByServerRelativePath${at(path)}`;
    await call(`${target}/StartUpload(uploadId=guid'${id}')`, { bytes: chunk });
    await call(`${target}/ContinueUpload(uploadId=guid'${id}',fileOffset=${chunk.length})`, { bytes: chunk });
    await call(`${target}/FinishUpload(uploadId=guid'${id}',fileOffset=${chunk.length * 2})`, { bytes: chunk });
    const length = Number((await get(`${target}?$select=Length`)).Length);
    if (length !== chunk.length * 3) throw new ProbeError("failed", `3MB를 올렸는데 ${size(length)}만 저장되었습니다.`, 200);
    return "1MB씩 3번에 나눠 3MB 저장";
  } },
  { id: "write-copy", group: "파일 쓰기", title: "파일 복사", async run({ call, found }) { await call(`${file(found)}/copyTo(strNewUrl='${quote(`${found.folder}/copy.txt`)}',bOverWrite=true)`); return "copy.txt"; } },
  { id: "write-move", group: "파일 쓰기", title: "이름 바꾸기와 이동", async run({ call, found }) { await call(`${file(found)}/moveTo(newUrl='${quote(`${found.folder}/moved.txt`)}',flags=1)`); found.file = `${found.folder}/moved.txt`; return "moved.txt"; } },
  { id: "write-clean-files", cleanup: true, group: "파일 쓰기", title: "임시 폴더를 휴지통으로 보내기", async run({ get, call, found }) {
    const path = need(found.leftover, "만든 폴더가 없습니다.");
    const folder = `_api/web/GetFolderByServerRelativePath${at(path)}`;
    if (!found.folder) {
      let data;
      try { data = await get(`${folder}?$select=ServerRelativeUrl,Exists`); }
      catch (error) {
        if (error.http !== 404) throw error;
        data = { Exists: false };
      }
      if (data?.Exists === false) {
        found.leftover = undefined;
        return "남은 폴더 없음";
      }
      if (data?.ServerRelativeUrl !== path) throw new ProbeError("failed", "임시 폴더의 경로를 확인하지 못했습니다.");
    }
    await call(`${folder}/recycle()`);
    found.leftover = undefined;
    return "정리함";
  } },
  { id: "write-list", group: "목록 쓰기", title: "목록 만들기", async run({ call, found, stamp }) {
    const name = `litzio-sp-probe-${stamp}`;
    try { found.temp = (await call("_api/web/lists", { json: { Title: name, BaseTemplate: 100 } }))?.Id; }
    catch (error) {
      if (error.uncertain || !(error instanceof ProbeError)) found.leftover = name;
      throw error;
    }
    found.leftover = name;
    if (!found.temp) throw new ProbeError("failed", "임시 목록의 ID를 받지 못했습니다.");
    return name;
  } },
  { id: "write-column", group: "목록 쓰기", title: "열 추가하기", unlisted: true, async run({ call, found }) {
    await call(`_api/web/lists(guid'${need(found.temp, "임시 목록을 만들지 못했습니다.")}')/fields/CreateFieldAsXml`, { json: { parameters: { SchemaXml: '<Field Type="Text" DisplayName="메모" Name="ProbeMemo" StaticName="ProbeMemo" />', Options: 24 } } });
    found.column = true;
    return "메모";
  } },
  { id: "write-item", group: "목록 쓰기", title: "항목 만들고 고치기", async run({ get, call, found }) {
    const id = need(found.temp, "임시 목록을 만들지 못했습니다.");
    found.row = (await call(`_api/web/lists(guid'${id}')/items`, { json: { Title: "확인용 항목" } })).Id;
    await call(item(found), { json: { Title: "고친 항목" }, headers: merge });
    const title = (await get(`${item(found)}?$select=Title`)).Title;
    if (title !== "고친 항목") throw new ProbeError("failed", "고친 값이 저장되지 않았습니다.", 200);
    return title;
  } },
  { id: "write-comment", group: "목록 쓰기", title: "댓글 달기", unlisted: true, async run({ call, found }) { await call(`${item(found)}/Comments`, { json: { text: "확인용 댓글" } }); return "댓글 1개"; } },
  { id: "write-attachment", group: "목록 쓰기", title: "첨부 파일 붙이기", async run({ call, found }) { await call(`${item(found)}/AttachmentFiles/add(FileName='probe.txt')`, { bytes: Buffer.from(text) }); return "probe.txt"; } },
  { id: "write-clean-list", cleanup: true, group: "목록 쓰기", title: "임시 목록을 휴지통으로 보내기", async run({ get, call, found }) {
    const name = need(found.leftover, "만든 목록이 없습니다.");
    let id = found.temp;
    if (!id) {
      let data;
      try { data = await get(`_api/web/lists/GetByTitle('${quote(name)}')?$select=Id,Title`); }
      catch (error) {
        if (error.http !== 404) throw error;
        found.leftover = undefined;
        return "남은 목록 없음";
      }
      if (data?.Title !== name || !data.Id) throw new ProbeError("failed", "임시 목록의 이름을 확인하지 못했습니다.");
      id = data.Id;
    }
    await call(`_api/web/lists(guid'${id}')/recycle()`);
    found.leftover = undefined;
    return "정리함";
  } },
];

export const SITE_WRITE = WRITE.map(check => ({ ...check, id: check.id.replace("write-", "write-site-"), group: `팀 사이트 ${check.group}`, web: "site" }));
