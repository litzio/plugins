import {createHash} from "node:crypto";
import {createReadStream, createWriteStream} from "node:fs";
import {copyFile, lstat, mkdir, readFile, rename, rmdir, stat, statfs, unlink, writeFile} from "node:fs/promises";
import {dirname, join, sep} from "node:path";
import {Readable, Transform} from "node:stream";
import {pipeline} from "node:stream/promises";
import {spawn} from "node:child_process";
import {constants, setPriority} from "node:os";

const assets = [
  {name: "crispasr-windows-x86_64-cpu.zip", label: "실행 파일", size: 9898428,
    extractedSize: 22765712, sha: "08beddf6eb2fed9e4c099211945e0ddb591c16b8825edee46b664a2b2d04807e",
    url: "https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.57/crispasr-windows-x86_64-cpu.zip"},
  {name: "cohere-transcribe-2-nano-q4_k.gguf", label: "음성 모델", size: 283641920,
    sha: "8371a9b6f043166d2775094de78bf070f949959abb5739be247c5300b8deb3b6",
    url: "https://huggingface.co/cstr/cohere-transcribe-2.0-nano-GGUF/resolve/9a191d6b52e9f34aeb69411cb801c0ec4931f857/cohere-transcribe-2-nano-q4_k.gguf"},
];
const cuda = {
  name: "crispasr-windows-x86_64-cuda13.zip", label: "그래픽 가속 파일", size: 615068799,
  extractedSize: 772850656,
  sha: "9f9f15195794cb9b284bac6d5d0ea7b3e10bcd0d3a8d01d477de0c34625e844c",
  url: "https://github.com/CrispStrobe/CrispASR/releases/download/v0.8.57/crispasr-windows-x86_64-cuda13.zip",
};
const notices = ["LICENSE", "THIRD_PARTY_NOTICES.txt"];
const engineFiles = ["crispasr.exe", "openblas.dll", ...notices];
const cudaFiles = ["crispasr.exe", "crispasr.dll", "ggml.dll", "ggml-base.dll", "ggml-cpu.dll",
  "ggml-cuda.dll", "cudart64_13.dll", "cublas64_13.dll", "cublasLt64_13.dll", ...notices];
const pathOf = (dir, asset) => join(dir, asset.name);
export const engineAssets = (nvidia, allowCuda = true) => nvidia && allowCuda ? [...assets, cuda] : assets;
const fileSize = async (path) => (await stat(path).catch((error) => {
  if (error.code !== "ENOENT") throw error;
}))?.size ?? 0;
const remove = (path) => unlink(path).catch((error) => { if (error.code !== "ENOENT") throw error; });

export class MeetingError extends Error {}
export const offlineEngineHint = "다른 PC에서 받은 엔진 파일 폴더를 지정하면 인터넷 없이 준비할 수 있습니다.";
const securityHint = "회사 네트워크의 보안 장비가 연결을 막았을 수 있습니다.";
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const maxRedirects = 20;
const networkReasons = new Map([
  ["ENOTFOUND", "서버 주소를 찾을 수 없습니다"],
  ["EAI_AGAIN", "서버 주소를 확인할 수 없습니다"],
  ["ECONNREFUSED", "연결이 거부됐습니다"],
  ["ECONNRESET", "연결이 끊겼습니다"],
  ["UND_ERR_SOCKET", "연결이 끊겼습니다"],
  ["ETIMEDOUT", "연결 시간이 초과됐습니다"],
  ["UND_ERR_CONNECT_TIMEOUT", "연결 시간이 초과됐습니다"],
]);
const certificateCode = /^(?:CERT_[A-Z0-9_]+|ERR_TLS_CERT_[A-Z0-9_]+|UNABLE_TO_(?:GET_ISSUER_CERT(?:_LOCALLY)?|VERIFY_LEAF_SIGNATURE)|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN)$/;

function downloadFailure(asset, url, reason, security = false) {
  return new MeetingError(`${url.hostname}에서 ${asset.label ?? "전사 엔진 파일"}을 내려받을 수 없습니다. ` +
    reason + (security ? " " + securityHint : "") + " " + offlineEngineHint);
}

function networkFailure(asset, url, error) {
  const code = error?.cause?.code ?? error?.code;
  if (typeof code !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(code)) {
    return downloadFailure(asset, url, "네트워크 연결에 실패했습니다.");
  }
  const certificate = certificateCode.test(code);
  const reason = certificate ? "보안 인증서를 확인할 수 없습니다"
    : networkReasons.get(code) ?? "네트워크 연결에 실패했습니다";
  return downloadFailure(asset, url, `${reason} (${code}).`, certificate);
}
export const engineDirectory = (dir) => join(dir, "crispasr-v0.8.57");
export async function engineAvailable(dir) {
  if (!dir) return false;
  for (const asset of assets) if (await fileSize(pathOf(dir, asset)) !== asset.size) return false;
  return true;
}

export async function engineDownloadBytes(dir, nvidia) {
  let bytes = 0;
  for (const asset of engineAssets(nvidia)) {
    const path = pathOf(dir, asset);
    if (await fileSize(path) === asset.size) continue;
    const partial = await fileSize(path + ".part");
    bytes += asset.size - (partial <= asset.size ? partial : 0);
  }
  return bytes;
}

async function digest(path, signal) {
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(path, {signal})) hash.update(bytes);
  return hash.digest("hex");
}
async function valid(path, asset, signal) {
  return await fileSize(path) === asset.size && await digest(path, signal) === asset.sha;
}

export async function downloadAsset(asset, path, signal, progress, fetchAsset = fetch) {
  const part = path + ".part";
  const previous = await fileSize(part);
  let offset = previous <= asset.size ? previous : 0;
  if (offset < asset.size) {
    const headers = offset ? {Range: "bytes=" + offset + "-"} : {};
    let url = new URL(asset.url);
    let response;
    for (let redirects = 0; ; redirects++) {
      try {
        response = await fetchAsset(url.href, {signal, headers, redirect: "manual"});
      } catch (error) {
        signal.throwIfAborted();
        throw networkFailure(asset, url, error);
      }
      const location = response.headers.get("location");
      if (!redirectStatuses.has(response.status) || location === null) break;
      await response.body?.cancel().catch(() => {});
      if (redirects === maxRedirects) {
        throw downloadFailure(asset, url, `다운로드 주소 이동이 너무 많습니다 (HTTP ${response.status}).`);
      }
      const next = URL.parse(location, url);
      if (!next || !["https:", "http:"].includes(next.protocol)) {
        throw downloadFailure(asset, url, `이동할 다운로드 주소가 올바르지 않습니다 (HTTP ${response.status}).`);
      }
      url = next;
    }
    if (response.status === 200) offset = 0;
    else if (!offset || response.status !== 206 ||
        response.headers.get("content-range") !== "bytes " + offset + "-" + (asset.size - 1) + "/" + asset.size) {
      await response.body?.cancel().catch(() => {});
      const status = response.status;
      const reason = status === 407 ? "프록시 인증이 필요합니다 (HTTP 407)."
        : status === 206 ? "이어받기 범위가 맞지 않습니다 (HTTP 206)."
          : `서버가 다운로드 요청을 처리하지 못했습니다 (HTTP ${status}).`;
      throw downloadFailure(asset, url, reason, status === 407);
    }
    let bytes = offset;
    await pipeline(Readable.fromWeb(response.body), new Transform({
      transform(chunk, _encoding, callback) {
        bytes += chunk.length;
        if (bytes > asset.size) return callback(new MeetingError("전사 엔진 파일 크기가 배포 정보와 다릅니다."));
        progress(bytes);
        callback(null, chunk);
      },
    }), createWriteStream(part, {flags: offset ? "a" : "w"}), {signal});
  }
  await publishAsset(part, path, asset, signal);
}

async function publishAsset(part, path, asset, signal) {
  if (await fileSize(part) < asset.size) {
    throw new MeetingError("전사 엔진 다운로드가 중단됐습니다. 다시 시도하면 이어받습니다.");
  }
  if (!await valid(part, asset, signal)) {
    await remove(part);
    throw new MeetingError("전사 엔진 파일의 검증에 실패했습니다. 공식 배포 파일을 사용하세요.");
  }
  signal.throwIfAborted();
  await rename(part, path);
}

export function runChild(bin, args, {signal, onSpawn, onExit, cancellable = true, belowNormal = false} = {}) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {windowsHide: true, stdio: ["ignore", "pipe", "pipe"]});
    if (belowNormal && child.pid) {
      try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
    }
    const stop = () => child.kill();
    if (cancellable) signal?.addEventListener("abort", stop, {once: true});
    onSpawn?.(child.pid);
    if (cancellable && signal?.aborted) stop();
    let stdout = "", stderr = "", spawnError, usedGpu = false;
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      if (stdout.length <= 16 * 1024 * 1024) stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      const combined = stderr + chunk;
      usedGpu ||= /cohere_v2: encoder [^\r\n]*, backend CUDA\d+/.test(combined);
      stderr = combined.slice(-8192);
    });
    child.once("error", (error) => { spawnError = error; });
    child.once("close", (code) => {
      signal?.removeEventListener("abort", stop);
      onExit?.();
      if (cancellable && signal?.aborted) reject(signal.reason);
      else if (spawnError) reject(spawnError);
      else resolve({code, stdout, stderr, usedGpu});
    });
  });
}

async function checkSpace(dir, bytes) {
  const disk = await statfs(dir);
  if (disk.bavail * disk.bsize < bytes) throw new MeetingError("전사 엔진을 준비할 디스크 공간이 부족합니다.");
}

async function prepareAsset(dir, asset, source, signal, progress, fetchAsset) {
  const path = pathOf(dir, asset);
  if (await valid(path, asset, signal)) return;
  if (!source) return downloadAsset(asset, path, signal, progress, fetchAsset);
  const original = join(source, asset.name);
  if (!await valid(original, asset, signal)) throw new MeetingError("지정한 폴더에서 검증된 전사 엔진 파일을 찾을 수 없습니다.");
  await copyFile(original, path + ".part");
  await publishAsset(path + ".part", path, asset, signal);
}

export async function prepareEngine(dir, source, signal, report, {nvidia = false, fetchAsset, ...childOptions} = {}) {
  await mkdir(dir, {recursive: true});
  const ready = await engineAvailable(dir);
  const allowCuda = !source || (nvidia && await stat(pathOf(source, cuda)).then(
    (info) => info.isFile(), (error) => {
      // Report unreadable files through the optional preparation path.
      return error.code !== "ENOENT";
    }));
  const selected = engineAssets(nvidia, Boolean(allowCuda));
  const totalBytes = selected.reduce((sum, asset) => sum + asset.size, 0);
  if (!ready) {
    let missing = 0;
    for (const asset of assets) {
      const path = pathOf(dir, asset);
      if (await valid(path, asset, signal)) continue;
      const partial = source ? 0 : await fileSize(path + ".part");
      missing += asset.size - (partial < asset.size ? partial : 0);
    }
    await checkSpace(dir, missing + 32 * 1024 * 1024);
  }
  let completed = 0;
  for (const asset of assets) {
    signal.throwIfAborted();
    report(completed / totalBytes, source || ready ? "전사 엔진을 확인하는 중" : "전사 엔진을 내려받는 중");
    await prepareAsset(dir, asset, source, signal,
      (bytes) => report((completed + bytes) / totalBytes, "전사 엔진을 내려받는 중"), fetchAsset);
    completed += asset.size;
  }
  const release = await extractEngine(dir, assets[0], engineFiles, signal, childOptions);
  let gpuExe, gpuWarning;
  if (selected.includes(cuda)) {
    try {
      const reading = source ? "그래픽 가속 파일을 확인하는 중" : "그래픽 가속 파일을 준비하는 중";
      report(completed / totalBytes, reading);
      if (await fileSize(pathOf(dir, cuda)) !== cuda.size) {
        await checkSpace(dir, source ? cuda.size : await engineDownloadBytes(dir, true));
      }
      await prepareAsset(dir, cuda, source, signal,
        (bytes) => report((completed + bytes) / totalBytes, "그래픽 가속 파일을 내려받는 중"), fetchAsset);
      const gpuRelease = await extractEngine(dir, cuda, cudaFiles, signal, childOptions);
      gpuExe = join(gpuRelease, cudaFiles[0]);
    } catch (error) {
      signal.throwIfAborted();
      const reason = error instanceof MeetingError ? error.message : error?.code === "ENOSPC"
        ? "디스크 공간이 부족합니다." : "그래픽 가속 파일을 준비하는 중 오류가 발생했습니다.";
      gpuWarning = "그래픽 가속 파일을 준비하지 못해 CPU로 전사했습니다. " + reason;
    }
  }
  signal.throwIfAborted();
  await removePreviousEngine(dirname(dir), source);
  report(1, "전사 엔진 준비 완료");
  return {exe: join(release, engineFiles[0]), gpuExe, gpuWarning, model: pathOf(dir, assets[1])};
}

async function extractEngine(dir, asset, files, signal, childOptions) {
  const prefix = asset.name.slice(0, -4);
  const release = join(dir, prefix);
  const receipt = join(release, "verified.json");
  let recorded;
  try { recorded = JSON.parse(await readFile(receipt, "utf8")); } catch {}
  let intact = Boolean(recorded);
  if (intact) {
    for (const name of files) {
      const path = join(release, name);
      if (!await fileSize(path) || await digest(path, signal) !== recorded[name]) { intact = false; break; }
    }
  }
  if (!intact) {
    if (asset.extractedSize) await checkSpace(dir, asset.extractedSize);
    const extracted = await runChild(join(process.env.SystemRoot ?? "C:/Windows", "System32", "tar.exe"),
      ["-xf", pathOf(dir, asset), "-C", dir, ...files.map((name) => prefix + "/" + name)], {...childOptions, signal});
    if (extracted.code !== 0) throw new MeetingError("전사 엔진의 압축을 풀 수 없습니다.");
    const hashes = {};
    for (const name of files) hashes[name] = await digest(join(release, name), signal);
    await writeFile(receipt, JSON.stringify(hashes));
  }
  return release;
}

// Only migrate files written by 0.3.0, after the replacement is verified.
export async function removePreviousEngine(data, source) {
  const legacy = join(data, "whisper-v1.8.6");
  const supplied = source?.toLowerCase();
  const owned = legacy.toLowerCase();
  if (supplied && (supplied === owned || supplied.startsWith(owned + sep))) return;
  const localDirectory = async (path) => (await lstat(path).catch(() => null))?.isDirectory();
  if (!await localDirectory(legacy)) return;
  const cpu = ["whisper-cli.exe", "whisper.dll", "ggml.dll", "ggml-base.dll", "ggml-cpu.dll"];
  const files = ["whisper-bin-x64.zip", "ggml-large-v3-turbo-q5_0.bin", "ggml-silero-v6.2.0.bin",
    "whisper-cublas-12.4.0-bin-x64.zip"];
  async function clean(path, names) {
    // Locked files can be retried on the next successful preparation.
    for (const name of names) await remove(join(path, name)).catch(() => {});
    await rmdir(path).catch(() => {});
  }
  const release = join(legacy, "Release");
  if (await localDirectory(release)) await clean(release, [...cpu, "whisper-vad-speech-segments.exe"]);
  const gpu = join(legacy, "cuda-12.4");
  if (await localDirectory(gpu)) {
    const gpuRelease = join(gpu, "Release");
    if (await localDirectory(gpuRelease)) {
      await clean(gpuRelease, [...cpu, "ggml-cuda.dll", "cudart64_12.dll", "cublas64_12.dll", "cublasLt64_12.dll"]);
    }
    await clean(gpu, ["verified.json"]);
  }
  await clean(legacy, [...files, ...files.map((name) => name + ".part"), "verified.json"]);
}
